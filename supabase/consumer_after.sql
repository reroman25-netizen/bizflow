-- Expect 4 protected tables, both client roles blocked, service_role enabled.
begin read only;
select c.relname,c.relrowsecurity,
 not exists(select from pg_policy where polrelid=c.oid) as no_client_policies,
 not has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 and not has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as no_client_grants
from pg_class c where relnamespace='tiyin_app'::regnamespace and relkind='r';
select r,has_schema_privilege(r,'tiyin_app','USAGE') as schema_usage,
 has_function_privilege(r,'public.consumer_v1(uuid,text,uuid,uuid,text,text)','EXECUTE') as rpc
from unnest(array['anon','authenticated','service_role']) r;
select not prosecdef as invoker,proconfig as check_empty_search_path,
 not exists(select from aclexplode(coalesce(proacl,acldefault('f',proowner))) a
 where a.grantee not in (proowner,'service_role'::regrole::oid) and a.privilege_type='EXECUTE') as no_other_grants
from pg_proc where oid='public.consumer_v1(uuid,text,uuid,uuid,text,text)'::regprocedure;
select count(*)=1 as owner_bound from pg_attribute where attrelid='tiyin_app.claims'::regclass
 and attname='proprietor' and attnotnull and atttypid='uuid'::regtype;
rollback;
