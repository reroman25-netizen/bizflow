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
CREATE TABLE public.businesses(id uuid PRIMARY KEY, owner_id uuid, cashback_enabled boolean DEFAULT false,
  cashback_expire_days int, cashback_max_redeem_percent int DEFAULT 100, cashback_percent int DEFAULT 5,
  cashback_welcome_bonus int DEFAULT 0, invoice_cashback_enabled boolean DEFAULT true);
CREATE TABLE public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid REFERENCES public.businesses,
  name text, phone text, orders_count int, total_spent int, last_order_at timestamptz,
  bonus_balance int DEFAULT 0, bonus_expires_at timestamptz, UNIQUE(business_id, phone)
);
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES public.businesses,
  client_id uuid REFERENCES public.clients, user_id uuid, order_code text NOT NULL, client_name text, client_phone text,
  comment text, items jsonb, total_price int, bonus_spent int, bonus_earned int, status text, source text,
  payment_method text, payment_provider text, payment_status text, delivery_method text, delivery_fee int,
  delivery_address text, terms_accepted_at timestamptz, created_at timestamptz DEFAULT now(),
  cashback_awarded_at timestamptz,cashback_refunded_at timestamptz
);
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner read orders" ON public.orders FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = orders.business_id AND b.owner_id = auth.uid())
  OR auth.uid() = user_id
);
CREATE POLICY "Owner update order status" ON public.orders FOR UPDATE USING (
  EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = orders.business_id AND b.owner_id = auth.uid())
);
CREATE TABLE public.business_invoices (
  id uuid PRIMARY KEY, business_id uuid REFERENCES public.businesses, client_id uuid REFERENCES public.clients,
  order_id uuid REFERENCES public.orders, code text, title text, amount int, cashback_enabled boolean,
  payment_status text, client_phone text, payment_provider text, delivery_method text, delivery_fee int,
  delivery_address text, bonus_spent int DEFAULT 0, bonus_earned int DEFAULT 0
);
GRANT SELECT,INSERT,UPDATE ON public.business_invoices TO service_role;
CREATE TABLE public.business_couriers (
  id uuid PRIMARY KEY, business_id uuid REFERENCES public.businesses, is_active boolean,
  courier_verified_at timestamptz
);
CREATE TABLE public.deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid REFERENCES public.businesses,
  order_id uuid UNIQUE REFERENCES public.orders, provider text, provider_price int, courier_id uuid,
  courier_name text, courier_phone text, courier_payout int, assigned_at timestamptz, updated_at timestamptz,
  status text, pickup_address text, pickup_lat float8, pickup_lng float8, dropoff_address text,
  dropoff_lat float8, dropoff_lng float8, distance_km numeric(6,2), eta_minutes int
);
CREATE TABLE public.delivery_events (delivery_id uuid REFERENCES public.deliveries, event_type text, status_to text, payload jsonb);
CREATE TABLE public.cashback_transactions (
  business_id uuid, client_id uuid, order_id uuid REFERENCES public.orders, order_code text CHECK(order_code <> 'FAIL'),
  type text, amount int, balance_after int, note text
);
GRANT SELECT ON public.businesses, public.business_couriers TO service_role;
GRANT SELECT,INSERT,UPDATE ON public.cashback_transactions,public.delivery_events TO service_role;
ALTER TABLE public.deliveries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner read deliveries" ON public.deliveries FOR SELECT USING
  (business_id IN (SELECT id FROM public.businesses WHERE owner_id = auth.uid()));
GRANT ALL ON public.orders, public.deliveries TO anon, authenticated, service_role;
GRANT UPDATE (client_phone) ON public.orders TO PUBLIC;
CREATE PUBLICATION supabase_realtime FOR TABLE public.orders;
GRANT SELECT ON public.orders, public.businesses TO anon, authenticated;
GRANT SELECT, UPDATE, INSERT ON public.clients, public.orders TO service_role;
INSERT INTO public.businesses (id, owner_id) VALUES
  ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011'),
  ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012');
SQL
sql < supabase/secure_order_access.sql
sql < supabase/secure_order_outbox.sql
sql < supabase/secure_bonus_ledger.sql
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

