#!/usr/bin/env bash
# 01-run-tests.sh: test the D-43 migration on a throwaway local Postgres database.
# Usage: PGHOST=<socket dir or host> PGUSER=postgres bash 01-run-tests.sh
# Needs psql and a local Postgres 16 server you can create databases on. Never point it at a
# real Supabase project: the shim creates roles and an auth schema of its own.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
db="lumen_auth_test_$$"
psql() { command psql -X -q -v ON_ERROR_STOP=1 "$@"; }

createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT

psql -d "$db" -f "$here/01-local-supabase-shim.sql"
psql -d "$db" -f "$here/01-rls-and-run-ledger.sql"
psql -d "$db" -f "$here/01-rls-and-run-ledger.test.sql" 2>&1 | grep -E "PASS|FAIL|ALL SQL" | sed 's/^psql:[^ ]* NOTICE: *//' | tee /dev/stderr | grep -c '^PASS ' | sed 's/^/sql checks passed: /'

# Concurrency: 12 parallel claims for one fresh user must give exactly 3 allowed (advisory lock).
psql -d "$db" -c "insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000dd', 'd@example.test')"
out=$(
  for i in $(seq 1 12); do
    psql -d "$db" -tA -c "set role service_role; select allowed from public.claim_diagnostic_run('00000000-0000-0000-0000-0000000000dd', 'race-$i', 3, 100)" &
  done
  wait
)
allowed=$(printf '%s\n' "$out" | grep -c '^t$' || true)
rows=$(psql -d "$db" -tA -c "select count(*) from public.diagnostic_runs where user_id = '00000000-0000-0000-0000-0000000000dd'")
if [ "$allowed" = "3" ] && [ "$rows" = "3" ]; then
  echo "PASS concurrency: 12 parallel claims -> 3 allowed, 3 rows"
else
  echo "FAIL concurrency: allowed=$allowed rows=$rows (want 3 and 3)"; exit 1
fi
echo "ALL CHECKS PASSED"
