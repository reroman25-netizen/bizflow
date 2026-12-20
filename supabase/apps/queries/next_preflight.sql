-- Read only. Before 01 on an authorized clone. Output contains no rows or function source.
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
  and column_name in ('id','phone','phone_confirmed_at','email_confirmed_at')) as verified_identity;