sql -c "UPDATE public.businesses SET cashback_enabled=true; UPDATE public.clients SET bonus_balance=60;
INSERT INTO public.business_couriers VALUES (gen_random_uuid(),'$a',true,now()),(gen_random_uuid(),'$b',true,now());
INSERT INTO public.order_guest_sessions VALUES ('$a',repeat('d',64),now()+interval '1 day');"
r1=00000000-0000-0000-0000-000000000101
r2=00000000-0000-0000-0000-000000000102
r3=00000000-0000-0000-0000-000000000103
checkout_bonus() {
  sql -c "SET ROLE service_role; SELECT id,created FROM public.create_order_with_access(
    '$1',repeat('$2',64),'$3','fingerprint','{\"order_code\":\"$4\",\"client_name\":\"Synthetic\",
    \"client_phone\":\"+77000000000\",\"items\":[],\"total_price\":100,\"checkout_use_bonus\":true,
    \"checkout_telegram_recipients\":[\"1234\",\"1234\"],\"checkout_auto_assign\":true}')"
}
checkout_bonus "$a" a "$r1" 'BONUS-1' > "$tmp/one" &
first=$!
checkout_bonus "$a" d "$r2" 'BONUS-2' > "$tmp/two" &
second=$!
wait "$first"
wait "$second"
[[ "$(sql -c "SELECT sum(total_price),sum(bonus_spent),sum(bonus_earned) FROM public.orders WHERE order_code LIKE 'BONUS-%'")" == '140|60|7' ]]
[[ "$(sql -c "SELECT sum(amount),count(*) FROM public.cashback_transactions WHERE business_id='$a'")" == '-60|1' ]]
[[ "$(sql -c "SELECT bonus_balance FROM public.clients WHERE business_id='$b'")" == 60 ]]
[[ "$(checkout_bonus "$a" a "$r1" 'BONUS-1')" == "$(sed 's/|t$/|f/' "$tmp/one")" ]]
[[ "$(sql -c "SELECT count(*) FROM public.tiyin_outbox WHERE business_id='$a'")" == 4 ]]
# Even another authorized update cannot rewrite the original checkout response.
original_price="$(sql -c "SELECT total_price FROM public.orders WHERE order_code='BONUS-1'")"
sql -c "UPDATE public.orders SET total_price=999 WHERE order_code='BONUS-1'"
[[ "$(sql -c "SELECT checkout_response->>'totalPrice' FROM public.order_checkout_requests WHERE business_id='$a' AND request_id='$r1'")" == "$original_price" ]]


snapshot_outbox() {
  sql -c "SELECT
    (SELECT count(*) FROM public.orders),
    (SELECT count(*) FROM public.order_access_grants),
    (SELECT count(*) FROM public.order_checkout_requests),
    (SELECT count(*) FROM public.cashback_transactions),
    (SELECT sum(bonus_balance) FROM public.clients),
    (SELECT sum(orders_count) FROM public.clients),
    (SELECT count(*) FROM public.tiyin_outbox)"
}
baseline="$(snapshot_outbox)"
if result="$(checkout_bonus "$b" b "$r3" FAIL 2>&1)"; then
  echo "Checkout did not roll back a failed ledger insert" >&2
  exit 1
fi
[[ "$result" == *"cashback_transactions"* ]]
[[ "$(snapshot_outbox)" == "$baseline" ]]
checkout_bonus "$b" b "$r3" BONUS-B >/dev/null
[[ "$(sql -c "SELECT count(*) FROM public.tiyin_outbox WHERE business_id='$b'")" == 2 ]]
! sql -c "SET ROLE authenticated; SELECT * FROM public.tiyin_outbox" >/dev/null 2>&1
! sql -c "SET ROLE anon; SELECT public.claim_tiyin_outbox()" >/dev/null 2>&1

claim() { sql -c 'SET ROLE service_role; SELECT id,claim_token,business_id,kind FROM public.claim_tiyin_outbox()'; }
advance() { sql -c "SET ROLE service_role; SELECT public.advance_tiyin_outbox('$1','$2','$3','$4')"; }
# Two workers claim different ready jobs. Suppress other ready jobs for fault injection below.
sql -c "UPDATE public.tiyin_outbox SET available_at=CASE WHEN kind='business_telegram' AND business_id='$a'
  THEN now() ELSE now()+interval '1 day' END"
