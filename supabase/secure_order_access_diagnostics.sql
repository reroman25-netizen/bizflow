-- Read-only. Review before authorizing any change to existing orders policies.
SELECT policyname, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('orders', 'deliveries');

SELECT r.rolname, t.name,
       has_any_column_privilege(r.oid, t.name, 'SELECT') AS can_read,
       has_any_column_privilege(r.oid, t.name, 'INSERT') AS can_insert,
       has_any_column_privilege(r.oid, t.name, 'UPDATE') AS can_update,
       has_table_privilege(r.oid, t.name, 'DELETE') AS can_delete
FROM pg_roles r CROSS JOIN (VALUES ('public.orders'), ('public.deliveries')) t(name)
WHERE r.rolname IN ('anon', 'authenticated', 'service_role');

SELECT pubname, schemaname, tablename, attnames, rowfilter
FROM pg_publication_tables WHERE schemaname = 'public' AND tablename IN ('orders', 'deliveries');
