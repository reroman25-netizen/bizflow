-- Extend the disposable stage 3 database for the existing Dashboard routes.
drop function public.tiyin_apps_workspace(uuid,text,uuid,jsonb);
drop function tiyin_apps.lock_owner(uuid,uuid);
alter table tiyin_apps.apps alter column id set default gen_random_uuid();
alter table tiyin_apps.apps add column created_at timestamptz default now();
alter table tiyin_apps.designs add column created_at timestamptz default now();
grant insert on tiyin_apps.apps to service_role;
grant update(name) on tiyin_apps.apps to service_role;
grant select on tiyin_apps.designs to service_role;
grant select on public.businesses to authenticated;
alter table public.profiles add column telegram_id bigint;
alter table public.profiles add column telegram_username text;
alter table public.businesses
  add column slug text, add column plan_tier text default 'base', add column paid_until timestamptz,
  add column pro_trial_ends_at timestamptz, add column trial_ends_at timestamptz,
  add column kaspi_pay_link text, add column halyk_enabled boolean default false,
  add column halyk_api_enabled boolean default false, add column freedom_api_enabled boolean default false,
  add column delivery_enabled boolean default false, add column delivery_api_enabled boolean default false,
  add column cashback_enabled boolean default false, add column logo_url text,
  add column services_description text, add column tagline text, add column phone text,
  add column address text, add column working_hours text, add column telegram text, add column instagram text,
  add column whatsapp text, add column delivery_pickup_address text, add column delivery_pricing_mode text,
  add column delivery_fixed_price integer, add column delivery_free_from integer, add column delivery_min_order integer,
  add column cashback_percent integer, add column cashback_max_redeem_percent integer;
create table public.orders(
  id uuid primary key, business_id uuid references public.businesses, created_at timestamptz default now(),
  order_code text, client_name text, client_phone text, comment text, items jsonb default '[]',
  total_price integer, status text, payment_method text, payment_status text, payment_provider text,
  receipt_url text, receipt_uploaded_at timestamptz, delivery_method text, delivery_fee integer,
  delivery_address text, bonus_spent integer, bonus_earned integer, source text
);
create table public.clients(id uuid primary key,business_id uuid references public.businesses,last_order_at timestamptz);
create table public.deliveries(id uuid primary key,business_id uuid references public.businesses,created_at timestamptz);
create table tiyin_apps.order_origins(
 business_id uuid, app_id uuid, order_id uuid, channel text,
 foreign key(business_id,app_id) references tiyin_apps.apps(business_id,id)
);
create table tiyin_apps.services(
 business_id uuid, app_id uuid, service text, enabled boolean, settings jsonb,
 unique(app_id,service), foreign key(business_id,app_id) references tiyin_apps.apps(business_id,id)
);
create table public.business_payment_secrets(
 business_id uuid primary key, halyk_client_id text, halyk_client_secret text, halyk_terminal_id text,
 halyk_test_mode boolean, freedom_secret_key text, freedom_merchant_id text, freedom_test_mode boolean
);
create table public.business_delivery_secrets(business_id uuid primary key,yandex_api_token text,yandex_test_mode boolean);
grant select on public.orders, public.business_payment_secrets, public.business_delivery_secrets, tiyin_apps.order_origins to service_role;
grant select,insert,update on tiyin_apps.services to service_role;
do $$
declare t text;
begin
  foreach t in array array['orders','clients','deliveries'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy local_owner_read on public.%I to authenticated using (exists(select from public.businesses b where b.id=business_id and b.owner_id=public.blocks_test_uid()))',t);
  end loop;
end $$;
