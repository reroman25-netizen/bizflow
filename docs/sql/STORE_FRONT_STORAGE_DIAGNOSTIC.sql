BEGIN READ ONLY;

SELECT id, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id IN ('business-media', 'tiyin-media', 'tiyin-storefront-video', 'order-receipts')
ORDER BY id;

SELECT policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
ORDER BY policyname;

SELECT relrowsecurity, relforcerowsecurity
FROM pg_class
WHERE oid = 'storage.objects'::regclass;

ROLLBACK;
