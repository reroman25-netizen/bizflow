#!/usr/bin/env bash
# Local integration environment, for a clean working directory.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
: "${BLOCKS_STAGE3_STATE:?Choose a new local directory for the isolated database}"
state=$(realpath -m "$BLOCKS_STAGE3_STATE")
mkdir -p "$state"
if test -f "$state/initialized"; then
  echo "Use a fresh isolated state directory for a new run." >&2
  exit 1
fi
touch "$state/initialized"
runtime="$state"
pg_native="${BLOCKS_STAGE3_PG_ROOT:?Choose the installation containing bin/initdb and bin/pg_ctl}"
gotrue="${GOTRUE_BIN:-gotrue}"
postgrest="${POSTGREST_BIN:-postgrest}"
mailpit="${MAILPIT_BIN:-mailpit}"
export BLOCKS_STAGE3_FIXTURE="$state/fixtures.json"
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3233
export TIYIN_BLOCKS_STUDIO_STAGE_3=1 NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_TIYIN_EMAIL_OTP=1
unset SUPABASE_INTERNAL_URL
if test "${TIYIN_BLOCKS_STUDIO_STAGE_6:-}" = 1; then
  : "${BLOCKS_STAGE6_STORAGE_ROOT:?Choose the official Supabase Storage API app directory}"
  export TIYIN_BLOCKS_STUDIO_STAGE_5=1 TIYIN_BLOCKS_STUDIO_RELEASE=1
fi
if test "${TIYIN_BLOCKS_STUDIO_STAGE_5:-}" = 1; then
  export TIYIN_BLOCKS_STUDIO_STAGE_4=1
  export TIYIN_APPS_DATABASE_URL=postgresql://tiyin_runtime@localhost:55463/blocks_stage3
  export TIYIN_APPS_LOCAL_SOCKET
  TIYIN_APPS_LOCAL_SOCKET=$(mktemp -d /tmp/a42-blocksXXXXXXXX)
  export TIYIN_APPS_ORIGIN=https://localhost:3445 TIYIN_APPS_AUTH=1 TIYIN_APPS_CHECKOUT=1
  unset TIYIN_APPS_GOOGLE TIYIN_APPS_PAYMENTS TIYIN_APPS_YANDEX
  openssl req -x509 -nodes -newkey rsa:2048 -days 3 -subj /CN=localhost \
    -keyout "$runtime/checkout.key" -out "$runtime/checkout.crt" 2>/dev/null
fi

