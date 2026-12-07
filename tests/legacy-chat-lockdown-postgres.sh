#!/usr/bin/env bash
# Disposable PostgreSQL with synthetic rows only.
set -euo pipefail
cd "$(dirname "$0")/.."
container="tiyin-legacy-chat-test-$$"
docker run --rm -d --name "$container" --network none \
  -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17 >/dev/null
trap 'docker rm -f "$container" >/dev/null 2>&1 || true' EXIT

for ((attempt=0; attempt<30; attempt++)); do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
sql() { docker exec -i "$container" psql -h 127.0.0.1 -U postgres -XqAt -v ON_ERROR_STOP=1 "$@"; }
migrate() { { printf '%s\n' 'SET ROLE fixture_owner;'; cat supabase/legacy_chat_lockdown.sql; } | sql; }

sql <<'SQL'
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE ROLE fixture_owner;
CREATE ROLE inherited_chat_reader;
GRANT USAGE, CREATE ON SCHEMA public TO fixture_owner;
GRANT inherited_chat_reader TO authenticated;
SET ROLE fixture_owner;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO anon;
CREATE TABLE public.businesses (id integer PRIMARY KEY);
CREATE TABLE public.tiyin_chat_threads (
  id integer PRIMARY KEY, business_id integer NOT NULL REFERENCES public.businesses(id)
);
CREATE TABLE public.tiyin_chat_messages (
  id integer PRIMARY KEY, business_id integer NOT NULL REFERENCES public.businesses(id),
  thread_id integer NOT NULL REFERENCES public.tiyin_chat_threads(id)
);
INSERT INTO public.businesses VALUES (1), (2);
INSERT INTO public.tiyin_chat_threads VALUES (1, 1), (2, 2);
INSERT INTO public.tiyin_chat_messages VALUES (1, 1, 1), (2, 2, 2);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tiyin_chat_threads, public.tiyin_chat_messages
  TO anon, authenticated, service_role;
GRANT SELECT (business_id), UPDATE (business_id) ON public.tiyin_chat_threads TO PUBLIC;
GRANT INSERT (business_id) ON public.tiyin_chat_messages TO authenticated;
GRANT SELECT (business_id) ON public.tiyin_chat_messages TO inherited_chat_reader;
SQL

snapshot() {
  sql <<'SQL'
SELECT nspacl::text FROM pg_namespace WHERE nspname = 'public';
SELECT defaclacl::text FROM pg_default_acl ORDER BY oid;
SELECT roleid, member, grantor, admin_option, inherit_option, set_option
FROM pg_auth_members ORDER BY roleid, member, grantor;
SELECT rolname, rolbypassrls FROM pg_roles ORDER BY rolname;
SELECT relacl::text FROM pg_class WHERE oid = 'public.businesses'::regclass;
SELECT * FROM public.tiyin_chat_threads ORDER BY id;
SELECT * FROM public.tiyin_chat_messages ORDER BY id;
SQL
}

# Inherited access from a separate role aborts the entire transaction.
if result="$(migrate 2>&1)"; then
  echo "Migration accepted residual inherited privileges" >&2
  exit 1
fi
[[ "$result" == *"Residual privileges"* ]]
[[ "$(sql -c "SELECT bool_and(NOT relrowsecurity) FROM pg_class WHERE oid IN ('public.tiyin_chat_threads'::regclass, 'public.tiyin_chat_messages'::regclass)")" == t ]]
[[ "$(sql -c "SELECT has_table_privilege('anon', 'public.tiyin_chat_threads', 'DELETE')")" == t ]]
sql -c 'SET ROLE fixture_owner; REVOKE SELECT (business_id) ON public.tiyin_chat_messages FROM inherited_chat_reader'
baseline="$(snapshot)"

migrate
migrate
[[ "$(snapshot)" == "$baseline" ]]
[[ "$(sql -c "SELECT count(*) FROM pg_class WHERE relrowsecurity AND oid IN ('public.tiyin_chat_threads'::regclass, 'public.tiyin_chat_messages'::regclass)")" == 2 ]]

for role in anon authenticated; do
  for table in tiyin_chat_threads tiyin_chat_messages; do
    if [[ "$table" == tiyin_chat_threads ]]; then
      values='(3, 1)'
    else
      values='(3, 1, 1)'
    fi
    for statement in "SELECT * FROM public.$table" \
      "INSERT INTO public.$table VALUES $values" \
      "UPDATE public.$table SET business_id = 1" \
      "DELETE FROM public.$table"; do
      if result="$(sql -c "SET SESSION AUTHORIZATION $role; $statement" 2>&1)"; then
        echo "Unexpected access for $role on $table" >&2
        exit 1
      fi
      [[ "$result" == *"permission denied"* ]]
    done
  done
done

[[ "$(sql <<'SQL'
BEGIN;
SET SESSION AUTHORIZATION service_role;
SELECT count(*) FROM public.tiyin_chat_threads;
SELECT count(*) FROM public.tiyin_chat_messages;
INSERT INTO public.tiyin_chat_threads VALUES (3, 2);
INSERT INTO public.tiyin_chat_messages VALUES (3, 2, 3);
UPDATE public.tiyin_chat_threads SET business_id = 2 WHERE id = 3 RETURNING id;
UPDATE public.tiyin_chat_messages SET business_id = 2 WHERE id = 3 RETURNING id;
ROLLBACK;
SQL
)" == $'2\n2\n3\n3' ]]
[[ "$(snapshot)" == "$baseline" ]]
echo 'Legacy chat lockdown passed (two businesses, 16 denied operations, service access and atomic rollback).'
