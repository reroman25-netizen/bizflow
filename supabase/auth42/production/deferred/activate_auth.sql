-- AUTH 4.3B + 4.4 only. Run once instead of standalone deferred/attach.sql.
-- Requires installed steps 1–17. Checkout remains locked.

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
do $pre$
begin
 if not exists(select from pg_roles where rolname='tiyin_runtime' and rolcanlogin
  and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb)
  or pg_has_role('tiyin_runtime','service_role','member')
  or has_table_privilege('tiyin_runtime','public.orders','select')
  or has_table_privilege('tiyin_runtime','public.clients','update')
  or has_schema_privilege('authenticated','tiyin_runtime_api','usage')
  or has_schema_privilege('anon','tiyin_runtime_api','usage')
  or has_function_privilege('service_role','tiyin_runtime_api.new_customer(uuid,uuid,uuid,uuid)','execute')
  or not has_function_privilege('tiyin_runtime','tiyin_runtime_api.receipt(uuid,text,uuid,uuid,uuid)','execute')
 then raise exception 'Unexpected runtime privileges'; end if;
end $pre$;
lock table tiyin_apps.purchase_gate in share mode;
do $guard$
begin
 if exists(select from tiyin_apps.purchase_gate) or not exists(
   select from pg_constraint where conrelid='tiyin_apps.purchase_gate'::regclass
   and conname='purchase_pending_activation' and convalidated and pg_get_expr(conbin,conrelid)='false')
 then raise exception 'Checkout lock required'; end if;
 if (select count(*) from pg_trigger where tgfoid='tiyin_auth.invalidate()'::regprocedure
    and tgenabled in ('O','A') and (tgrelid,tgname) in (
    ('auth.users'::regclass,'auth43_ban'),('public.businesses'::regclass,'auth43_business'),
    ('public.clients'::regclass,'auth43_client'),('tiyin_apps.apps'::regclass,'auth43_app'),
    ('tiyin_apps.registrations'::regclass,'auth43_registration'),('tiyin_auth.customers'::regclass,'auth43_customer'))) <> 6
 then raise exception 'Missing AUTH protection'; end if;
end $guard$;
grant execute on function public.tiyin_auth43,public.tiyin_attempt,public.tiyin_buyer44 to service_role;
insert into tiyin_auth.gate values(true);
do $post$
begin
 if (select count(*) from pg_proc where pronamespace='public'::regnamespace
 and proname in ('tiyin_auth43','tiyin_attempt','tiyin_buyer44') and prosecdef
 and has_function_privilege('service_role',oid,'execute')
 and not has_function_privilege('anon',oid,'execute')
 and not has_function_privilege('authenticated',oid,'execute')) <> 3
 or not exists(select from tiyin_auth.gate) then raise exception 'AUTH activation failed'; end if;
end $post$;
notify pgrst, 'reload schema';
select exists(select from tiyin_auth.gate) as auth_enabled,
 not exists(select from tiyin_apps.purchase_gate) as checkout_off;
commit;
