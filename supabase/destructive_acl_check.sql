-- Read only. Two rows per relation, including indirect SET ROLE paths (PG15).
BEGIN READ ONLY;
WITH targets AS (
 SELECT c.oid,c.relname,c.relowner,c.relacl,c.relrowsecurity
 FROM unnest(ARRAY['public.profiles','public.clients','public.businesses','public.business_invoices',
 'public.cashback_transactions','public.orders','public.order_access_grants']) t
 JOIN pg_class c ON c.oid=t::regclass
)
SELECT c.relname,priv,c.relrowsecurity AS rls,
 EXISTS(SELECT FROM pg_policy WHERE polrelid=c.oid AND polcmd IN ('d','*')) AS delete_policy,
 has_table_privilege('anon',c.oid,priv) AS anon_effective,
 has_table_privilege('authenticated',c.oid,priv) AS authenticated_effective,
 has_table_privilege('service_role',c.oid,priv) AS service_effective,
 EXISTS(SELECT FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
        WHERE a.grantee=0 AND a.privilege_type=priv) AS via_public,
 ARRAY(SELECT DISTINCT r.rolname::text FROM pg_roles r
       JOIN aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a ON a.grantee=r.oid
       WHERE a.privilege_type=priv AND r.rolname NOT IN ('anon','authenticated')
       AND (pg_has_role('anon',r.oid,'MEMBER') OR pg_has_role('authenticated',r.oid,'MEMBER'))) AS parent_grants,
 ARRAY(SELECT r.rolname::text FROM pg_roles r
       WHERE (pg_has_role('anon',r.oid,'MEMBER') OR pg_has_role('authenticated',r.oid,'MEMBER'))
       AND (r.rolsuper OR r.oid=c.relowner OR has_table_privilege(r.oid,c.oid,priv))) AS reachable
FROM targets c CROSS JOIN unnest(ARRAY['DELETE','TRUNCATE']) priv ORDER BY 1,2;
ROLLBACK;
