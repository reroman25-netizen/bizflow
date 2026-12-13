begin read only;
select to_regnamespace('tiyin_profile_acl') is not null as applied,
 to_regnamespace('tiyin_profile_acl_restored') is not null as restored;
select r,attname,has_column_privilege(r,'public.profiles',attname,'INSERT') as ins,
 has_column_privilege(r,'public.profiles',attname,'UPDATE') as upd,
 has_table_privilege(r,'public.profiles','DELETE') as can_delete,
 has_table_privilege(r,'public.profiles','TRUNCATE') as can_truncate
from unnest(array['anon','authenticated','service_role']) r cross join pg_attribute
where attrelid='public.profiles'::regclass and attnum>0 and not attisdropped order by 1,2;
-- Metadata inventory only. Review definitions locally including dynamic SQL and indirect callers.
select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as signature,
 p.prosecdef,has_function_privilege('anon',p.oid,'execute') as guest,
 has_function_privilege('authenticated',p.oid,'execute') as signed_in
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname not in ('pg_catalog','information_schema') and p.prokind in ('f','p')
 and (p.prosrc ~* '(profiles|telegram_id|bonus_balance|order_access_grants|\mrole\M)'
 or (p.prosecdef and n.nspname='public')) order by 1,2;
select schemaname,viewname from pg_views where schemaname='public'
 and definition ~* '(profiles|telegram_id|bonus_balance|order_access_grants)';
rollback;
