---
name: postgres-row-level-security
description: "Postgres row level security and database functions on Supabase for LumenAI: the profiles and diagnostic_runs tables, least-privilege grants, the sign-up trigger, service_role-only run-ledger functions, advisory locks, and testing policies on a local Postgres. Use when writing or reviewing SQL, policies, grants or migrations."
user-invocable: false
---
# Postgres row level security (Supabase)

Decisions: D-43 (tables and where run counts live), D-27 (refunds), D-11/D-42 (3 per user, 15 global, Eastern day). Reference migration and tests: `knowledge/supabase-auth-engineer/examples/01-*.sql`, `01-run-tests.sh`.

- **Every table in `public`:** `enable row level security`, then `revoke all ... from anon, authenticated, public` (projects may grant them by default and policies don't remove grants), then grant only what's needed. Policies say `to authenticated` and compare `(select auth.uid())`.
- **`profiles`:** `id` → `auth.users`, `role text not null default 'user' check (role in ('user','super_admin'))`. Select own row; column grant `update (display_name)` only, so changing `role` fails with `42501`; no insert or delete grants. The row is created by an `after insert on auth.users` trigger function that is `security definer set search_path = ''` and ignores `raw_user_meta_data`. Roles change only in the SQL editor as `postgres`.
- **`diagnostic_runs`:** select own rows; clients have no write grants. Writes go through `claim_diagnostic_run`, `finish_diagnostic_run`, `refund_diagnostic_run`: `security invoker`, `set search_path = ''`, `execute` revoked from `public`, `anon`, `authenticated` and granted to `service_role` only.
- **Claim in one transaction:** `pg_advisory_xact_lock` on the America/New_York date, count (per user excluding refunded; global including refunded), insert, return `allowed` and `reason`. A run ID is unique, so a retried claim can't double count.
- **Never:** a view over these tables (views bypass RLS), a `security definer` function without `search_path = ''` and narrowed `execute`, a role in `user_metadata`.
- **Test before merging:** run the migration on a throwaway local Postgres with the shim (roles `anon`, `authenticated`, `service_role BYPASSRLS`, `auth.uid()` from `request.jwt.claims`), assert each allowed and denied action by SQLSTATE, and run the parallel-claims race. Re-run on `supabase start` or staging before launch. Migrations go in `supabase/migrations/` and are applied by the owner, never by the Agent Console.
