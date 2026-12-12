#!/usr/bin/env bash
# Runs every migration in order on a throwaway database that has the Supabase stand-ins from
# shim.sql, then the SQL checks, a second run of each migration (idempotency), the promote
# script checks and a 12-way parallel race for the per-user limit and a 20-way race for the
# global limit. Needs a running local PostgreSQL 16 and psql/createdb/dropdb on PATH, with
# PGHOST/PGUSER (and PGPORT) pointing at it as a superuser. Touches only its own temp database
# (plus the cluster-wide test roles shim.sql creates). The superuser only creates the database and
# runs shim.sql; everything else runs as lumen_supabase_postgres, a NON-superuser BYPASSRLS
# stand-in for Supabase's postgres role. NOT a test of a real Supabase project: see README.md.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"
db="lumen_migration_test_$$"
su="${PGUSER:-$(id -un)}"
owner=lumen_supabase_postgres
createdb -U "$su" "$db"
tmp="$(mktemp)"
trap 'dropdb -U "$su" --if-exists "$db"; rm -f "$tmp"' EXIT
fail() { echo "FAIL $*"; exit 1; }

command psql -X -q -v ON_ERROR_STOP=1 -U "$su" -d "$db" -f "$here/shim.sql"
# Password auth (CI's postgres service container uses scram over TCP): give the test-only owner role the
# same throwaway password as PGPASSWORD so its connections log in too. Local trust/peer setups skip this.
if [ -n "${PGPASSWORD:-}" ]; then
  printf '%s\n' "alter role $owner password :'pw';" | command psql -X -q -v ON_ERROR_STOP=1 -v pw="$PGPASSWORD" -U "$su" -d "$db"
fi
psql() { command psql -X -q -v ON_ERROR_STOP=1 -U "$owner" "$@"; }
[ "$(psql -d "$db" -tA -c "select rolsuper::text || rolbypassrls::text from pg_roles where rolname = current_user")" = falsetrue ] \
  || fail "migrations must run as a non-superuser with BYPASSRLS, like Supabase's postgres role"
echo "PASS migrations run as $owner (not superuser, BYPASSRLS), like Supabase's postgres"
# A user who signed up before the migrations were applied (tests the back-fill).
psql -d "$db" -c "insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e0', 'early@example.test')"

for f in "$root"/migrations/*.sql; do echo "apply $(basename "$f")"; psql -d "$db" -f "$f"; done
psql -d "$db" -f "$here/tests.sql" 2>&1 | grep -E "PASS|FAIL|ALL SQL|ERROR" | sed 's/^psql:[^ ]* NOTICE: *//' | tee "$tmp" >&2 || true
grep -q "ALL SQL CHECKS PASSED" "$tmp" || fail "SQL checks did not finish"
echo "sql checks passed: $(grep -c '^PASS ' "$tmp")"; rm -f "$tmp"

