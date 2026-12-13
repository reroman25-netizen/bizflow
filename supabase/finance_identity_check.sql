-- Run before and after. Metadata only, no source or user data returned.
BEGIN READ ONLY;
WITH expected(sig,baseline,hardened) AS (VALUES
 ('public.adjust_client_bonus(uuid,uuid,uuid,text,integer,text)','737d2f3d14db1885b88d37fdb575609cb59d6ef87f3d4f6b40d988964193b801','737d2f3d14db1885b88d37fdb575609cb59d6ef87f3d4f6b40d988964193b801'),
 ('public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid)','3390a68dd44fb156df0a80d50f9d5d859728b2af9f814e23b688b3e2910d2de4','22aef3e7ae38454b88ecefded6d8de4b61867a4c47c74e5638484da0a86095f2'),
 ('public.merge_bonus_clients(uuid,text)','c234d389b023ee979fe6469a03ee78ac2ce1231db1abfae7c0f4d4ae94c73eb6','34a62b5a58ae1f5af3e4325c08efa94529e63cc72f3f7cf9e645ccfdf8049df0'),
 ('public.prepare_invoice_bonus_order(uuid,uuid,uuid,boolean,jsonb)','6663622388173af5f76f0585deb5a2ec77ccf475e799b637707ef6a7632e05b8','ab091d46942d1dc1d30b816993ff149951d6dca8c3a967146ffb2f4c0c650a7e'),
 ('public.settle_order_bonus(uuid,uuid,text,uuid)','0cc0f26a8669604a40d1e9313f7561bae3bdf036ef8240b24d3bca4e9a020335','15ac178b6af9280c044f3183c32908a570fd06a482f7e87ef9cd4d6496373491')
)
SELECT sig,encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=baseline AS matches_before,
 encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=hardened AS matches_after,
 pg_get_userbyid(p.proowner) AS function_owner,current_user AS current_role_name,
 session_user AS session_role,pg_has_role(current_user,p.proowner,'USAGE') AS owner_role_access,
 p.prosecdef AS definer,(p.proowner='postgres'::regrole
   AND current_user IN ('postgres','supabase_admin')
   AND session_user IN ('postgres','supabase_admin')
   AND pg_has_role(current_user,p.proowner,'USAGE')
   AND pg_has_role(session_user,p.proowner,'USAGE')
   AND has_schema_privilege(current_user,'public','CREATE')
   AND has_database_privilege(current_user,current_database(),'TEMP')) AS owner_ok,
 p.proconfig=ARRAY['search_path=""'] AS path_ok,
 (SELECT count(*) FROM pg_proc q WHERE q.pronamespace=p.pronamespace AND q.proname=p.proname) AS variants,
 has_function_privilege('service_role',p.oid,'EXECUTE') AS service_exec,
 has_function_privilege('anon',p.oid,'EXECUTE') AS guest_exec,
 has_function_privilege('authenticated',p.oid,'EXECUTE') AS user_exec,
 NOT EXISTS(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   where a.grantee not in (p.proowner,'service_role'::regrole::oid)) AS acl_ok
FROM expected LEFT JOIN pg_proc p ON p.oid=to_regprocedure(sig);
SELECT r,t,has_table_privilege(r,t,'DELETE') AS can_delete,
 has_table_privilege(r,t,'TRUNCATE') AS can_truncate
FROM unnest(array['anon','authenticated']) r CROSS JOIN unnest(array[
 'public.profiles','public.clients','public.cashback_transactions','public.orders',
 'public.business_invoices','public.order_access_grants','public.businesses']) t;
SELECT r,has_schema_privilege(r,'tiyin_finance','USAGE') AS schema_usage,
 has_schema_privilege(r,'tiyin_finance','CREATE') AS schema_create
FROM unnest(array['anon','authenticated','service_role']) r;
ROLLBACK;
