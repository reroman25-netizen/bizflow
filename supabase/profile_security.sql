-- Owner-run once after preflight. Do not expose this schema.
begin;
set local lock_timeout = '5s';
lock table public.profiles in access exclusive mode;
do $$
begin
 if not exists(select from pg_class where oid='public.profiles'::regclass and relrowsecurity)
 or exists(select from pg_roles where rolname in ('anon','authenticated')
   and (rolsuper or rolbypassrls or pg_has_role(oid,'service_role','member')))
 or exists(select from pg_policy where polrelid='public.profiles'::regclass and polcmd in ('*','d'))
 then raise exception 'Check profile isolation before migration'; end if;
end $$;
-- Keep the effective direct ACL, including explicit column grants, for a reviewed rollback.
create schema tiyin_profile_acl;
revoke all on schema tiyin_profile_acl from public,anon,authenticated,service_role;
create table tiyin_profile_acl.previous as
with rights as (
 select null::name col,relacl acl from pg_class where oid='public.profiles'::regclass
 union all
 select attname,attacl from pg_attribute where attrelid='public.profiles'::regclass and attnum>0 and not attisdropped
)
select col,grantee,privilege_type,is_grantable from rights cross join lateral aclexplode(acl)
where grantee in (0,'anon'::regrole::oid,'authenticated'::regrole::oid)
and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE');
revoke all on tiyin_profile_acl.previous from public,anon,authenticated,service_role;
alter table tiyin_profile_acl.previous enable row level security;
revoke insert,update,delete,truncate on public.profiles from public,anon,authenticated;
revoke insert(id,email,full_name,role,created_at,telegram_id,telegram_username),
 update(id,email,full_name,role,created_at,telegram_id,telegram_username)
 on public.profiles from public,anon,authenticated;
-- Existing RLS restricts registration to one's own id and client/business.
grant insert(id,email,full_name,role),update(full_name) on public.profiles to authenticated;
do $$
begin
 if exists(select from unnest(array['anon','authenticated']) r
   cross join pg_attribute a where a.attrelid='public.profiles'::regclass and attnum>0 and not attisdropped
   and ((has_column_privilege(r,'public.profiles',attname,'INSERT') and
       (r='anon' or attname not in ('id','email','full_name','role')))
    or (has_column_privilege(r,'public.profiles',attname,'UPDATE') and (r='anon' or attname<>'full_name'))
    or has_table_privilege(r,'public.profiles','TRUNCATE,DELETE')))
 or not has_table_privilege('service_role','public.profiles','UPDATE')
 or not has_table_privilege('service_role','public.profiles','INSERT')
 then raise exception 'Unexpected inherited profile grants or missing service access'; end if;
end $$;
notify pgrst,'reload schema';
commit;
