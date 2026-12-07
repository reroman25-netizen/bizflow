#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
container="tiyin-secure-orders-test-$$"
docker run -d --rm --network none --name "$container" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:15.8-alpine -c wal_level=logical >/dev/null
trap 'docker rm -f "$container" >/dev/null 2>&1 || true' EXIT
for ((try=0; try<30; try++)); do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
sql() { docker exec -i "$container" psql -h 127.0.0.1 -U postgres -XqAt -v ON_ERROR_STOP=1 "$@"; }
sql <<'SQL'
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS
  $$SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
GRANT USAGE ON SCHEMA auth TO authenticated, anon;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE TABLE public.businesses(id uuid PRIMARY KEY, owner_id uuid);
CREATE TABLE public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid REFERENCES public.businesses,
  name text, phone text, orders_count int, total_spent int, last_order_at timestamptz, UNIQUE(business_id, phone)
);
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES public.businesses,
  client_id uuid REFERENCES public.clients, user_id uuid, order_code text NOT NULL, client_name text, client_phone text,
  comment text, items jsonb, total_price int, bonus_spent int, bonus_earned int, status text, source text,
  payment_method text, payment_provider text, payment_status text, delivery_method text, delivery_fee int,
  delivery_address text, terms_accepted_at timestamptz
);
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner read orders" ON public.orders FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = orders.business_id AND b.owner_id = auth.uid())
  OR auth.uid() = user_id
);
CREATE POLICY "Owner update order status" ON public.orders FOR UPDATE USING (
  EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = orders.business_id AND b.owner_id = auth.uid())
);
CREATE TABLE public.deliveries (id uuid PRIMARY KEY, business_id uuid REFERENCES public.businesses);
ALTER TABLE public.deliveries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner read deliveries" ON public.deliveries FOR SELECT USING
  (business_id IN (SELECT id FROM public.businesses WHERE owner_id = auth.uid()));
GRANT ALL ON public.orders, public.deliveries TO anon, authenticated, service_role;
GRANT UPDATE (client_phone) ON public.orders TO PUBLIC;
CREATE PUBLICATION supabase_realtime FOR TABLE public.orders;
GRANT SELECT ON public.orders, public.businesses TO anon, authenticated;
GRANT SELECT, UPDATE, INSERT ON public.clients, public.orders TO service_role;
INSERT INTO public.businesses VALUES
  ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011'),
  ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012');
SQL
sql < supabase/secure_order_access.sql
# A residual inherited column grant must roll back the entire restriction step.
sql -c 'CREATE ROLE inherited_checkout; GRANT inherited_checkout TO authenticated; GRANT UPDATE(client_phone) ON public.orders TO inherited_checkout'
if refusal="$(sql < supabase/secure_order_access_orders_rls.sql 2>&1)"; then
  echo "Migration accepted an inherited ACL" >&2
  exit 1
fi
[[ "$refusal" == *"Residual privileges"* ]]
[[ "$(sql -c "SELECT count(*) FROM pg_policy WHERE polrelid='public.orders'::regclass AND polname='Owner read orders'")" == 1 ]]
[[ "$(sql -c "SELECT count(*) FROM pg_publication_tables WHERE tablename='orders'")" == 1 ]]
sql -c 'REVOKE UPDATE(client_phone) ON public.orders FROM inherited_checkout'
sql < supabase/secure_order_access_orders_rls.sql
sql <<'SQL'
INSERT INTO public.order_guest_sessions VALUES
 ('00000000-0000-0000-0000-000000000001',repeat('a',64),now()+interval '1 day'),
 ('00000000-0000-0000-0000-000000000002',repeat('b',64),now()+interval '1 day');
