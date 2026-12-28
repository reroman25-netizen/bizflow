-- Disposable integration fixture for prerequisite core tables. Checkout and
-- authorization routines are loaded from their existing SQL by the runner.
drop schema tiyin_runtime_api cascade;
drop role tiyin_runtime;
alter table tiyin_apps.order_origins add primary key(order_id);
alter table public.clients
  alter column id set default gen_random_uuid(),
  add column user_id uuid references auth.users(id), add column phone text,
  add column name text, add column orders_count integer, add column total_spent integer,
  add column bonus_balance integer default 0, add column bonus_expires_at timestamptz,
  add unique(business_id,phone), add unique(business_id,id);
alter table public.orders
  alter column id set default gen_random_uuid(),
  add column client_id uuid references public.clients, add column user_id uuid,
  add column cashback_awarded_at timestamptz, add column cashback_refunded_at timestamptz,
  add column terms_accepted_at timestamptz;
alter table public.businesses
  add column cashback_expire_days integer default 90, add column cashback_welcome_bonus integer default 0,
  add column invoice_cashback_enabled boolean default true, add column courier_dispatch_mode text default 'manual';
alter table public.deliveries
  alter column id set default gen_random_uuid(), add column order_id uuid unique references public.orders,
  add column status text, add column provider text, add column provider_price integer,
  add column courier_id uuid, add column courier_name text, add column courier_phone text,
  add column courier_payout integer, add column assigned_at timestamptz, add column updated_at timestamptz,
  add column pickup_address text, add column pickup_lat float8, add column pickup_lng float8,
  add column dropoff_address text, add column dropoff_lat float8, add column dropoff_lng float8,
  add column distance_km numeric(6,2), add column eta_minutes integer;
create table public.business_channels(business_id uuid primary key, owner_telegram_chat_id text, telegram_order_recipients jsonb);
create table public.business_couriers(id uuid primary key, business_id uuid, is_active boolean, courier_verified_at timestamptz);
create table public.delivery_events(delivery_id uuid, event_type text, status_to text, payload jsonb);
create table public.cashback_transactions(id uuid primary key default gen_random_uuid(),
  business_id uuid, client_id uuid, order_id uuid, order_code text, type text,
  amount integer, balance_after integer, note text, created_at timestamptz default now());
create table tiyin_apps.registrations (
  business_id uuid not null, app_id uuid not null, client_id uuid,
  actor uuid not null references auth.users(id), registered_at timestamptz not null default now(),
  primary key(app_id,actor), unique(app_id,client_id),
  foreign key(business_id,app_id) references tiyin_apps.apps(business_id,id),
  foreign key(business_id,client_id) references public.clients(business_id,id)
);
alter table tiyin_apps.registrations enable row level security;
grant select,insert,update on public.clients,public.orders,public.deliveries,public.cashback_transactions to service_role;

-- Mirror the deployed dashboard's column-scoped status update.
grant update(status,payment_status) on public.orders to authenticated;
create policy blocks_test_owner_order_update on public.orders for update to authenticated
using (exists(select from public.businesses b
  where b.id=business_id and b.owner_id=public.blocks_test_uid()))
with check (exists(select from public.businesses b
  where b.id=business_id and b.owner_id=public.blocks_test_uid()));
