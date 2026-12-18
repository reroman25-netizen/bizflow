#!/bin/sh
# Disposable PostgreSQL only. No TCP, database URL, dump or production credentials.
set -eu
: "${PG_BIN:?Path to local PostgreSQL bin directory required}"
umask 077
root=$(mktemp -d /tmp/apps-XXXXXXXX)
"$PG_BIN/initdb" -D "$root/data" -U postgres -A trust --no-locale -E UTF8 >/dev/null
"$PG_BIN/pg_ctl" -D "$root/data" -l "$root/log" -o "-k $root -h ''" start
trap '"$PG_BIN/pg_ctl" -D "$root/data" -m fast stop; node -e "require(\"node:fs\").rmSync(process.argv[1],{recursive:true})" "$root"' EXIT
APPS_TEST_SOCKET="$root" node --test tests/apps-server.test.cjs
