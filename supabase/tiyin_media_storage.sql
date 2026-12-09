BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'storage.objects'::regclass AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Storage RLS must already be enabled';
  END IF;
  IF NOT has_schema_privilege('authenticated', 'storage', 'USAGE')
     OR NOT has_table_privilege('authenticated', 'storage.objects', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'storage.objects', 'INSERT')
  THEN
    RAISE EXCEPTION 'Standard authenticated Storage grants are missing';
  END IF;
END
$$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'tiyin-media', 'tiyin-media', true, 104857600,
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']
)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'tiyin-media' AND name = 'tiyin-media' AND public IS TRUE
      AND file_size_limit = 104857600
      AND allowed_mime_types @> ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']
      AND allowed_mime_types <@ ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']
  ) THEN
    RAISE EXCEPTION 'Existing tiyin-media configuration differs';
  END IF;
END
$$;

DROP POLICY IF EXISTS tiyin_media_read_guard ON storage.objects;
CREATE POLICY tiyin_media_read_guard ON storage.objects
AS RESTRICTIVE FOR SELECT TO PUBLIC
USING (
  bucket_id IS DISTINCT FROM 'tiyin-media'
  OR (
    auth.uid() IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.businesses b
      WHERE b.id::text = split_part(storage.objects.name, '/', 1)
        AND b.owner_id = auth.uid()
    )
  )
);

DROP POLICY IF EXISTS tiyin_media_owner_read ON storage.objects;
CREATE POLICY tiyin_media_owner_read ON storage.objects
FOR SELECT TO authenticated USING (bucket_id = 'tiyin-media');

DROP POLICY IF EXISTS tiyin_media_insert_guard ON storage.objects;
CREATE POLICY tiyin_media_insert_guard ON storage.objects
AS RESTRICTIVE FOR INSERT TO PUBLIC
WITH CHECK (
  bucket_id IS DISTINCT FROM 'tiyin-media'
  OR (
    auth.uid() IS NOT NULL
    AND name ~ '^[a-f0-9-]+/(logos|covers|products)/[a-zA-Z0-9_-]+[.](png|jpe?g|webp|gif|avif)$'
    AND (split_part(name, '/', 2) <> 'logos' OR name ~ '[.](png|jpe?g|webp)$')
    AND EXISTS (
      SELECT 1 FROM public.businesses b
      WHERE b.id::text = split_part(storage.objects.name, '/', 1)
        AND b.owner_id = auth.uid()
    )
  )
);

DROP POLICY IF EXISTS tiyin_media_owner_insert ON storage.objects;
CREATE POLICY tiyin_media_owner_insert ON storage.objects
FOR INSERT TO authenticated WITH CHECK (bucket_id = 'tiyin-media');

DROP POLICY IF EXISTS tiyin_media_no_client_update ON storage.objects;
CREATE POLICY tiyin_media_no_client_update ON storage.objects
AS RESTRICTIVE FOR UPDATE TO PUBLIC
USING (bucket_id IS DISTINCT FROM 'tiyin-media')
WITH CHECK (bucket_id IS DISTINCT FROM 'tiyin-media');

DROP POLICY IF EXISTS tiyin_media_no_client_delete ON storage.objects;
CREATE POLICY tiyin_media_no_client_delete ON storage.objects
AS RESTRICTIVE FOR DELETE TO PUBLIC
USING (bucket_id IS DISTINCT FROM 'tiyin-media');

COMMIT;