claim > "$tmp/one" & first=$!
claim > "$tmp/two" & second=$!
wait "$first"
wait "$second"
IFS='|' read -r job token business kind < "$tmp/one"
IFS='|' read -r other old_token _ _ < "$tmp/two"
[[ -n "$job" && -n "$other" && "$job" != "$other" && "$business" == "$a" && "$kind" == business_telegram ]]
[[ "$(advance "$b" "$job" "$token" send)" == f ]]
[[ "$(advance "$a" "$job" "$token" send)" == t ]]
sql -c "UPDATE public.tiyin_outbox SET lease_until=now()-interval '1 second' WHERE id IN ('$job','$other')"
[[ -z "$(claim)" ]]
[[ "$(sql -c "SELECT state FROM public.tiyin_outbox WHERE id='$job'")" == uncertain ]]
[[ "$(sql -c "SELECT state FROM public.tiyin_outbox WHERE id='$other'")" == pending ]]
[[ "$(advance "$a" "$other" "$old_token" send)" == f ]]
sql -c "UPDATE public.tiyin_outbox SET available_at=now() WHERE id='$other'"
IFS='|' read -r recovered fresh_token _ _ <<< "$(claim)"
[[ "$recovered" == "$other" && "$fresh_token" != "$old_token" ]]
[[ "$(advance "$a" "$other" "$fresh_token" send)" == t ]]
[[ "$(advance "$a" "$other" "$fresh_token" retry)" == t ]]
[[ -z "$(claim)" ]]
# Run the fifth attempt and confirm it terminates rather than looping.
sql -c "UPDATE public.tiyin_outbox SET available_at=now(),attempts=4 WHERE id='$other'"
IFS='|' read -r last last_token _ _ <<< "$(claim)"
[[ "$last" == "$other" && "$(advance "$a" "$last" "$last_token" retry)" == t ]]
[[ "$(sql -c "SELECT state,attempts FROM public.tiyin_outbox WHERE id='$last'")" == 'failed|5' ]]
# Assignment persists courier notification and marks the assignment complete in the same commit.
sql -c "UPDATE public.tiyin_outbox SET available_at=now() WHERE kind='assign_courier' AND business_id='$a'
  AND order_id=(SELECT id FROM public.orders WHERE order_code='BONUS-1')"
IFS='|' read -r assignment lease _ kind <<< "$(claim)"
[[ "$kind" == assign_courier ]]
order="$(sql -c "SELECT id FROM public.orders WHERE order_code='BONUS-1'")"
courier="$(sql -c "SELECT id FROM public.business_couriers WHERE business_id='$a'")"
draft_assignment="{\"business_id\":\"$a\",\"order_id\":\"$order\",\"courier_id\":\"$courier\",\"status\":\"request_sent\"}"
delivery="$(sql -c "SET ROLE service_role; SELECT public.save_outbox_courier_assignment('$a','$assignment','$lease','$draft_assignment','{}')")"
[[ "$(sql -c "SELECT state FROM public.tiyin_outbox WHERE id='$assignment'")" == succeeded ]]
! sql -c "SET ROLE service_role; SELECT public.save_outbox_courier_assignment('$a','$assignment','$lease','$draft_assignment','{}')" >/dev/null 2>&1
[[ "$(sql -c "SELECT count(*) FROM public.delivery_events WHERE delivery_id='$delivery'")" == 1 ]]
IFS='|' read -r notification notification_token _ kind <<< "$(claim)"
[[ "$kind" == courier_telegram && "$(advance "$a" "$notification" "$notification_token" send)" == t ]]
[[ "$(advance "$a" "$notification" "$notification_token" ok)" == t ]]
echo 'Atomic cashback and Outbox PostgreSQL 15.8 checks passed.'

