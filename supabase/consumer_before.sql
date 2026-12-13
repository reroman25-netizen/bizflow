-- Owner only. Read-only. Expect all booleans true. No business rows.
begin read only;
select current_setting('server_version_num') as version,
 to_regnamespace('tiyin_app') is null as schema_free,
 not exists (select from pg_proc where pronamespace='public'::regnamespace and proname='consumer_v1') as rpc_free,
 exists(select from pg_roles where rolname='service_role' and rolbypassrls) as bypass_rls,
 not exists(select from pg_roles where rolname in ('anon','authenticated') and
 (rolsuper or rolbypassrls or pg_has_role(oid,'service_role','MEMBER'))) as isolated,
 has_schema_privilege(current_user,'auth','USAGE') as auth_usage;
with required(tbl,col,typ) as (values
 ('auth.users','id','uuid'),('public.businesses','id','uuid'),
 ('public.businesses','owner_id','uuid'),('public.businesses','is_active','boolean'),
 ('public.clients','id','uuid'),('public.clients','business_id','uuid'),
 ('public.clients','user_id','uuid'),('public.clients','bonus_balance','integer'),
 ('public.clients','bonus_expires_at','timestamp with time zone'),
 ('public.connect_threads','business_id','uuid'),('public.connect_threads','scope','text'),
 ('public.connect_threads','subject','text'),('public.connect_threads','id','uuid'),
 ('public.connect_threads','updated_at','timestamp with time zone'))
select tbl,col,coalesce(a.atttypid=typ::regtype,false) as type_ok,
 case when col='id' and tbl<>'public.connect_threads' then
 has_column_privilege(current_user,tbl,col,'REFERENCES') and exists(
 select from pg_constraint where conrelid=a.attrelid and contype in ('p','u')
 and conkey=array[a.attnum] and not condeferrable and convalidated) else true end as fk_ok
from required left join pg_attribute a on a.attrelid=to_regclass(tbl) and a.attname=col and not a.attisdropped;
select t, has_table_privilege('service_role',t,'SELECT') as can_read,
 case when t in ('public.clients','public.businesses') then has_table_privilege('service_role',t,'UPDATE') else true end as row_lock_ok
from unnest(array['public.clients','public.businesses','public.connect_threads','public.connect_thread_state','public.connect_messages']) as t;
select pg_get_function_result(p.oid) as check_result,
 has_function_privilege('service_role',p.oid,'EXECUTE') as service_ok,
 not has_function_privilege('anon',p.oid,'EXECUTE') and not has_function_privilege('authenticated',p.oid,'EXECUTE') as private
from pg_proc p where oid=to_regprocedure('public.connect_list_threads(uuid,text,text,text)');
-- Review any true privilege against enforced policies before proceeding.
select r,t,col,has_column_privilege(r,t,col,'INSERT') as may_insert,
 has_column_privilege(r,t,col,'UPDATE') as may_update
from unnest(array['anon','authenticated']) r
cross join (values ('public.profiles','telegram_id'),('public.profiles','role'),
 ('public.clients','user_id'),('public.clients','bonus_balance'),
 ('public.businesses','owner_id')) fields(t,col);
select tablename,policyname,cmd,roles,qual is not null as has_using,
 with_check is not null as has_check from pg_policies
where schemaname='public' and tablename in ('profiles','businesses','clients','order_access_grants')
order by tablename,policyname;
rollback;
