// Synthetic columns representing the existing business configuration in a disposable DB.
exports.schema = `
alter table public.businesses add column logo_url text,add column instagram text,
 add column plan_tier text default 'pro', add column paid_until timestamptz,add column trial_ends_at timestamptz,add column pro_trial_ends_at timestamptz,
 add column kaspi_pay_link text,add column halyk_enabled boolean,add column halyk_api_enabled boolean,add column freedom_api_enabled boolean,
 add column delivery_enabled boolean,add column delivery_api_enabled boolean,add column delivery_pricing_mode text,add column delivery_pickup_address text,
 add column delivery_fixed_price integer,add column delivery_free_from integer,add column delivery_min_order integer,
 add column cashback_enabled boolean,add column cashback_percent numeric,add column cashback_max_redeem_percent integer;
create table public.business_payment_secrets(business_id uuid primary key,halyk_client_id text,halyk_terminal_id text,halyk_client_secret text,halyk_test_mode boolean,freedom_merchant_id text,freedom_secret_key text,freedom_test_mode boolean);
create table public.business_delivery_secrets(business_id uuid primary key,yandex_api_token text,yandex_test_mode boolean);
grant select on public.business_payment_secrets,public.business_delivery_secrets to service_role;`;
exports.seed = (a) => `
update public.businesses set address='Алматы, пр. Абая, 44',phone='+7 000 000 00 00',tagline='Мастерская керамики',kaspi_pay_link='https://fixture.invalid/private',halyk_api_enabled=true,freedom_api_enabled=true,delivery_enabled=true,delivery_api_enabled=true,delivery_pricing_mode='fixed',delivery_fixed_price=1500,delivery_free_from=25000,cashback_enabled=true,cashback_percent=5,cashback_max_redeem_percent=30 where id='${a}';
insert into public.business_payment_secrets values ('${a}','private-client','private-terminal','private-secret',true,'private-merchant',null,true);
insert into public.business_delivery_secrets values ('${a}','private-token',true);`;
