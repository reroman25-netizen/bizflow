#!/usr/bin/env bash
# PostgreSQL 15.8 integration test using disposable synthetic fixtures only.
set -euo pipefail
cd "$(dirname "$0")/.."
container="tiyin-courier-auth-test-$$"
tmp="$(mktemp -d)"
trap 'docker rm -fv "$container" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
docker run -d --name "$container" --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:15.8-alpine >/dev/null
for ((attempt=0; attempt<30; attempt++)); do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
sql() { docker exec -i "$container" psql -h 127.0.0.1 -U postgres -XqAt -v ON_ERROR_STOP=1 "$@"; }
sql <<'SQL'
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE TABLE public.business_couriers (
  id uuid PRIMARY KEY, business_id uuid NOT NULL, telegram_chat_id text NOT NULL DEFAULT '',
  invite_token text NOT NULL UNIQUE, is_active boolean NOT NULL DEFAULT true
);
GRANT SELECT, UPDATE ON public.business_couriers TO service_role;
INSERT INTO public.business_couriers (id, business_id, invite_token) VALUES
 ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','synthetic-legacy-a'),
 ('33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222','synthetic-legacy-b');
SQL
sql < supabase/courier_auth.sql
a=11111111-1111-4111-8111-111111111111
b=22222222-2222-4222-8222-222222222222
expired=33333333-3333-4333-8333-333333333333
[[ "$(sql -c 'SHOW server_version_num')" == 150008 ]]
[[ "$(sql -c "SELECT has_function_privilege('anon','public.claim_courier_invite(text,text,text)','EXECUTE'), has_function_privilege('authenticated','public.confirm_courier_invite(uuid,uuid,text)','EXECUTE')")" == 'f|f' ]]
sql -c "UPDATE public.business_couriers SET courier_invite_hash=repeat('a',64), courier_invite_expires_at=now()+interval '1 hour' WHERE id='$a';
UPDATE public.business_couriers SET courier_invite_hash=repeat('d',64), courier_invite_expires_at=now()-interval '1 second' WHERE id='$expired';"
[[ "$(sql -c "SET ROLE service_role; SELECT count(*) FROM public.claim_courier_invite(repeat('d',64),'100',repeat('b',64))")" == 0 ]]

claim() {
  sql -c "BEGIN; SET ROLE service_role;
  SELECT count(*) FROM public.claim_courier_invite(repeat('a',64),'$1',repeat('$2',64));
  SELECT pg_sleep(0.2); COMMIT;" | grep -E '^[01]$'
}
claim 100 b >"$tmp/claim1" & first=$!
claim 200 c >"$tmp/claim2" & second=$!
wait "$first"; wait "$second"
[[ "$(sort "$tmp/claim1" "$tmp/claim2" | tr -d '\n')" == 01 ]]
[[ "$(sql -c "SELECT telegram_chat_id='',courier_verified_at IS NULL FROM public.business_couriers WHERE id='$a'")" == 't|t' ]]
winner="$(sql -c "SELECT courier_pending_telegram_id FROM public.business_couriers WHERE id='$a'")"
if [[ "$winner" == 100 ]]; then key=b; else [[ "$winner" == 200 ]]; key=c; fi
for params in "'$expired','$a',repeat('$key',64)" "'$b','$a',repeat('e',64)"; do
  [[ "$(sql -c "SET ROLE service_role; SELECT count(*) FROM public.confirm_courier_invite($params)")" == 0 ]]
done

confirm() {
  sql -c "BEGIN; SET ROLE service_role;
  SELECT count(*) FROM public.confirm_courier_invite('$b','$a',repeat('$key',64));
  SELECT pg_sleep(0.2); COMMIT;" | grep -E '^[01]$'
}
confirm >"$tmp/confirm1" & first=$!
confirm >"$tmp/confirm2" & second=$!
wait "$first"; wait "$second"
[[ "$(sort "$tmp/confirm1" "$tmp/confirm2" | tr -d '\n')" == 01 ]]
[[ "$(sql -c "SELECT telegram_chat_id,courier_verified_at IS NOT NULL,courier_invite_hash IS NULL,courier_pending_telegram_id IS NULL FROM public.business_couriers WHERE id='$a'")" == "$winner|t|t|t" ]]
[[ "$(claim 100 b)" == 0 ]]
sql < supabase/courier_auth_rollback.sql
[[ "$(sql -c "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='business_couriers' AND column_name LIKE 'courier_%'")" == 0 ]]
[[ "$(sql -c 'SELECT count(*) FROM public.business_couriers')" == 2 ]]
printf '%s\n' 'PostgreSQL 15.8: migration, RPC grants, expiry, competing claims, competing approvals, replay and rollback passed.'
