-- Apply only on the isolated test project as an administrator that owns storage.objects.
BEGIN;
CREATE TABLE IF NOT EXISTS tiyin_media.storage_worker (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  user_id uuid NOT NULL REFERENCES auth.users(id)
);
ALTER TABLE tiyin_media.storage_worker ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION tiyin_media.is_storage_worker(subject uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT FROM tiyin_media.storage_worker WHERE user_id = subject);
$$;

CREATE OR REPLACE FUNCTION tiyin_media.storage_allowed(subject uuid, object_bucket text, object_name text, writing boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT tiyin_media.is_storage_worker(subject) AND EXISTS (
    SELECT FROM tiyin_media.jobs j
    CROSS JOIN LATERAL (SELECT regexp_replace(j.path, '[.][^.]+$', '') || '.' || j.profile || '.' AS stem) prefix
    WHERE j.status = 'working' AND j.lease_until > statement_timestamp() AND (
      (NOT writing AND j.bucket = object_bucket AND j.path = object_name)
      OR (starts_with(object_name, prefix.stem) AND CASE
        WHEN j.bucket = 'tiyin-media' THEN object_bucket = 'tiyin-media'
          AND substring(object_name FROM length(prefix.stem) + 1) ~ '^w(600|1600)-[1-9][0-9]{0,3}[.]webp$'
        ELSE (object_bucket = j.bucket AND object_name = prefix.stem || 'video.mp4')
          OR (object_bucket = 'tiyin-media' AND object_name = prefix.stem || 'poster.webp')
      END)
    )
  );
$$;
REVOKE ALL ON FUNCTION tiyin_media.is_storage_worker(uuid),
  tiyin_media.storage_allowed(uuid,text,text,boolean) FROM PUBLIC;
-- PUBLIC policies below must also evaluate for anonymous/other existing roles.
-- These functions only answer whether the current authenticated request is the configured worker.
CREATE OR REPLACE FUNCTION tiyin_media.storage_worker_request()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT tiyin_media.is_storage_worker(auth.uid());
$$;
CREATE OR REPLACE FUNCTION tiyin_media.storage_worker_object(object_bucket text, object_name text, writing boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT tiyin_media.storage_allowed(auth.uid(), object_bucket, object_name, writing);
$$;
GRANT USAGE ON SCHEMA tiyin_media TO anon, authenticated;
GRANT EXECUTE ON FUNCTION tiyin_media.storage_worker_request(),
  tiyin_media.storage_worker_object(text,text,boolean) TO anon, authenticated;
REVOKE EXECUTE ON FUNCTION tiyin_media.storage_worker_request(),
  tiyin_media.storage_worker_object(text,text,boolean) FROM PUBLIC;

-- Allow the configured worker through the existing photo bucket guards.
-- Capture the original predicates once, so repeat execution cannot widen them.
CREATE TABLE IF NOT EXISTS tiyin_media.original_storage_guards (
  name text PRIMARY KEY, predicate text NOT NULL
);
ALTER TABLE tiyin_media.original_storage_guards ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE rules record;
BEGIN
  FOR rules IN SELECT * FROM (VALUES
    ('tiyin_media_read_guard', 'SELECT', 'USING', false),
    ('tiyin_media_insert_guard', 'INSERT', 'WITH CHECK', true)
  ) AS r(name, command, keyword, writing)
  LOOP
    INSERT INTO tiyin_media.original_storage_guards (name, predicate)
      SELECT policyname, CASE WHEN rules.writing THEN with_check ELSE qual END
      FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
        AND policyname = rules.name AND permissive = 'RESTRICTIVE' AND cmd = rules.command
      ON CONFLICT (name) DO NOTHING;
    IF NOT EXISTS (SELECT FROM tiyin_media.original_storage_guards g WHERE g.name = rules.name) THEN
      RAISE EXCEPTION 'Expected Storage policy % was not found', rules.name;
    END IF;
    EXECUTE format('ALTER POLICY %I ON storage.objects %s ((%s) OR tiyin_media.storage_worker_object(bucket_id, name, %L))',
      rules.name, rules.keyword, (SELECT predicate FROM tiyin_media.original_storage_guards g WHERE g.name = rules.name), rules.writing);
  END LOOP;
END
$$;

DROP POLICY IF EXISTS tiyin_worker_read ON storage.objects;
CREATE POLICY tiyin_worker_read ON storage.objects FOR SELECT TO authenticated
  USING (tiyin_media.storage_worker_object(bucket_id, name, false));
DROP POLICY IF EXISTS tiyin_worker_insert ON storage.objects;
CREATE POLICY tiyin_worker_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (tiyin_media.storage_worker_object(bucket_id, name, true));

DROP POLICY IF EXISTS tiyin_worker_read_guard ON storage.objects;
CREATE POLICY tiyin_worker_read_guard ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
  USING (NOT tiyin_media.storage_worker_request() OR tiyin_media.storage_worker_object(bucket_id, name, false));
DROP POLICY IF EXISTS tiyin_worker_insert_guard ON storage.objects;
CREATE POLICY tiyin_worker_insert_guard ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT tiyin_media.storage_worker_request() OR tiyin_media.storage_worker_object(bucket_id, name, true));
DROP POLICY IF EXISTS tiyin_worker_update_guard ON storage.objects;
CREATE POLICY tiyin_worker_update_guard ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT tiyin_media.storage_worker_request()) WITH CHECK (NOT tiyin_media.storage_worker_request());
DROP POLICY IF EXISTS tiyin_worker_delete_guard ON storage.objects;
CREATE POLICY tiyin_worker_delete_guard ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (NOT tiyin_media.storage_worker_request());

