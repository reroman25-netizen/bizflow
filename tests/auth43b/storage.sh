#!/bin/sh
# Independent local Storage + PostgreSQL; no external network, no production keys.
set -eu
umask 077
d=$(mktemp -d /tmp/storage-XXXXXXXX)
export A42_SOCKET="$d" A42_KEY=$(node -p 'require("crypto").randomBytes(40).toString("hex")')
export DB_PASSWORD=$(node -p 'require("crypto").randomBytes(24).toString("hex")')
echo "$DB_PASSWORD" >"$d/pwd"
"$PG_BIN/initdb" -D "$d/db" -U postgres --auth-local=trust --auth-host=scram-sha-256 --pwfile="$d/pwd" --no-locale -E UTF8 >/dev/null
mkdir "$d/socket"
"$PG_BIN/pg_ctl" -D "$d/db" -l "$d/log" -o "-k $d/socket -p 18542 -h 127.0.0.1 -c wal_level=logical" start
cleanup(){
 for pid in ${st:-} ${rt:-}; do kill "$pid" 2>/dev/null || true; done
 "$PG_BIN/pg_ctl" -D "$d/db" -m fast stop
 node -e "require('fs').rmSync(process.argv[1],{recursive:true})" "$d"
}
trap cleanup EXIT
node - <<'JS'
const c=new(require('pg').Client)({host:process.env.A42_SOCKET+'/socket',user:'postgres',database:'postgres',port:18542,ssl:false})
c.connect().then(()=>c.query(`create role anon; create role authenticated;create role service_role bypassrls;create role authenticator;create role supabase_storage_admin login superuser;
create schema _realtime;create schema realtime;create publication supabase_realtime;create schema auth;
create table auth.users(id uuid primary key);
create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims',true)::jsonb$$;
create function auth.role() returns text language sql stable as $$select auth.jwt()->>'role'$$;
create function auth.email() returns text language sql stable as $$select auth.jwt()->>'email'$$;
alter role supabase_storage_admin password '${process.env.DB_PASSWORD}';create schema storage authorization supabase_storage_admin; create schema extensions;create extension "uuid-ossp" schema extensions;
create function auth.uid() returns uuid language sql stable as $$select (current_setting('request.jwt.claims',true)::json->>'sub')::uuid$$;
grant usage on schema auth,extensions,storage to authenticated,anon,service_role;
alter role supabase_storage_admin set search_path=storage,public,extensions;`)).then(()=>c.end())
JS
export ANON_KEY=$(node -p 'require("./tests/auth43b/rest.cjs").jwt("anon")')
export SERVICE_KEY=$(node -p 'require("./tests/auth43b/rest.cjs").jwt("service_role")')
export PGRST_JWT_SECRET="$A42_KEY" AUTH_JWT_SECRET="$A42_KEY"
export SERVER_HOST=127.0.0.1 SERVER_PORT=18500 POSTGREST_URL=http://127.0.0.1:18998 DATABASE_URL="postgres://supabase_storage_admin:$DB_PASSWORD@127.0.0.1:18542/postgres?sslmode=disable" STORAGE_BACKEND=file FILE_STORAGE_BACKEND_PATH="$d/files" TENANT_ID=fixture REGION=local GLOBAL_S3_BUCKET=fixture FILE_SIZE_LIMIT=1048576 DATABASE_SEARCH_PATH=storage
(cd "$STORAGE_ROOT";exec node dist/start/server.js) >"$d/storage" 2>&1 &
st=$!
export DB_PORT=18542 DB_HOST=127.0.0.1 DB_USER=postgres DB_NAME=postgres DB_AFTER_CONNECT_QUERY='SET search_path TO _realtime' DB_ENC_KEY=0123456789abcdef API_JWT_SECRET="$A42_KEY" SECRET_KEY_BASE="$A42_KEY" PORT=18400 APP_NAME=realtime SEED_SELF_HOST=true RUN_JANITOR=false ERL_AFLAGS="+S 2:2" RELEASE_DISTRIBUTION=none HOME="$d" ERL_CRASH_DUMP="$d/crash"
(cd "$RT_ROOT";bin/migrate && bin/realtime eval 'Realtime.Release.seeds(Realtime.Repo)' && exec bin/server) >"$d/realtime" 2>&1 &
rt=$!
sleep 6
fail=0
node tests/auth43b/storage.cjs || fail=1
node tests/auth43b/realtime.cjs || fail=1
exit "$fail"
