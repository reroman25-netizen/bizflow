#!/usr/bin/env bash
# Creates disposable Docker resources only. Requires Docker, curl, Node, and OpenSSL.
set -Eeuo pipefail
trap 'printf "Integration assertion failed at line %s\n" "$LINENO" >&2' ERR
cd "$(dirname "$0")/.."
test_id="tiyin-auditor-test-$$"
network="$test_id"
pg="$test_id-db"
app="$test_id-http"
data="$(mktemp -d)"
trap 'docker rm -f "$app" "$pg" >/dev/null 2>&1 || true; docker network rm "$network" >/dev/null 2>&1 || true; rm -rf "$data"' EXIT

docker network create "$network" >/dev/null
admin_password="$(openssl rand -hex 32)"
role_password="$(openssl rand -hex 32)"
token="$(openssl rand -hex 32)"
token_hash="$(printf %s "$token" | sha256sum | cut -d' ' -f1)"
docker run -d --name "$pg" --network "$network" -e POSTGRES_PASSWORD="$admin_password" \
    postgres:15.8-alpine -c wal_level=logical >/dev/null
admin() { docker exec -i "$pg" psql -Xq -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
role() { docker exec -i -e PGPASSWORD="$role_password" -e PGOPTIONS="${test_pgoptions:-}" "$pg" psql -Xq -h 127.0.0.1 \
    -U tiyin_auditor -d postgres -v ON_ERROR_STOP=1 "$@"; }
for ((attempt = 0; attempt < 40; attempt++)); do
    if docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
    sleep 1
done
admin -c 'SELECT 1' >/dev/null
admin < sql/create-role.sql
printf "ALTER ROLE tiyin_auditor PASSWORD '%s';\n" "$role_password" | admin
admin < tests/fixture.sql
[[ "$(role -At < sql/permission-check.sql)" == "" ]]

# Disable the session default to prove the effective ACLs independently of read-only mode.
for sql in 'SELECT * FROM public.customers' 'SELECT secret FROM public.customers' \
    'SELECT * FROM vault.secrets' 'UPDATE public.customers SET secret = NULL' \
    'INSERT INTO public.customers(id) VALUES (9)' 'DELETE FROM public.customers' \
    'TRUNCATE public.customers' 'CREATE TABLE public.auditor_must_fail(id int)' \
    'CREATE SCHEMA auditor_must_fail' 'SET ROLE postgres'; do
    if test_pgoptions="-c default_transaction_read_only=off" role -c "$sql" >"$data/denied" 2>&1; then
        printf 'Unexpected permission for fixture operation %s\n' "$sql" >&2
        exit 1
    fi
    grep -q 'permission denied' "$data/denied" || { cat "$data/denied"; exit 1; }
done

image="${AUDITOR_TEST_IMAGE:-tiyin-auditor:local}"
docker run -d --name "$app" --network "$network" -p 127.0.0.1::8090 \
    --read-only --cap-drop ALL --security-opt no-new-privileges --cpus 0.25 --memory 64m --pids-limit 64 \
    -e AUDITOR_TOKEN_SHA256="$token_hash" \
    -e AUDITOR_DATABASE_URL="postgres://tiyin_auditor:$role_password@$pg:5432/postgres?sslmode=disable" \
    "$image" >/dev/null
url="http://$(docker port "$app" 8090/tcp)"
for ((attempt = 0; attempt < 12; attempt++)); do
    if curl --noproxy 127.0.0.1 -fsS "$url/healthz" >/dev/null 2>&1; then break; fi
    sleep 1
done
request() { curl --noproxy 127.0.0.1 --max-time 8 -sS "$@"; }
[[ "$(request -o /dev/null -w '%{http_code}' "$url/v1/schema")" == 401 ]]
[[ "$(request -o /dev/null -w '%{http_code}' "$url/v1/schema?sql=SELECT")" == 400 ]]
printf 'header = "Authorization: Bearer %s"\n' "$token" > "$data/curl"
schema() { request --config "$data/curl" -o "$1" -w '%{http_code}' "$url/v1/schema"; }
[[ "$(schema "$data/snapshot.json")" == 200 ]] || { cat "$data/snapshot.json"; exit 1; }
node --input-type=module - "$data/snapshot.json" <<'JS'
import assert from 'node:assert/strict';
import fs from 'node:fs';
const raw = fs.readFileSync(process.argv[2], 'utf8');
const snapshot = JSON.parse(raw);
assert.equal(snapshot.database_version, 150008);
assert.doesNotMatch(raw, /sentinel-|vault/);
const customers = snapshot.relations.find(table => table.name === 'customers');
const orders = snapshot.relations.find(table => table.name === 'orders');
assert.equal(customers.rls_enabled, true);
assert.equal(customers.rls_forced, true);
assert.equal(customers.columns.find(column => column.name === 'secret').has_default, true);
assert.deepEqual(customers.policies[0].roles, ['PUBLIC']);
assert.equal(customers.policies[0].has_using, true);
assert.deepEqual(customers.policies[0].referenced_columns, ['secret']);
assert.deepEqual(orders.publications, ['supabase_realtime']);
assert.equal(customers.triggers.find(trigger => !trigger.internal).function, 'trigger_fixture');
assert.equal(orders.constraints.find(constraint => constraint.type === 'f').references_table, 'customers');
assert.deepEqual(orders.indexes.find(index => index.name === 'orders_external').included_columns, ['customer_id']);
assert.deepEqual(orders.indexes.find(index => index.name === 'orders_expression').key_columns, [null]);
JS

expect_violation() {
    role -At < sql/permission-check.sql | grep -qx "$1"
    sleep 3
    [[ "$(schema "$data/denied.json")" == 503 ]]
    grep -qx '{"error":"database_permission_check_failed"}' "$data/denied.json"
}
admin -c 'GRANT SELECT (secret) ON public.customers TO PUBLIC'
expect_violation relation_privilege
admin -c 'REVOKE SELECT (secret) ON public.customers FROM PUBLIC'
admin -c 'CREATE FUNCTION public.read_fixture() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$'
expect_violation executable_user_routine
admin -c 'DROP FUNCTION public.read_fixture()'
admin -c 'GRANT pg_read_all_data TO tiyin_auditor'
expect_violation role_membership
admin -c 'REVOKE pg_read_all_data FROM tiyin_auditor'
sleep 3
[[ "$(schema "$data/snapshot.json")" == 200 ]]
docker inspect --format 'Configured runtime limits: {{.HostConfig.Memory}} bytes; {{.HostConfig.NanoCpus}} nanocpus' "$app"
process_id="$(docker inspect --format '{{.State.Pid}}' "$app")"
if [[ -r "/proc/$process_id/status" && "$(cat "/proc/$process_id/comm")" == tiyin-auditor ]]; then
    awk '/^VmRSS:/ {print "Auditor process RSS:", $2, $3}' "/proc/$process_id/status"
fi
printf '%s\n' 'PostgreSQL 15.8 permission checks and Docker HTTP integration passed.'
