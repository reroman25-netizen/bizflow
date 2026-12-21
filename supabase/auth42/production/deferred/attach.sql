-- Only before separately approved activation. Keeps AUTH offline.
BEGIN;
SET LOCAL ROLE postgres;
set local lock_timeout='3s';
set local statement_timeout='60s';
lock table tiyin_auth.gate in access exclusive mode;
do $guard$
begin
 if exists(select from tiyin_auth.gate) or exists(select from tiyin_auth.sessions where revoked_at is null)
 then raise exception 'AUTH must be offline'; end if;
end $guard$;
do $pending$
begin
 if not exists(select from pg_constraint where conrelid='tiyin_auth.gate'::regclass
 and conname='auth43_pending_triggers' and convalidated) then raise exception 'Missing activation lock'; end if;
end $pending$;
do $acl$
begin
 if exists (
  select from pg_proc p cross join (values ('anon'),('authenticated'),('service_role')) r(role_name)
  where p.pronamespace='public'::regnamespace
    and p.proname in ('tiyin_auth42','tiyin_auth43','tiyin_attempt','tiyin_access','tiyin_buyer44')
    and has_function_privilege(r.role_name,p.oid,'EXECUTE')
 ) or exists (
  select from (values ('anon'),('authenticated'),('service_role')) r(role_name)
  where has_schema_privilege(r.role_name,'tiyin_auth','USAGE')
 ) then raise exception 'Unexpected AUTH access'; end if;
end $acl$;
do $$ begin if not pg_has_role(session_user, (select relowner from pg_class where oid='auth.users'::regclass), 'USAGE') then raise exception 'Session role cannot detach auth.users trigger'; end if; end $$;
create trigger auth43_ban after update of banned_until,deleted_at,email_confirmed_at on auth.users for each row
 when (new.banned_until>now() or new.deleted_at is not null or new.email_confirmed_at is null) execute function tiyin_auth.invalidate();
create trigger auth43_business after update of owner_id,is_active or delete on public.businesses for each row execute function tiyin_auth.invalidate();
create trigger auth43_client after update of user_id,business_id or delete on public.clients for each row execute function tiyin_auth.invalidate();
alter table tiyin_auth.gate drop constraint auth43_pending_triggers;
COMMIT;
