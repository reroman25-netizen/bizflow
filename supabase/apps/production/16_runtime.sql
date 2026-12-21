-- Production, separate checkout approval required. No activation.
BEGIN;
SET LOCAL ROLE postgres;
set local lock_timeout='3s';
set local statement_timeout='60s';
create role tiyin_runtime nologin noinherit nosuperuser nobypassrls;
create schema tiyin_runtime_api;
revoke all on schema tiyin_runtime_api from public,anon,authenticated,service_role;
grant usage on schema tiyin_runtime_api to tiyin_runtime;

create function tiyin_runtime_api.binding(uuid) returns table(business uuid,app uuid,auth_enabled boolean)
language sql security definer set search_path=pg_catalog,pg_temp as $fn$
select a.business_id business,a.id app,a.auth_enabled from tiyin_apps.apps a join public.businesses b on b.id=a.business_id and b.is_active where a.id=$1 and not a.legacy and exists(select from tiyin_apps.designs d where d.app_id=a.id and d.business_id=a.business_id and d.state='published')
$fn$;
revoke all on function tiyin_runtime_api.binding from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.binding to tiyin_runtime;

create function tiyin_runtime_api.snapshot(uuid,uuid) returns jsonb
language sql security definer set search_path=pg_catalog,pg_temp as $fn$
select to_jsonb(t) from (
select a.name,a.settings->'profile' profile,a.settings->'shop' shop,d.document,
 coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'price',p.price,
 'description',p.description,'old_price',p.old_price,'badges',p.badges,'duration_label',p.duration_label,'gallery_urls',p.gallery_urls,'category',p.category,'item_type',p.item_type,'image_url',p.image_url) order by m.position,p.id)
 from tiyin_apps.placements m join public.products p on p.business_id=m.business_id and p.id=m.product_id
 where m.business_id=a.business_id and m.app_id=a.id and m.published and p.is_available), '[]') products
 from tiyin_apps.apps a join public.businesses b on b.id=a.business_id and b.is_active
 join tiyin_apps.designs d on d.business_id=a.business_id and d.app_id=a.id and d.state='published'
 where a.business_id=$1 and a.id=$2 and not a.legacy order by d.revision desc limit 1) t
$fn$;
revoke all on function tiyin_runtime_api.snapshot from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.snapshot to tiyin_runtime;

create function tiyin_runtime_api.business_lock(uuid) returns void
language sql security definer set search_path=pg_catalog,pg_temp as $fn$
select tiyin_finance.lock_business($1)
$fn$;
revoke all on function tiyin_runtime_api.business_lock from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.business_lock to tiyin_runtime;

create function tiyin_runtime_api.shop(uuid,uuid) returns table(owner_id uuid)
language sql security definer set search_path=pg_catalog,pg_temp as $fn$
select b.owner_id from public.businesses b join tiyin_apps.apps a on a.business_id=b.id where b.id=$1 and a.id=$2 and b.is_active and a.auth_enabled and not a.legacy and a.settings->'shop'='true' for share of a,b
$fn$;
revoke all on function tiyin_runtime_api.shop from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.shop to tiyin_runtime;

create function tiyin_runtime_api.check_session(uuid,uuid,text) returns table(ctx jsonb)
language sql security definer set search_path=pg_catalog,pg_temp as $fn$
select public.tiyin_auth43('check','storefront',$1,$2,$3,null,null,null) ctx
$fn$;
revoke all on function tiyin_runtime_api.check_session from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.check_session to tiyin_runtime;

create function tiyin_runtime_api.products_lock(uuid,uuid) returns table(id uuid)
language sql security definer set search_path=pg_catalog,pg_temp as $fn$
select p.id from public.products p join tiyin_apps.placements m on m.product_id=p.id and m.business_id=p.business_id where m.business_id=$1 and m.app_id=$2 for share of p,m
$fn$;
revoke all on function tiyin_runtime_api.products_lock from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.products_lock to tiyin_runtime;

create function tiyin_runtime_api.management(uuid,uuid,uuid) returns table(m jsonb)
language sql security definer set search_path=pg_catalog,pg_temp as $fn$
select public.tiyin_apps_management($1,'management',$2,jsonb_build_object('business',$3::text)) m
$fn$;
revoke all on function tiyin_runtime_api.management from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.management to tiyin_runtime;
grant create,usage on schema tiyin_runtime_api to service_role;
alter function tiyin_runtime_api.management(uuid,uuid,uuid) owner to service_role;
revoke create,usage on schema tiyin_runtime_api from service_role;

create function tiyin_runtime_api.wallet(uuid,uuid,uuid) returns table(balance bigint)
language sql security definer set search_path=pg_catalog,pg_temp as $fn$
select tiyin_finance.balance(c,b.cashback_expire_days) balance from public.clients c join public.businesses b on b.id=c.business_id where c.business_id=$1 and c.id=$2 and c.user_id=$3 for update of c
$fn$;
revoke all on function tiyin_runtime_api.wallet from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.wallet to tiyin_runtime;

create function tiyin_runtime_api.reserve_guest(uuid,text) returns void
language sql security definer set search_path=pg_catalog,pg_temp as $fn$
insert into public.order_guest_sessions values($1,$2,now()+interval '7 days')
$fn$;
revoke all on function tiyin_runtime_api.reserve_guest from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.reserve_guest to tiyin_runtime;

create function tiyin_runtime_api.reserve_scope(uuid,text,uuid,uuid,boolean) returns void
language sql security definer set search_path=pg_catalog,pg_temp as $fn$
insert into tiyin_apps.checkout_scopes(business_id,session_hash,app_id,channel,actor,loyalty) values($1,$2,$3,'pwa',$4,$5)
$fn$;
revoke all on function tiyin_runtime_api.reserve_scope from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.reserve_scope to tiyin_runtime;

create function tiyin_runtime_api.place_order(uuid,text,uuid,text,jsonb,uuid,uuid) returns table(id uuid,created boolean,client_id uuid)
language sql security definer set search_path=pg_catalog,pg_temp as $fn$
select * from tiyin_apps.place_order($1,$2,$3,$4,$5,$6,$7)
$fn$;
revoke all on function tiyin_runtime_api.place_order from public,anon,authenticated,service_role;
grant execute on function tiyin_runtime_api.place_order to tiyin_runtime;

create function tiyin_runtime_api.receipt(uuid,text,uuid,uuid,uuid) returns jsonb
language sql security definer set search_path=pg_catalog,pg_temp as $fn$
select to_jsonb(t) from (select o.order_code,o.total_price,o.payment_status,o.status,o.bonus_spent,o.payment_method,o.delivery_method,cr.fingerprint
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
