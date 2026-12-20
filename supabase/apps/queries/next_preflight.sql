-- Owner check before installing APPS. One SELECT, no business records or secrets in output.
-- Run as the intended migration owner. A false/NULL flag requires review, not extra grants.
select current_setting('server_version_num') as pg_version,
 to_regnamespace('tiyin_runtime_api') is null as free_namespace,
 to_regrole('tiyin_runtime') is null as free_runtime,
 to_regprocedure('public.settle_order_bonus(uuid,uuid,text,uuid)') is not null as settlement,
 to_regprocedure('tiyin_finance.lock_business(uuid)') is not null as lock_ready,
 to_regprocedure('tiyin_finance.balance(public.clients,integer)') is not null as balance_ready,
 exists(select from pg_proc where oid=to_regprocedure('public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid)')
  and proowner=current_user::regrole and prosecdef and
  encode(sha256(convert_to(prosrc,'UTF8')),'hex')='83641c11e9968e371fe51b79a01c2f55d391fe1f20dc625c1e58d47a4110a1a0') as checkout_matches,
 (select count(*)=4 from information_schema.columns where table_schema='auth' and table_name='users'
  and column_name in ('id','phone','phone_confirmed_at','email_confirmed_at')) as verified_identity,
 current_user='postgres' and has_database_privilege(current_database(),'CREATE')
  and has_schema_privilege('public','CREATE') as migration_owner,
 (select rolsuper or rolcreaterole from pg_roles where rolname=current_user) as can_create_role,
 exists(select from pg_roles where rolname='service_role' and rolbypassrls
   and pg_has_role(current_user,oid,'MEMBER')) as can_transfer_management,
 has_schema_privilege('auth','USAGE') and has_column_privilege('auth.users','id','REFERENCES')
  and has_table_privilege('auth.users','TRIGGER') as auth_ddl,
 (select bool_and(has_table_privilege(t,'SELECT') and has_any_column_privilege(t,'UPDATE'))
  from (values ('auth.users'),('auth.sessions')) v(t)) as auth_row_locks,
 (select count(*)=8 from information_schema.columns where table_schema='auth'
  and ((table_name='users' and column_name in ('deleted_at','is_anonymous','banned_until','phone_confirmed_at'))
  or (table_name='sessions' and column_name in ('id','created_at','user_id','not_after')))) as auth_contract,
 (select count(*)=5 and bool_and(pg_has_role(current_user,c.relowner,'USAGE'))
  from pg_class c where c.relnamespace='public'::regnamespace
  and c.relname in ('businesses','orders','clients','products','order_access_grants')) as table_ownership,
 has_schema_privilege('service_role','public','USAGE') and
 (select bool_and(has_table_privilege('service_role',t,'SELECT'))
  from (values ('public.businesses'),('public.products'),('public.orders'),
   ('public.business_payment_secrets'),('public.business_delivery_secrets')) v(t)) as service_reads,
 to_regnamespace('tiyin_apps') is null and to_regnamespace('tiyin_auth') is null
  and not exists(select from pg_proc where pronamespace='public'::regnamespace and
   (proname like 'tiyin_apps_%' or proname in ('tiyin_auth42','tiyin_auth43','tiyin_attempt','tiyin_access','tiyin_buyer44')))
  and not exists(select from pg_trigger where tgname in ('auth43_ban','auth43_business','auth43_client'))
  and not exists(select from pg_attribute where attrelid='public.order_access_grants'::regclass
   and attname='pwa_only' and not attisdropped) as clean_install,
 to_regclass('public.apps_product_scope') is null and to_regclass('public.apps_client_scope') is null
  and to_regclass('public.apps_order_scope') is null as free_indexes,
 not exists(select from public.businesses where name is null or length(btrim(name)) not between 1 and 160)
  and not exists(select from public.businesses group by owner_id having count(*)>1) as seed_ready,
 exists(select from pg_proc where oid=to_regprocedure('public.create_order_with_access(uuid,text,uuid,text,jsonb,uuid)')
   and has_function_privilege('service_role',oid,'EXECUTE')
   and not has_function_privilege('anon',oid,'EXECUTE')
   and not has_function_privilege('authenticated',oid,'EXECUTE')) as checkout_acl;
