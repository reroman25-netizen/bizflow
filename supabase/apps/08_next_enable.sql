-- Explicit operator action AFTER private connection provisioning, only on isolated staging.
begin;
set local lock_timeout='3s';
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
revoke execute on function public.tiyin_auth42 from service_role;
grant execute on function public.tiyin_auth43,public.tiyin_attempt,public.tiyin_buyer44 to service_role;
insert into tiyin_auth.gate values(true) on conflict do nothing;
insert into tiyin_apps.purchase_gate values(true) on conflict do nothing;
commit;