-- The scan covers direct catalog uploads and recovers missed app enqueues.
CREATE TABLE IF NOT EXISTS tiyin_media.reconcile_cursor (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  created_at timestamptz NOT NULL,
  object_id uuid NOT NULL
);
ALTER TABLE tiyin_media.reconcile_cursor ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION tiyin_media.reconcile()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE cursor_row tiyin_media.reconcile_cursor%ROWTYPE; candidate record; total integer := 0;
BEGIN
  SELECT * INTO cursor_row FROM tiyin_media.reconcile_cursor FOR UPDATE;
  IF NOT FOUND THEN RETURN 0; END IF;
  FOR candidate IN
    SELECT id, created_at, bucket_id, name FROM storage.objects
    WHERE bucket_id IN ('tiyin-media','tiyin-storefront-video')
      AND (created_at, id) > (cursor_row.created_at, cursor_row.object_id)
      AND created_at < now() - interval '1 minute'
    ORDER BY created_at, id LIMIT 50
  LOOP
    IF candidate.name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/' AND (
      (candidate.bucket_id = 'tiyin-media' AND candidate.name ~ '/(products|covers|logos|slides)/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.](jpe?g|png|webp|gif|avif)$')
      OR (candidate.bucket_id = 'tiyin-storefront-video' AND candidate.name ~ '/slides/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.](mp4|mov|webm|3gp)$')
    ) AND cardinality(string_to_array(candidate.name, '/')) = 3 THEN
      -- Path shape is checked by the queue constraint as well.
      IF tiyin_media.enqueue(split_part(candidate.name, '/', 1)::uuid, candidate.bucket_id, candidate.name) THEN
        total := total + 1;
      END IF;
    END IF;
    cursor_row.created_at := candidate.created_at;
    cursor_row.object_id := candidate.id;
  END LOOP;
  UPDATE tiyin_media.reconcile_cursor SET created_at = cursor_row.created_at, object_id = cursor_row.object_id;
  RETURN total;
END
$$;
REVOKE ALL ON FUNCTION tiyin_media.reconcile() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tiyin_media.reconcile() TO tiyin_media_worker;
COMMIT;
