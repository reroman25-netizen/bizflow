#!/bin/sh
# Disposable cluster, loopback SMTP and GoTrue. No external credentials.
set -eu
: "${PG_BIN:?}" "${AUTH_BIN:?}"
umask 077
d=$(mktemp -d /tmp/a42-XXXXXXXX)
"$PG_BIN/initdb" -D "$d/db" -U postgres -A trust --no-locale -E UTF8 >/dev/null
"$PG_BIN/pg_ctl" -D "$d/db" -l "$d/log" -o "-k $d -h ''" start
cleanup(){
  for pid in ${auth:-} ${mail:-}; do kill "$pid" 2>/dev/null || true; done
  "$PG_BIN/pg_ctl" -D "$d/db" -m fast stop
  node -e "require('fs').rmSync(process.argv[1],{recursive:true})" "$d"
}
trap cleanup EXIT
export A42_SOCKET="$d"
node -e 'const db=new(require("pg").Client)({host:process.env.A42_SOCKET,user:"postgres",database:"postgres",ssl:false,port:5432});db.connect().then(()=>db.query("create schema auth;create extension \"uuid-ossp\";create role anon;create role authenticated;create role service_role bypassrls")).then(()=>db.end())'
sed -e 's/\.listen(1025)/.listen(18125,"127.0.0.1")/' -e 's/\.listen(1026)/.listen(18126,"127.0.0.1")/' -e 's|readFileSync("/otp.html")|readFileSync("docs/identity/email-code.html")|' tests/identity-stack/mailbox.cjs >"$d/mail.cjs"
node "$d/mail.cjs" &
mail=$!
url=http://127.0.0.1:18995
template=http://127.0.0.1:18126/otp.html
export A42_KEY=$(node -p 'require("crypto").randomBytes(40).toString("hex")')
export GOTRUE_EXTERNAL_GOOGLE_ENABLED=false
if [ "${1:-}" = auth43 ] && [ -n "${GOOGLE_TEST_ID:-}" ]; then
 : "${GOOGLE_TEST_SECRET:?}" "${AUTH43_GOOGLE_CALLBACK:?}" "${AUTH43_ORIGIN:?}"
 export GOTRUE_EXTERNAL_GOOGLE_ENABLED=true
fi
env -i GOTRUE_EXTERNAL_GOOGLE_ENABLED="${GOTRUE_EXTERNAL_GOOGLE_ENABLED:-false}" GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID="${GOOGLE_TEST_ID:-}" GOTRUE_EXTERNAL_GOOGLE_SECRET="${GOOGLE_TEST_SECRET:-}" GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI="${AUTH43_GOOGLE_CALLBACK:-}" GOTRUE_URI_ALLOW_LIST="${AUTH43_ORIGIN:-$url}/auth43/**" PATH="$PATH" GOTRUE_API_HOST=127.0.0.1 PORT=18995 GOTRUE_API_PORT=18995 API_EXTERNAL_URL="$url" GOTRUE_SITE_URL="$url" GOTRUE_DB_DRIVER=postgres DATABASE_URL="postgres://postgres@localhost/postgres?host=$d&sslmode=disable&search_path=auth,public" GOTRUE_DB_NAMESPACE=auth GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED=true GOTRUE_JWT_SECRET="$A42_KEY" GOTRUE_JWT_AUD=authenticated GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_SMTP_HOST=127.0.0.1 GOTRUE_SMTP_PORT=18125 GOTRUE_SMTP_ADMIN_EMAIL=test@example.invalid GOTRUE_SMTP_MAX_FREQUENCY=1s GOTRUE_RATE_LIMIT_EMAIL_SENT=100 GOTRUE_MAILER_TEMPLATES_CONFIRMATION="$template" GOTRUE_MAILER_TEMPLATES_MAGIC_LINK="$template" GOTRUE_MAILER_TEMPLATES_RECOVERY="$template" "$AUTH_BIN" >"$d/authlog" 2>&1 &
auth=$!
for i in $(seq 1 60); do
 kill -0 "$auth" && kill -0 "$mail" || exit 1
 if curl --noproxy '*' -fs http://127.0.0.1:18995/health >/dev/null; then
 if [ "${1:-}" = auth43 ]; then openssl req -x509 -nodes -newkey rsa:2048 -subj "/CN=localhost" -days 1 -keyout "$d/key" -out "$d/cert" 2>/dev/null; if [ "${PWA10:-}" = 1 ]; then
 export PWA53_BINDINGS="$d/bindings" APPS_TEST_SOCKET="$d" AUTH44=1 PWA51=1
 node --test tests/apps-server.test.cjs
 else node tests/auth43/server.cjs; fi; else node tests/auth42.cjs; fi
 exit
 fi
 sleep .2
done
exit 1