# Idempotency: apply every migration a second time on the now-populated database.
for f in "$root"/migrations/*.sql; do psql -d "$db" -f "$f" || fail "second run of $(basename "$f")"; echo "PASS re-run ok: $(basename "$f")"; done
n=$(psql -d "$db" -tA -c "select count(*) from public.profiles p join auth.users u on u.id=p.id where p.role='user'")
[ "$n" -ge 4 ] || fail "re-run changed profile roles"; echo "PASS re-run left profiles intact"

# Isolation guard: a claim inside a repeatable read transaction is refused (fail closed).
if psql -d "$db" -c "begin isolation level repeatable read; set local role service_role; select * from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000b', 'rr-1'); commit;" >/dev/null 2>&1; then
  fail "claim ran under repeatable read"; fi
[ "$(psql -d "$db" -tA -c "select count(*) from public.diagnostic_runs where run_id = 'rr-1'")" = 0 ] || fail "repeatable read claim inserted a row"
echo "PASS claim refuses to run under repeatable read"

# Policy guard: an extra (permissive) policy makes a re-run stop instead of silently OR-ing with ours.
psql -d "$db" -c "create policy \"extra: read all\" on public.profiles for select to authenticated using (true)"
if psql -d "$db" -f "$root/migrations/20261212120000_profiles.sql" >/dev/null 2>&1; then fail "profiles migration accepted an extra policy"; fi
psql -d "$db" -c "drop policy \"extra: read all\" on public.profiles"
psql -d "$db" -c "create policy \"extra: read all\" on public.diagnostic_runs for select to authenticated using (true)"
if psql -d "$db" -f "$root/migrations/20261212120200_diagnostic_runs.sql" >/dev/null 2>&1; then fail "diagnostic_runs migration accepted an extra policy"; fi
psql -d "$db" -c "drop policy \"extra: read all\" on public.diagnostic_runs"
echo "PASS migrations stop when a table has a policy they did not create"

# Concurrency 1: 12 parallel claims for one fresh user -> exactly 3 allowed.
psql -d "$db" -c "insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000dd', 'd@example.test')"
psql -d "$db" -c "truncate public.diagnostic_runs"
out=$(for i in $(seq 1 12); do
  psql -d "$db" -tA -c "set role service_role; select allowed from public.claim_diagnostic_run('00000000-0000-0000-0000-0000000000dd', 'race-$i')" & done; wait)
allowed=$(printf '%s\n' "$out" | grep -c '^t$' || true)
rows=$(psql -d "$db" -tA -c "select count(*) from public.diagnostic_runs where user_id='00000000-0000-0000-0000-0000000000dd'")
[ "$allowed" = 3 ] && [ "$rows" = 3 ] || fail "per-user race: allowed=$allowed rows=$rows (want 3 and 3)"
echo "PASS per-user race: 12 parallel claims -> 3 allowed, 3 rows"

# Concurrency 2: 20 parallel claims from 20 different users -> exactly 15 allowed (global limit).
psql -d "$db" -c "truncate public.diagnostic_runs"
psql -d "$db" -c "insert into auth.users (id, email) select ('20000000-0000-0000-0000-' || lpad(g::text,12,'0'))::uuid, 'r'||g||'@example.test' from generate_series(1,20) g"
out=$(for i in $(seq 1 20); do
  u=$(printf '20000000-0000-0000-0000-%012d' "$i")
  psql -d "$db" -tA -c "set role service_role; select allowed from public.claim_diagnostic_run('$u', 'grace-$i')" & done; wait)
allowed=$(printf '%s\n' "$out" | grep -c '^t$' || true)
rows=$(psql -d "$db" -tA -c "select count(*) from public.diagnostic_runs")
[ "$allowed" = 15 ] && [ "$rows" = 15 ] || fail "global race: allowed=$allowed rows=$rows (want 15 and 15)"
echo "PASS global race: 20 parallel claims from 20 users -> 15 allowed, 15 rows"

# Promote script: placeholder address replaced by a test address.
p="$root/manual/promote-super-admin.sql"
grep -q "owner@example.com" "$p" || fail "placeholder missing from promote script"
promote() { sed "s/owner@example.com/$1/g" "$p" | psql -d "$db" -tA; }
psql -d "$db" -c "insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-0000000000f1', 'boss@example.test', now())"
promote boss@example.test | grep -Eq "\|boss@example.test\|.*\|super_admin$" || fail "promote did not show super_admin"
r=$(psql -d "$db" -tA -c "select count(*) from public.profiles where role='super_admin'")
[ "$r" = 1 ] || fail "promote changed $r rows (want 1)"
echo "PASS promote: exactly one profile is super_admin and the final select shows it"
if promote nobody@example.test >/dev/null 2>&1; then fail "promote succeeded for a missing account"; fi
echo "PASS promote: zero matches raises and changes nothing"
psql -d "$db" -c "insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f2', 'Dup@example.test'), ('00000000-0000-0000-0000-0000000000f3', 'dup@example.test')"
if promote dup@example.test >/dev/null 2>&1; then fail "promote succeeded for two matching accounts"; fi
r=$(psql -d "$db" -tA -c "select count(*) from public.profiles where role='super_admin'")
[ "$r" = 1 ] || fail "failed promote still changed rows"
echo "PASS promote: two matches raises and changes nothing"
psql -d "$db" -c "insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f4', 'unconfirmed@example.test')"
if promote unconfirmed@example.test >/dev/null 2>&1; then fail "promote succeeded for an unconfirmed account"; fi
r=$(psql -d "$db" -tA -c "select count(*) from public.profiles where role='super_admin'")
[ "$r" = 1 ] || fail "unconfirmed promote changed rows"
echo "PASS promote: an unconfirmed account is not promoted"
if grep -qiE '[a-z0-9._-]+@[a-z0-9-]+\.[a-z]+' "$p" && grep -oiE '[a-z0-9._-]+@[a-z0-9-]+\.[a-z]+' "$p" | grep -vq '^owner@example.com$'; then fail "promote script contains a non-placeholder address"; fi
echo "PASS promote script contains only the placeholder address"
echo "ALL CHECKS PASSED"