export JWT_SECRET
JWT_SECRET=$(node -e 'process.stdout.write(require("node:crypto").randomBytes(40).toString("hex"))')
node - <<'JS' > "$state/local.env"
const {createHmac}=require("node:crypto");
const b=value=>Buffer.from(JSON.stringify(value)).toString("base64url");
for(const [key,role] of [["NEXT_PUBLIC_SUPABASE_ANON_KEY","anon"],["SUPABASE_SERVICE_ROLE_KEY","service_role"]]) {
 const data=b({alg:"HS256",typ:"JWT"})+"."+b({role,iss:"supabase",exp:Math.floor(Date.now()/1000)+604800});
 const sig=createHmac("sha256",process.env.JWT_SECRET).update(data).digest("base64url");
 console.log("export "+key+"="+data+"."+sig);
}
JS
. "$state/local.env"
LD_LIBRARY_PATH="$pg_native/lib" "$pg_native/bin/initdb" --no-sync -D "$runtime/pg" -U postgres --auth=trust >/dev/null
start_pg() {
  LD_LIBRARY_PATH="$pg_native/lib" "$pg_native/bin/pg_ctl" -D "$runtime/pg" -l "$runtime/pg.log" -o "-h 127.0.0.1 -p 55463 -k ${TIYIN_APPS_LOCAL_SOCKET:-$runtime}" -w start >/dev/null
}
cleanup() {
  if test -n "${next_pid:-}"; then kill "$next_pid" 2>/dev/null || true; fi
  for pid in "${auth_pid:-}" "${rest_pid:-}" "${mail_pid:-}" "${gateway_pid:-}" "${template_pid:-}" "${tls_pid:-}" "${storage_pid:-}"; do
    if test -n "$pid"; then kill "$pid" 2>/dev/null || true; fi
  done
  LD_LIBRARY_PATH="$pg_native/lib" "$pg_native/bin/pg_ctl" -D "$runtime/pg" -w stop >/dev/null || true
}
trap cleanup EXIT
start_pg || { cat "$runtime/pg.log"; exit 1; }
node - <<'JS'
const {Client}=require("pg");
const fs=require("node:fs");
(async()=>{
 const maintenance=new Client({connectionString:"postgresql://postgres@127.0.0.1:55463/postgres"});
 await maintenance.connect();
 await maintenance.query("create database blocks_stage3");
 await maintenance.end();
 const db=new Client({connectionString:"postgresql://postgres@127.0.0.1:55463/blocks_stage3"});
 await db.connect();
 for (const file of ["tests/support/blocks-stage3-base.sql","supabase/apps/catalog_sections.sql","supabase/apps/catalog_v2.sql"])
   await db.query(fs.readFileSync(file,"utf8"));
 if (process.env.TIYIN_BLOCKS_STUDIO_STAGE_4 === "1")
   for (const file of ["tests/support/blocks-stage4-business.sql","supabase/apps/02_editor.sql","supabase/apps/02_workspace.sql","supabase/apps/02_orders.sql","supabase/apps/02_management.sql","supabase/apps/02_history.sql"])
     await db.query(fs.readFileSync(file,"utf8"));
 await db.end();
})().catch(error=>{console.error(error);process.exitCode=1});
JS
"$mailpit" --listen 127.0.0.1:8025 --smtp 127.0.0.1:1025 > "$runtime/mail.log" 2>&1 & mail_pid=$!
export API_EXTERNAL_URL="$NEXT_PUBLIC_SUPABASE_URL/auth/v1"
export GOTRUE_DB_DRIVER=postgres GOTRUE_DB_DATABASE_URL="postgresql://postgres@127.0.0.1:55463/blocks_stage3?sslmode=disable&options=-csearch_path%3Dauth%2Cpublic"
export GOTRUE_DB_NAMESPACE=auth GOTRUE_API_HOST=127.0.0.1 GOTRUE_API_PORT=59993
export GOTRUE_SITE_URL=http://127.0.0.1:3008 GOTRUE_JWT_SECRET="$JWT_SECRET" GOTRUE_JWT_ADMIN_ROLES=service_role
export GOTRUE_JWT_AUD=authenticated GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated
export GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=false
if test "${TIYIN_BLOCKS_STUDIO_STAGE_5:-}" = 1; then
  export GOTRUE_DISABLE_SIGNUP=false
else
  export GOTRUE_DISABLE_SIGNUP=true
fi
export GOTRUE_SMTP_HOST=127.0.0.1 GOTRUE_SMTP_PORT=1025 GOTRUE_SMTP_MAX_FREQUENCY=1s GOTRUE_SMTP_ADMIN_EMAIL=tiyin@example.test
export GOTRUE_MAILER_OTP_LENGTH=6 GOTRUE_RATE_LIMIT_EMAIL_SENT=100
export GOTRUE_MAILER_TEMPLATES_MAGIC_LINK=http://127.0.0.1:3242/otp
node -e 'require("http").createServer((q,r)=>r.end("<p>Ваш код TIYIN: {{ .Token }}</p>")).listen(3242,"127.0.0.1")' & template_pid=$!
start_auth() {
  "$gotrue" >> "$state/auth.log" 2>&1 & auth_pid=$!
}
start_auth
export PGRST_DB_URI=postgresql://postgres@127.0.0.1:55463/blocks_stage3?sslmode=disable
export PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT=59994 PGRST_JWT_SECRET="$JWT_SECRET"
start_rest() {
  "$postgrest" >> "$state/rest.log" 2>&1 & rest_pid=$!
}
start_rest
node tests/support/blocks-stage3-gateway.cjs > "$state/gateway.log" 2>&1 & gateway_pid=$!
for i in $(seq 1 30); do
  if curl -fsS "$NEXT_PUBLIC_SUPABASE_URL/auth/v1/health" -o /dev/null; then break; fi
  sleep 1
