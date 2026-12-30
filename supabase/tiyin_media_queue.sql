BEGIN;
CREATE SCHEMA IF NOT EXISTS tiyin_media;
REVOKE ALL ON SCHEMA tiyin_media FROM PUBLIC;
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tiyin_media_producer') THEN
    CREATE ROLE tiyin_media_producer NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tiyin_media_worker') THEN
    CREATE ROLE tiyin_media_worker NOLOGIN;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS tiyin_media.jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id uuid NOT NULL,
  bucket text NOT NULL,
  path text NOT NULL,
  profile text NOT NULL DEFAULT 'v1' CHECK (profile = 'v1'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','working','retry','done','failed')),
  attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  lease_until timestamptz,
  attempt_id uuid,
  finished_at timestamptz,
  error_code text,
  input_bytes bigint,
  output_bytes bigint,
  elapsed_ms integer,
  outputs jsonb,
  UNIQUE (business_id, bucket, path, profile),
  CHECK (split_part(path, '/', 1) = business_id::text AND (
    (bucket = 'tiyin-media' AND path ~ '^[^/]+/(products|covers|logos|slides)/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.](jpe?g|png|webp|gif|avif)$')
    OR (bucket = 'tiyin-storefront-video' AND path ~ '^[^/]+/slides/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.](mp4|mov|webm|3gp)$')
  ))
);
ALTER TABLE tiyin_media.jobs ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS media_jobs_available ON tiyin_media.jobs (available_at, id)
  WHERE status IN ('pending','retry');
CREATE INDEX IF NOT EXISTS media_jobs_working ON tiyin_media.jobs (lease_until) WHERE status = 'working';
CREATE INDEX IF NOT EXISTS media_jobs_claimed ON tiyin_media.jobs (claimed_at DESC NULLS LAST) WHERE claimed_at IS NOT NULL;

CREATE OR REPLACE FUNCTION tiyin_media.enqueue(business uuid, source_bucket text, source_path text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO tiyin_media.jobs (business_id, bucket, path)
    VALUES (business, source_bucket, source_path)
    ON CONFLICT (business_id, bucket, path, profile) DO NOTHING;
  IF FOUND THEN
    PERFORM pg_notify('tiyin_media_jobs', '');
    RETURN true;
  END IF;
  RETURN false;
END
$$;

CREATE OR REPLACE FUNCTION tiyin_media.claim()
RETURNS SETOF tiyin_media.jobs LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT pg_try_advisory_xact_lock(921137, 1) THEN RETURN; END IF;
  IF EXISTS (SELECT FROM tiyin_media.jobs WHERE status = 'working' AND lease_until > now()) THEN RETURN; END IF;
  UPDATE tiyin_media.jobs SET
    status = CASE WHEN attempts >= 4 THEN 'failed' ELSE 'retry' END,
    available_at = now(), finished_at = CASE WHEN attempts >= 4 THEN now() END,
    error_code = 'lease_expired', attempt_id = NULL, lease_until = NULL
    WHERE status = 'working' AND lease_until <= now();
  RETURN QUERY
    WITH previous AS (
      SELECT business_id FROM tiyin_media.jobs WHERE claimed_at IS NOT NULL ORDER BY claimed_at DESC LIMIT 1
    ), candidate AS (
      SELECT id FROM tiyin_media.jobs j
      WHERE status IN ('pending','retry') AND available_at <= now()
      ORDER BY COALESCE(j.business_id = (SELECT business_id FROM previous), false), available_at, id
      LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE tiyin_media.jobs j SET status = 'working', attempts = attempts + 1, claimed_at = now(),
      attempt_id = gen_random_uuid(), lease_until = now() + interval '3 minutes'
    FROM candidate WHERE j.id = candidate.id RETURNING j.*;
END
$$;

CREATE OR REPLACE FUNCTION tiyin_media.renew(job bigint, attempt uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH renewed AS (
    UPDATE tiyin_media.jobs SET lease_until = now() + interval '3 minutes'
    WHERE id = job AND attempt_id = attempt AND status = 'working' AND lease_until > now()
    RETURNING 1
  ) SELECT EXISTS (SELECT FROM renewed);
$$;

CREATE OR REPLACE FUNCTION tiyin_media.finish(job bigint, attempt uuid, failure text, retryable boolean,
  received bigint, written bigint, duration integer, variants jsonb)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH finished AS (
    UPDATE tiyin_media.jobs SET
      status = CASE WHEN failure IS NULL THEN 'done' WHEN retryable AND attempts < 4 THEN 'retry' ELSE 'failed' END,
      available_at = now() + make_interval(secs => 30 * attempts * attempts),
      attempt_id = NULL, lease_until = NULL, error_code = left(failure, 64),
      input_bytes = received, output_bytes = written, elapsed_ms = duration,
      outputs = CASE WHEN failure IS NULL THEN variants END,
      finished_at = CASE WHEN failure IS NULL OR NOT retryable OR attempts >= 4 THEN now() END
    WHERE id = job AND attempt_id = attempt AND status = 'working' AND lease_until > now()
    RETURNING 1
  ) SELECT EXISTS (SELECT FROM finished);
$$;

CREATE OR REPLACE FUNCTION tiyin_media.queue_health()
RETURNS TABLE (pending bigint, working bigint, failed bigint, oldest_seconds bigint)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT count(*) FILTER (WHERE status IN ('pending','retry')), count(*) FILTER (WHERE status = 'working'),
    count(*) FILTER (WHERE status = 'failed'),
    extract(epoch FROM now() - min(available_at) FILTER (WHERE status IN ('pending','retry') AND available_at <= now()))::bigint
  FROM tiyin_media.jobs;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA tiyin_media FROM PUBLIC;
GRANT USAGE ON SCHEMA tiyin_media TO tiyin_media_producer, tiyin_media_worker;
GRANT EXECUTE ON FUNCTION tiyin_media.enqueue(uuid,text,text) TO tiyin_media_producer;
GRANT EXECUTE ON FUNCTION tiyin_media.claim(), tiyin_media.renew(bigint,uuid),
  tiyin_media.finish(bigint,uuid,text,boolean,bigint,bigint,integer,jsonb), tiyin_media.queue_health() TO tiyin_media_worker;
COMMIT;