SQL
a=00000000-0000-0000-0000-000000000001
b=00000000-0000-0000-0000-000000000002
request=00000000-0000-0000-0000-000000000099
draft='{"order_code":"ORD-1234","client_name":"Synthetic","client_phone":"+77000000000","items":[],"total_price":100}'
checkout() { sql -c "SET ROLE service_role; SELECT created FROM public.create_order_with_access('$1',repeat('$2',64),'$request','fingerprint','$draft')"; }
tmp="$(mktemp -d)"
trap 'docker rm -f "$container" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
checkout "$a" a > "$tmp/one" &
first=$!
checkout "$a" a > "$tmp/two" &
second=$!
wait "$first"
wait "$second"
[[ "$(sort "$tmp/one" "$tmp/two")" == $'f\nt' ]]
[[ "$(checkout "$b" b)" == t ]]
! checkout "$b" a >/dev/null 2>&1
[[ "$(sql -c 'SELECT count(*), count(DISTINCT order_code) FROM public.orders')" == '2|1' ]]
[[ "$(sql -c 'SELECT count(*), sum(orders_count) FROM public.clients')" == '2|2' ]]
for role in anon authenticated; do
  if [[ "$role" == anon ]]; then
    ! sql -c "SET ROLE anon; SELECT count(*) FROM public.orders" >/dev/null 2>&1
  else
    [[ "$(sql -c "SET ROLE authenticated; SELECT count(*) FROM public.orders")" == 0 ]]
  fi
  ! sql -c "SET ROLE $role; SELECT * FROM public.order_access_grants" >/dev/null 2>&1
done
sql -c "UPDATE public.orders SET user_id='00000000-0000-0000-0000-000000000077'"
[[ "$(sql -c "SET ROLE authenticated; SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000077'; SELECT count(*) FROM public.orders")" == 0 ]]
[[ "$(sql -c "SET ROLE authenticated; SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011'; SELECT count(*) FROM public.orders")" == 1 ]]
[[ "$(sql -c "SET ROLE authenticated; SET request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011'; UPDATE public.orders SET payment_status='paid' RETURNING business_id")" == "$a" ]]
! sql -c "SET ROLE authenticated; UPDATE public.orders SET client_phone='blocked'" >/dev/null 2>&1
! sql -c "SET ROLE authenticated; DELETE FROM public.deliveries" >/dev/null 2>&1
[[ "$(sql -c "SELECT has_table_privilege('service_role','public.deliveries','DELETE')")" == t ]]
[[ "$(sql -c "SELECT count(*) FROM pg_publication_tables WHERE tablename = 'orders'")" == 0 ]]
sql -c "INSERT INTO public.order_access_grants(business_id, order_id, recovery_hash, recovery_expires_at)
  SELECT business_id,id,repeat('c',64),now()+interval '15 minutes' FROM public.orders WHERE business_id='$a'"
redeem() { sql -c "SET ROLE service_role; SELECT public.redeem_order_access('$1',repeat('c',64),repeat('$2',64),NULL) IS NOT NULL"; }
[[ "$(redeem "$b" b)" == f ]]
redeem "$a" a > "$tmp/one" &
first=$!
redeem "$a" a > "$tmp/two" &
second=$!
wait "$first"
wait "$second"
[[ "$(sort "$tmp/one" "$tmp/two")" == $'f\nt' ]]
sql -c "UPDATE public.order_access_grants SET revoked_at=now() WHERE business_id='$a'"
[[ "$(sql -c "SELECT count(*) FROM public.order_access_grants WHERE business_id='$a' AND revoked_at IS NULL")" == 0 ]]
[[ "$(redeem "$a" a)" == f ]]
! checkout "$a" a >/dev/null 2>&1
sql -c "INSERT INTO public.order_access_grants(business_id,order_id,recovery_hash,recovery_expires_at)
  SELECT business_id,id,repeat('d',64),now()-interval '1 minute' FROM public.orders WHERE business_id='$b'"
[[ "$(sql -c "SET ROLE service_role; SELECT public.redeem_order_access('$b',repeat('d',64),repeat('e',64),NULL,true) IS NULL")" == t ]]
[[ "$(sql -c "SELECT count(*) FROM public.order_guest_sessions WHERE token_hash=repeat('e',64)")" == 0 ]]
! sql -c "SET ROLE anon; SELECT public.redeem_order_access('$b',repeat('d',64),repeat('b',64),NULL)" >/dev/null 2>&1
echo 'Secure Order Access PostgreSQL 15.8 checks passed.'
