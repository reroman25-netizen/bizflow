-- Production, separate checkout approval required. No activation.
BEGIN;
SET LOCAL ROLE postgres;
set local lock_timeout='3s';
set local statement_timeout='60s';
create function tiyin_runtime_api.channels(b uuid,a uuid) returns jsonb
language sql security definer set search_path=pg_catalog,pg_temp as $$
 select jsonb_build_object('chat',c.owner_telegram_chat_id,'recipients',c.telegram_order_recipients,
   'auto',s.courier_dispatch_mode='auto','kaspi',s.kaspi_pay_link ~ '^https://pay[.]kaspi[.]kz/')
 from public.businesses s join tiyin_apps.apps x on x.business_id=s.id and x.id=a
 left join public.business_channels c on c.business_id=s.id
 where s.id=b and s.is_active and not x.legacy
$$;
-- Use only the verified GoTrue phone already belonging to the exact actor.
-- No lookup by email/name. Do not claim a guest card or relink any order.
create function tiyin_runtime_api.new_customer(b uuid,a uuid,ord uuid,who uuid)
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare customer_name text; contact text;
begin
 if who is null then return; end if;
 select o.client_name,o.client_phone into customer_name,contact
 from public.orders o join tiyin_apps.order_origins src on src.business_id=o.business_id and src.order_id=o.id
 join public.order_access_grants g on g.business_id=o.business_id and g.order_id=o.id
 join tiyin_apps.registrations r on r.business_id=b and r.app_id=a and r.actor=who
 join auth.users u on u.id=who
 where o.id=ord and o.business_id=b and src.app_id=a and src.channel='pwa'
 and g.pwa_only and g.buyer_id=who and g.revoked_at is null
 and r.client_id is null and o.client_id is null and u.phone_confirmed_at is not null
 and u.deleted_at is null and u.email_confirmed_at is not null
 and o.client_phone ~ '^\+77[0-9]{9}$' and u.phone in(o.client_phone,substr(o.client_phone,2))
 for share of u,r,g,o;
 if not found then return; end if;
 perform pg_advisory_xact_lock(hashtextextended(b::text||who::text,44));
 if exists(select from public.clients c where c.business_id=b and (c.user_id=who or
  right(regexp_replace(c.phone,'[^0-9]','','g'),10)=right(contact,10))) then return; end if;
 insert into public.clients(business_id,name,phone,user_id,orders_count,total_spent)
 values(b,customer_name,contact,who,0,0) on conflict do nothing;
end $$;
revoke all on function tiyin_runtime_api.channels,tiyin_runtime_api.new_customer from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.channels,tiyin_runtime_api.new_customer to tiyin_runtime;
-- Retain the explicit AUTH 4.4 link and reauthentication after a first order.
do $patch$
declare src text;
begin
 src:=pg_get_functiondef('public.tiyin_buyer44(text,uuid,uuid,text,text,uuid)'::regprocedure);
 src:=replace(src,'''state'',case when linked is null then ''unlinked''',
   '''canLink'',linked is null and candidate is not null and not exists(select from tiyin_apps.registrations where app_id=app and client_id=candidate),''state'',case when linked is null then ''unlinked''');
 if strpos(src,'''canLink'',linked is null')=0 then raise exception 'Buyer contract mismatch';end if;
 execute src;
end $patch$;
create or replace function tiyin_runtime_api.receipt(uuid,text,uuid,uuid,uuid) returns jsonb
language sql security definer set search_path=pg_catalog,pg_temp as $fn$
select to_jsonb(t) from (select o.id,o.payment_provider,case when o.payment_provider='kaspi' then (select b.kaspi_pay_link from public.businesses b where b.id=o.business_id and b.kaspi_pay_link ~ '^https://pay[.]kaspi[.]kz/') end kaspi_url,o.order_code,o.total_price,o.payment_status,o.status,o.bonus_spent,o.payment_method,o.delivery_method,cr.fingerprint
 from public.order_checkout_requests cr join public.orders o on o.id=cr.order_id and o.business_id=cr.business_id
 join tiyin_apps.order_origins src on src.order_id=o.id and src.business_id=o.business_id
 join public.order_guest_sessions s on s.token_hash=cr.session_hash and s.business_id=o.business_id
 join public.order_access_grants g on g.business_id=o.business_id and g.order_id=o.id and g.session_hash=s.token_hash
 where cr.business_id=$1 and cr.session_hash=$2 and cr.request_id=$3 and src.app_id=$4 and src.channel='pwa' and s.expires_at>now() and g.pwa_only and g.revoked_at is null and g.buyer_id is not distinct from $5) t
$fn$;
revoke all on function tiyin_runtime_api.receipt from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.receipt to tiyin_runtime;
do $offline$
begin
 if exists(select from tiyin_auth.gate) or exists(select from tiyin_apps.purchase_gate)
 or not exists(select from pg_constraint where conrelid='tiyin_apps.purchase_gate'::regclass and conname='purchase_pending_activation' and convalidated)
 or has_function_privilege('service_role','public.tiyin_buyer44(text,uuid,uuid,text,text,uuid)','execute')
 then raise exception 'Unexpected activation or buyer permissions'; end if;
 if not exists(select from pg_roles where rolname='tiyin_runtime' and not rolcanlogin and not rolbypassrls and not rolsuper and not rolcreaterole and not rolcreatedb)
 or has_schema_privilege('anon','tiyin_runtime_api','usage') or has_schema_privilege('authenticated','tiyin_runtime_api','usage')
 then raise exception 'Unexpected runtime access'; end if;
end $offline$;
COMMIT;
