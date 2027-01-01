CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE ROLE tiyin_runtime;
CREATE SCHEMA tiyin_apps;
CREATE SCHEMA tiyin_runtime_api;
CREATE TABLE public.businesses (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL, is_active boolean DEFAULT true,
  name text DEFAULT 'Synthetic', city text DEFAULT 'Алматы', address text, phone text, delivery_enabled boolean DEFAULT true,
  delivery_pricing_mode text DEFAULT 'fixed', delivery_fixed_price int DEFAULT 700, delivery_free_from int DEFAULT 5000, delivery_min_order int DEFAULT 1200,
  delivery_pickup_address text, delivery_pickup_phone text, delivery_pickup_lat float8, delivery_pickup_lng float8,
  delivery_pickup_entrance text, delivery_pickup_comment text, slug text DEFAULT 'stand',
  courier_default_payout integer DEFAULT 800,courier_dispatch_mode text DEFAULT 'manual', plan_tier text DEFAULT 'pro',
  paid_until timestamptz, pro_trial_ends_at timestamptz, trial_ends_at timestamptz, pro_trial_used boolean DEFAULT false,
  delivery_show_included_badge boolean DEFAULT true, kaspi_pay_link text,
  halyk_enabled boolean DEFAULT false, halyk_api_enabled boolean DEFAULT false, freedom_api_enabled boolean DEFAULT false,
  delivery_api_enabled boolean DEFAULT true, cashback_enabled boolean DEFAULT false, logo_url text, services_description text, tagline text,
  working_hours text, telegram text, instagram text, whatsapp text, cashback_percent int, cashback_max_redeem_percent int
);
CREATE TABLE public.business_delivery_secrets (business_id uuid,yandex_api_token text,yandex_test_mode boolean);
CREATE TABLE public.business_payment_secrets (business_id uuid,halyk_client_secret text,halyk_terminal_id text,
  halyk_client_id text,halyk_test_mode boolean,freedom_secret_key text,freedom_merchant_id text,freedom_test_mode boolean);
CREATE TABLE public.orders (id uuid PRIMARY KEY, business_id uuid REFERENCES public.businesses,
  source text, order_code text, client_name text, client_phone text, comment text DEFAULT '',
  items jsonb DEFAULT '[]', total_price integer DEFAULT 0, payment_method text DEFAULT 'При получении',
  status text DEFAULT 'new', created_at timestamptz DEFAULT now(), delivery_method text, delivery_address text, delivery_fee int, payment_status text DEFAULT 'unpaid',
  UNIQUE(business_id,id));
CREATE TABLE public.business_couriers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES public.businesses,
  name text,phone text,transport_type text DEFAULT 'car',work_zone text DEFAULT 'Весь город',work_schedule text DEFAULT '10:00 – 19:00',
  payout_per_delivery integer DEFAULT 800, max_concurrent_orders integer DEFAULT 3,
  courier_invite_expires_at timestamptz,courier_pending_telegram_id text,courier_verified_at timestamptz,
  invite_token uuid,courier_invite_hash text,courier_confirmation_hash text,
  courier_auth_version uuid DEFAULT gen_random_uuid(), telegram_chat_id text,
  is_active boolean DEFAULT true, is_online boolean DEFAULT true,last_lat float8,last_lng float8,last_location_at timestamptz,
  completed_count integer DEFAULT 0,total_earned integer DEFAULT 0,created_at timestamptz DEFAULT now()
);
CREATE TABLE public.deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES public.businesses,
  order_id uuid NOT NULL REFERENCES public.orders,provider text,status text, courier_id uuid REFERENCES public.business_couriers ON DELETE SET NULL,
  courier_name text,courier_phone text,courier_payout integer,provider_price integer,
  pickup_address text,pickup_lat float8,pickup_lng float8,dropoff_address text,dropoff_lat float8,dropoff_lng float8,
  distance_km float8,eta_minutes integer,assigned_at timestamptz,accepted_at timestamptz,picked_up_at timestamptz,
  delivered_at timestamptz,updated_at timestamptz DEFAULT now(),created_at timestamptz DEFAULT now()
);
CREATE UNIQUE INDEX idx_deliveries_one_active_per_order ON public.deliveries(order_id) WHERE status NOT IN ('cancelled','failed');
CREATE TABLE public.delivery_events (delivery_id uuid,event_type text,status_from text,status_to text,payload jsonb);
CREATE TABLE public.business_channels (business_id uuid, owner_telegram_chat_id text, telegram_order_recipients jsonb);
CREATE TABLE public.delivery_jobs (delivery_id uuid, job_type text, status text);
CREATE TABLE tiyin_apps.apps (id uuid PRIMARY KEY,business_id uuid REFERENCES public.businesses,
  name text DEFAULT 'Test app', settings jsonb DEFAULT '{}',legacy boolean DEFAULT false, UNIQUE(business_id,id));
CREATE TABLE tiyin_apps.services (business_id uuid,app_id uuid, service text,enabled boolean,settings jsonb,
  PRIMARY KEY(app_id,service),FOREIGN KEY (business_id,app_id) REFERENCES tiyin_apps.apps(business_id,id));
CREATE TABLE tiyin_apps.order_origins (business_id uuid,order_id uuid PRIMARY KEY,app_id uuid,channel text,
  FOREIGN KEY (business_id,order_id) REFERENCES public.orders(business_id,id),
  FOREIGN KEY (business_id,app_id) REFERENCES tiyin_apps.apps(business_id,id));
CREATE FUNCTION tiyin_apps.lock_owner(b uuid,a uuid) RETURNS void LANGUAGE plpgsql AS $fn$
BEGIN
  PERFORM FROM public.businesses WHERE id=b AND owner_id=a AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
END $fn$;
GRANT USAGE ON SCHEMA tiyin_apps TO service_role;
GRANT USAGE ON SCHEMA tiyin_runtime_api TO tiyin_runtime;
GRANT SELECT, UPDATE ON public.businesses TO service_role;
GRANT SELECT ON public.business_payment_secrets, public.business_delivery_secrets TO service_role;
GRANT SELECT,INSERT,UPDATE ON tiyin_apps.apps,tiyin_apps.services TO service_role;

GRANT SELECT,INSERT,UPDATE,DELETE ON public.orders,public.business_couriers,public.deliveries,public.delivery_events TO service_role;
GRANT SELECT ON public.business_channels TO service_role;

CREATE TABLE public.tiyin_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),business_id uuid,order_id uuid,kind text,state text,
  claim_token uuid,lease_until timestamptz,operation_key text,target text,last_result text,updated_at timestamptz
);
GRANT SELECT,INSERT,UPDATE,DELETE ON public.tiyin_outbox TO service_role;
