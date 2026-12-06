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
CREATE ROLE service_role BYPASSRLS;
CREATE ROLE supabase_admin;
CREATE ROLE authenticator NOINHERIT;
CREATE ROLE unexpected_rpc_reader;
GRANT anon, authenticated, service_role TO authenticator;
GRANT USAGE, CREATE ON SCHEMA public TO supabase_admin;
SET ROLE supabase_admin;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, postgres, service_role;
CREATE FUNCTION public.existing_fixture_rpc() RETURNS integer LANGUAGE sql AS 'SELECT 1';
CREATE TABLE public.business_couriers (
  id uuid PRIMARY KEY, business_id uuid NOT NULL, telegram_chat_id text NOT NULL DEFAULT '',
  invite_token text NOT NULL UNIQUE, is_active boolean NOT NULL DEFAULT true
);
ALTER TABLE public.business_couriers ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_couriers TO anon, authenticated, service_role;
INSERT INTO public.business_couriers (id, business_id, invite_token) VALUES
 ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','synthetic-legacy-a'),
 ('33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222','synthetic-legacy-b');
SQL
as_owner() { { printf '%s\n' 'SET ROLE supabase_admin;'; cat "$1"; } | sql; }
acl_baseline() {
  sql <<'SQL'
SELECT defaclacl::text FROM pg_default_acl WHERE defaclrole = 'supabase_admin'::regrole ORDER BY oid;
SELECT proacl::text FROM pg_proc WHERE oid = 'public.existing_fixture_rpc()'::regprocedure;
SELECT relacl::text FROM pg_class WHERE oid = 'public.business_couriers'::regclass;
SQL
}
baseline="$(acl_baseline)"
[[ "$(sql -c "SELECT count(*) FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE p.oid = 'public.existing_fixture_rpc()'::regprocedure AND a.grantee IN ('anon'::regrole,'authenticated'::regrole,'postgres'::regrole,'service_role'::regrole) AND NOT a.is_grantable")" == 4 ]]

as_owner supabase/courier_auth.sql
[[ "$(acl_baseline)" == "$baseline" ]]
[[ "$(sql -c "SELECT count(*) FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE p.oid IN ('public.claim_courier_invite(text,text,text)'::regprocedure,'public.confirm_courier_invite(uuid,uuid,text)'::regprocedure) AND a.grantee NOT IN ('supabase_admin'::regrole,'service_role'::regrole)")" == 0 ]]
[[ "$(sql -c "SELECT has_function_privilege('postgres','public.claim_courier_invite(text,text,text)','EXECUTE')")" == t ]]

a=11111111-1111-4111-8111-111111111111
b=22222222-2222-4222-8222-222222222222
expired=33333333-3333-4333-8333-333333333333
[[ "$(sql -c 'SHOW server_version_num')" == 150008 ]]
[[ "$(sql -c "SELECT has_function_privilege('anon','public.claim_courier_invite(text,text,text)','EXECUTE'), has_function_privilege('authenticated','public.confirm_courier_invite(uuid,uuid,text)','EXECUTE')")" == 'f|f' ]]
sql -c "UPDATE public.business_couriers SET courier_invite_hash=repeat('a',64), courier_invite_expires_at=now()+interval '1 hour' WHERE id='$a';
UPDATE public.business_couriers SET courier_invite_hash=repeat('d',64), courier_invite_expires_at=now()-interval '1 second' WHERE id='$expired';"
[[ "$(sql -c "SET ROLE service_role; SELECT count(*) FROM public.claim_courier_invite(repeat('d',64),'100',repeat('b',64))")" == 0 ]]

for role in anon authenticated; do
  [[ "$(sql -c "SET SESSION AUTHORIZATION $role;
    SELECT count(*) FROM public.business_couriers;
    WITH changed AS (UPDATE public.business_couriers SET courier_verified_at=now() RETURNING id)
      SELECT count(*) FROM changed;
    WITH removed AS (DELETE FROM public.business_couriers RETURNING id)
      SELECT count(*) FROM removed;")" == $'0\n0\n0' ]]
  if sql -c "SET SESSION AUTHORIZATION $role;
    INSERT INTO public.business_couriers (id,business_id,invite_token) VALUES ('$a','$b','blocked')" >"$tmp/denied" 2>&1; then
    echo "Client role unexpectedly inserted a courier" >&2; exit 1
  fi
  grep -q 'row-level security' "$tmp/denied"
  for call in "public.claim_courier_invite(repeat('a',64),'100',repeat('b',64))" \
              "public.confirm_courier_invite('$b','$a',repeat('b',64))"; do
    if sql -c "SET SESSION AUTHORIZATION $role; SELECT * FROM $call" >"$tmp/denied" 2>&1; then
      echo "Client role unexpectedly executed an RPC" >&2; exit 1
    fi
    grep -q 'permission denied for function' "$tmp/denied"
  done
done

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
as_owner supabase/courier_auth_rollback.sql
[[ "$(sql -c "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='business_couriers' AND column_name LIKE 'courier_%'")" == 0 ]]
[[ "$(sql -c 'SELECT count(*) FROM public.business_couriers')" == 2 ]]
[[ "$(acl_baseline)" == "$baseline" ]]

expect_failed_migration() {
  local reason="$1"
  if as_owner supabase/courier_auth.sql >"$tmp/migration-error" 2>&1; then
    echo "Unsafe fixture unexpectedly permitted the migration" >&2; exit 1
  fi
  if ! grep -q "$reason" "$tmp/migration-error"; then cat "$tmp/migration-error" >&2; exit 1; fi
  [[ "$(sql -c "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='business_couriers' AND column_name LIKE 'courier_%'")" == 0 ]]
  [[ "$(sql -c "SELECT to_regprocedure('public.claim_courier_invite(text,text,text)') IS NULL, to_regprocedure('public.confirm_courier_invite(uuid,uuid,text)') IS NULL")" == 't|t' ]]
}
sql -c 'SET ROLE supabase_admin; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO unexpected_rpc_reader'
expect_failed_migration 'Unexpected direct grants'
sql -c 'SET ROLE supabase_admin; ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM unexpected_rpc_reader'

sql -c 'CREATE ROLE courier_noinherit_bridge NOINHERIT; GRANT service_role TO courier_noinherit_bridge; GRANT courier_noinherit_bridge TO authenticated'
expect_failed_migration 'client role can execute'
sql -c 'REVOKE courier_noinherit_bridge FROM authenticated'

sql -c 'CREATE ROLE courier_bypass_fixture BYPASSRLS; GRANT courier_bypass_fixture TO anon'
expect_failed_migration 'must deny direct client row access'
sql -c 'REVOKE courier_bypass_fixture FROM anon'
sql -c 'CREATE POLICY unsafe_fixture ON public.business_couriers FOR SELECT TO anon USING (true)'
expect_failed_migration 'must deny direct client row access'
sql -c 'DROP POLICY unsafe_fixture ON public.business_couriers'
sql -c 'ALTER TABLE public.business_couriers DISABLE ROW LEVEL SECURITY'
expect_failed_migration 'must deny direct client row access'
sql -c 'ALTER TABLE public.business_couriers ENABLE ROW LEVEL SECURITY'
[[ "$(acl_baseline)" == "$baseline" ]]

printf '%s\n' 'PostgreSQL 15.8: Supabase defaults, scoped RPC grants, inherited access, direct table RLS, expiry, concurrent claim/approval, replay and rollback passed.'