client_a="$(sql -c "SELECT id FROM public.clients WHERE business_id='$a'")"
client_b="$(sql -c "SELECT id FROM public.clients WHERE business_id='$b'")"
invoice=00000000-0000-0000-0000-000000000301
manual=00000000-0000-0000-0000-000000000302
r4=00000000-0000-0000-0000-000000000303
sql -c "UPDATE public.clients SET bonus_balance=60 WHERE id='$client_a';
INSERT INTO public.business_invoices(id,business_id,client_id,code,title,amount,payment_status)
VALUES ('$invoice','$a','$client_a','INV-T','Synthetic invoice',100,'unpaid');"
prepare() {
  sql -c "SET ROLE service_role; SELECT public.prepare_invoice_bonus_order('$a','$invoice','$client_a',true,
    '{\"client_name\":\"Invoice\",\"client_phone\":\"+77000000000\",\"delivery_fee\":0,\"payment_provider\":\"kaspi\"}')"
}
prepare > "$tmp/one" & first=$!
checkout_bonus "$a" d "$r4" FIN-CROSS > "$tmp/two" & second=$!
wait "$first"; wait "$second"
[[ "$(sql -c "SELECT sum(bonus_spent),sum(total_price) FROM public.orders WHERE order_code IN ('INV-T','FIN-CROSS')")" == '60|140' ]]
[[ "$(prepare)" == "$(cat "$tmp/one")" ]]
invoice_order="$(sql -c "SELECT order_id FROM public.business_invoices WHERE id='$invoice'")"
[[ "$(sql -c "SELECT coalesce(-sum(amount),0) FROM public.cashback_transactions WHERE order_id IN ('$invoice_order',(SELECT id FROM public.orders WHERE order_code='FIN-CROSS'))")" == 60 ]]
! sql -c "SET ROLE service_role; UPDATE public.clients SET bonus_balance=999 WHERE id='$client_a'" >/dev/null 2>&1
! sql -c "SET ROLE service_role; UPDATE public.cashback_transactions SET amount=999" >/dev/null 2>&1
! sql -c "SET ROLE service_role; SELECT public.adjust_client_bonus('$a','$client_b','$manual','add',10,'test')" >/dev/null 2>&1
manual_add() { sql -c "SET ROLE service_role; SELECT public.adjust_client_bonus('$a','$client_a','$manual','add',10,'test')"; }
manual_add > "$tmp/one" & first=$!
manual_add > "$tmp/two" & second=$!
wait "$first"; wait "$second"
[[ "$(cat "$tmp/one")" == 10 && "$(cat "$tmp/two")" == 10 ]]
! sql -c "SET ROLE service_role; SELECT public.adjust_client_bonus('$a','$client_a','$manual','add',11,'test')" >/dev/null 2>&1
sql -c "UPDATE public.businesses SET cashback_welcome_bonus=7 WHERE id='$a';
UPDATE public.orders SET payment_status='paid' WHERE id='$invoice_order';
UPDATE public.orders SET status='cancelled' WHERE order_code='FIN-CROSS';"
settle() { sql -c "SET ROLE service_role; SELECT public.settle_order_bonus('$1','$2','$3')"; }
settle "$a" "$invoice_order" award > "$tmp/one" & first=$!
settle "$a" "$invoice_order" award > "$tmp/two" & second=$!
wait "$first"; wait "$second"
[[ "$(sql -c "SELECT count(*) FROM public.cashback_transactions WHERE order_id='$invoice_order' AND type IN ('earn','welcome')")" == 2 ]]
cancelled="$(sql -c "SELECT id FROM public.orders WHERE order_code='FIN-CROSS'")"
[[ "$(settle "$b" "$cancelled" refund)" == *'"refunded": 0'* ]]
settle "$a" "$cancelled" refund >/dev/null
[[ "$(settle "$a" "$cancelled" refund)" == *'"refunded": 0'* ]]
before_merge="$(sql -c "SELECT bonus_balance FROM public.clients WHERE id='$client_a'")"
sql -c "INSERT INTO public.clients(business_id,name,phone,bonus_balance) VALUES ('$a','Duplicate','8 700 000 00 00',3)"
sql -c "SET ROLE service_role; SELECT (public.merge_bonus_clients('$a','+77000000000')).id" >/dev/null
[[ "$(sql -c "SELECT count(*),sum(bonus_balance) FROM public.clients WHERE business_id='$a'")" == "1|$((before_merge+3))" ]]
! sql -c "SET ROLE service_role; SELECT public.prepare_invoice_bonus_order('$b','$invoice','$client_b',true,'{}')" >/dev/null 2>&1
! sql -c "SET ROLE authenticated; SELECT public.adjust_client_bonus('$a','$client_a','$manual','add',10,'test')" >/dev/null 2>&1
sql -c 'GRANT TRUNCATE ON public.cashback_transactions TO service_role'
if rejected="$(sql -c "SET ROLE service_role; TRUNCATE public.cashback_transactions" 2>&1)"; then exit 1; fi
[[ "$rejected" == *"Use transactional bonus functions"* ]]
echo 'Transactional bonus ledger: mixed invoice/checkout concurrency, manual idempotency, awards, refunds, merge and write guards passed.'
