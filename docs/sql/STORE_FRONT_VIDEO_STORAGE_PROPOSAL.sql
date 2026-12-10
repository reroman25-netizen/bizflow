-- Proposal for owner approval. Apply after checking backup and Storage limits.
-- New public marketing videos only. No legacy object or bucket is changed.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'storage.objects'::regclass AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Storage RLS must already be enabled';
  END IF;
END
$$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('tiyin-storefront-video', 'tiyin-storefront-video', true, 52428800,
        ARRAY['video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp'])
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'tiyin-storefront-video'
      AND name = id AND public IS TRUE AND file_size_limit = 52428800
      AND allowed_mime_types @> ARRAY['video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp']
      AND allowed_mime_types <@ ARRAY['video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp']
  ) THEN
    RAISE EXCEPTION 'Existing video bucket configuration differs';
  END IF;
END
$$;

-- Prevent client listing and mutations even if a permissive legacy policy exists.
-- Public URL reads of an individual object are served by the Storage public endpoint.
DROP POLICY IF EXISTS tiyin_storefront_video_server_only ON storage.objects;
CREATE POLICY tiyin_storefront_video_server_only ON storage.objects
AS RESTRICTIVE FOR ALL TO PUBLIC
USING (bucket_id IS DISTINCT FROM 'tiyin-storefront-video')
WITH CHECK (bucket_id IS DISTINCT FROM 'tiyin-storefront-video');

COMMIT;
