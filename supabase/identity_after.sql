BEGIN READ ONLY;
SELECT r,NOT has_schema_privilege(r,'tiyin_identity','USAGE,CREATE') AS private,
 NOT has_table_privilege(r,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS no_table_access,
 c.relrowsecurity AS rls,p.prosecdef AS definer,p.proconfig=ARRAY['search_path=""'] AS path_ok,
 has_function_privilege(r,p.oid,'EXECUTE')=(r='service_role') AS execute_ok
FROM unnest(ARRAY['anon','authenticated','service_role']) r,pg_class c,pg_proc p
WHERE c.oid='tiyin_identity.challenge'::regclass AND p.oid='public.tiyin_identity_challenge(text,text,text,uuid,text,text,text)'::regprocedure;
ROLLBACK;