done
node tests/support/blocks-stage3-seed.cjs
if test "${TIYIN_BLOCKS_STUDIO_STAGE_5:-}" = 1; then
  node tests/support/blocks-stage5-schema.cjs
  if test "${TIYIN_BLOCKS_STUDIO_STAGE_6:-}" = 1; then
    node tests/support/blocks-stage6-storage.cjs prepare
    (
      cd "$BLOCKS_STAGE6_STORAGE_ROOT"
      ANON_KEY="$NEXT_PUBLIC_SUPABASE_ANON_KEY" SERVICE_KEY="$SUPABASE_SERVICE_ROLE_KEY" \
      AUTH_JWT_SECRET="$JWT_SECRET" PGRST_JWT_SECRET="$JWT_SECRET" \
      DATABASE_URL=postgresql://postgres@127.0.0.1:55463/blocks_stage3?sslmode=disable \
      DATABASE_SEARCH_PATH=storage,public,extensions POSTGREST_URL=http://127.0.0.1:59994 \
      TENANT_ID=blocks-stage6 REGION=local GLOBAL_S3_BUCKET=blocks-stage6 STORAGE_BACKEND=file \
      FILE_STORAGE_BACKEND_PATH="$runtime/storage" FILE_SIZE_LIMIT=104857600 \
      SERVER_HOST=127.0.0.1 SERVER_PORT=59995 exec node dist/start/server.js
    ) > "$state/storage.log" 2>&1 &
    storage_pid=$!
    for i in $(seq 1 35); do
      if curl -fsS http://127.0.0.1:59995/status -o /dev/null 2>/dev/null; then break; fi
      kill -0 "$storage_pid" || { tail -15 "$state/storage.log"; exit 1; }
      sleep 1
    done
    node tests/support/blocks-stage6-storage.cjs seed
    if test "${TIYIN_BLOCKS_STUDIO_FINAL:-}" = 1; then
      node tests/support/blocks-final-fixture.cjs
    fi
    export TIYIN_COMPANY_STOREFRONTS
    TIYIN_COMPANY_STOREFRONTS=$(node -e 'const f=require(process.env.BLOCKS_STAGE3_FIXTURE); process.stdout.write(JSON.stringify(Object.fromEntries(f.businesses.map(b=>[b.id,b.app]))))')
  fi
  node tests/support/blocks-stage5-https.cjs "$runtime" &
  tls_pid=$!
fi
if test "${TIYIN_BLOCKS_STUDIO_STAGE_4:-}" = 1; then
  export NEXT_PUBLIC_TIYIN_APPS=1
  export TIYIN_BLOCKS_STUDIO_APPS
  TIYIN_BLOCKS_STUDIO_APPS=$(node -e 'const f=require(process.env.BLOCKS_STAGE3_FIXTURE);process.stdout.write(f.businesses.map(b=>b.app).join(","))')
fi
node node_modules/next/dist/bin/next build > "$state/build.log" 2>&1
start_next() {
  node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3008 > "$state/next.log" 2>&1 & next_pid=$!
}
start_next
if test "${TIYIN_BLOCKS_STUDIO_STAGE_5:-}" = 1; then
  echo "Blocks Studio checkout ready at $TIYIN_APPS_ORIGIN/business"
else
  echo "Blocks Studio ready at http://127.0.0.1:3008/design-system/blocks-studio/catalog-live"
fi
while kill -0 "$next_pid" && kill -0 "$auth_pid" && kill -0 "$rest_pid"; do
  if test -f "$state/restart"; then
    rm "$state/restart"
    kill "$next_pid" "$auth_pid" "$rest_pid"
    for pid in "$next_pid" "$auth_pid" "$rest_pid"; do wait "$pid" || true; done
    LD_LIBRARY_PATH="$pg_native/lib" "$pg_native/bin/pg_ctl" -D "$runtime/pg" -o "-h 127.0.0.1 -p 55463 -k ${TIYIN_APPS_LOCAL_SOCKET:-$runtime}" -m fast -w restart -l "$runtime/pg.log" >/dev/null
    start_auth
    start_rest
    start_next
  fi
  sleep 1
done
