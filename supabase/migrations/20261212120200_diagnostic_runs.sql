-- 20261212120200_diagnostic_runs.sql
-- Run order 3 of 4.
-- Purpose: public.diagnostic_runs, the source of truth for the live-run limits (3 per user and
--          15 across all users per America/New_York day), with row level security.
-- Decisions: D-43 (table written only by Netlify Functions with the secret key), D-42 (limits),
--            D-11 (Eastern day), D-27 (refunds), D-47. Spec: docs/08-auth-and-roles.md 4.2.
-- Clients (anon, authenticated) get no insert, update or delete. People may read their own rows
-- (for "2 of 3 runs left today"). service_role (SUPABASE_SECRET_KEY) gets the privileges the
-- run-ledger functions in migration 4 need. Never put a view over this table: views bypass RLS.
-- Safe to re-run in the SQL Editor (idempotent).

create table if not exists public.diagnostic_runs (
  id          bigint generated always as identity primary key,
  run_id      text not null unique,                 -- the Blobs run id (D-35); a claim is counted once
  user_id     uuid not null references auth.users (id) on delete cascade,
  run_day     date not null,                        -- America/New_York calendar day (D-11)
  status      text not null default 'running'
              check (status in ('running', 'succeeded', 'failed', 'refunded')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists diagnostic_runs_day_user on public.diagnostic_runs (run_day, user_id);

-- Stop on extra policies (they would be OR'ed with ours). (security-engineer review, 2026-12-12)
do $$
begin
  if exists (select 1 from pg_policies
              where schemaname = 'public' and tablename = 'diagnostic_runs'
                and policyname <> 'diagnostic_runs: read own rows') then
    raise exception 'public.diagnostic_runs has policies this migration did not create; review them before applying'
      using errcode = '42P07';
  end if;
end $$;

alter table public.diagnostic_runs enable row level security;
alter table public.diagnostic_runs force row level security;

-- service_role is included so it keeps only the grants below (no delete or truncate), instead of
-- the "all" that Supabase's default privileges give it.
revoke all on table public.diagnostic_runs from public, anon, authenticated, service_role;
grant select on table public.diagnostic_runs to authenticated;

drop policy if exists "diagnostic_runs: read own rows" on public.diagnostic_runs;
create policy "diagnostic_runs: read own rows"
  on public.diagnostic_runs for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- The ledger functions are security invoker (D-43), so the caller's own privileges apply. Their
-- only caller is service_role, which bypasses RLS but still needs table privileges.
grant select, insert, update on table public.diagnostic_runs to service_role;
grant usage on sequence public.diagnostic_runs_id_seq to service_role;
