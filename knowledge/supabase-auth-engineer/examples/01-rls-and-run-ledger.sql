-- 01-rls-and-run-ledger.sql
-- Reference migration for D-43: profiles (role default 'user'), diagnostic_runs (source of truth
-- for the 3-per-user and 15-global daily run limits), row level security and the three
-- service_role-only database functions the Netlify Functions call with SUPABASE_SECRET_KEY.
-- NOT app code and NOT applied to any live project: it is a tested design for the
-- supabase-auth-engineer to turn into a real migration later (supabase/migrations/), with
-- security-engineer review (D-47).
--
-- Patterns follow the official Supabase docs (sources in ../docs/, retrieved 2026-12-12):
--   * RLS on every table in an exposed schema; policies "to authenticated" with
--     (select auth.uid()) (database/postgres/row-level-security)
--   * profiles created by an auth.users trigger, security definer + search_path = ''
--     (auth/managing-user-data)
--   * prefer security invoker; revoke execute from public/anon/authenticated
--     (database/functions)
--   * secret keys act as service_role, which has BYPASSRLS (getting-started/api-keys)
--
-- Verified: `PGHOST=<socket> PGUSER=postgres bash 01-run-tests.sh` on local PostgreSQL 16.15 (no
-- Supabase, no Docker; roles and auth.uid() from 01-local-supabase-shim.sql), 2026-12-12:
-- 35 SQL checks passed, plus the concurrency check (12 parallel claims -> exactly 3 allowed).
-- The shim imitates Supabase; re-run against `supabase start` or a staging project before launch.

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  role         text not null default 'user' check (role in ('user', 'super_admin')),
  display_name text check (char_length(display_name) <= 80),
  created_at   timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Start from nothing, then grant only what is needed. Supabase projects may grant anon and
-- authenticated on new tables by default; adding policies does not remove those grants.
revoke all on table public.profiles from anon, authenticated, public;
grant select on table public.profiles to authenticated;
-- Column-level grant: people may change their display name, never their role.
grant update (display_name) on table public.profiles to authenticated;

create policy "profiles: read own row"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "profiles: update own display name"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- No insert or delete grant or policy: the trigger below creates the row, and the role is
-- changed only by the owner in the SQL editor (runs as postgres), e.g.
--   update public.profiles set role = 'super_admin' where id = '<owner user id>';

create function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  -- Never read a role from raw_user_meta_data: users can write their own user metadata.
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ---------------------------------------------------------------- diagnostic_runs
create table public.diagnostic_runs (
  id          bigint generated always as identity primary key,
  run_id      text not null unique,                 -- the Blobs run id (D-35)
  user_id     uuid not null references auth.users (id) on delete cascade,
  run_day     date not null,                        -- America/New_York calendar day (D-11)
  status      text not null default 'running'
              check (status in ('running', 'succeeded', 'failed', 'refunded')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz
);
create index diagnostic_runs_day_user on public.diagnostic_runs (run_day, user_id);

alter table public.diagnostic_runs enable row level security;
revoke all on table public.diagnostic_runs from anon, authenticated, public;
-- People may see their own runs (for "2 of 3 runs left today"); they can't write any.
grant select on table public.diagnostic_runs to authenticated;
create policy "diagnostic_runs: read own rows"
  on public.diagnostic_runs for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- The functions are security invoker, so the caller's own privileges apply. The only caller
-- is service_role (the secret key), which needs table privileges and bypasses RLS.
grant select, insert, update on table public.diagnostic_runs to service_role;
grant usage on sequence public.diagnostic_runs_id_seq to service_role;

-- claim: one call = lock the Eastern day, count, insert. Returns whether the run may start.
-- Per-user count excludes refunded runs (a refund frees the user's slot, D-27); the global
-- count includes them (every call already spent money, so a refund doesn't free the slot).
create function public.claim_diagnostic_run(
  p_user_id uuid, p_run_id text, p_user_limit int default 3, p_global_limit int default 15)
returns table (allowed boolean, reason text, user_runs int, global_runs int, run_day date)
language plpgsql
security invoker set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'America/New_York')::date;
  v_user int;
  v_global int;
begin
  perform pg_advisory_xact_lock(hashtextextended('diagnostic_runs:' || v_day::text, 0));
  select count(*) filter (where r.user_id = p_user_id and r.status <> 'refunded'),
         count(*)
    into v_user, v_global
    from public.diagnostic_runs r
   where r.run_day = v_day;
  if v_user >= p_user_limit then
    return query select false, 'user_daily_limit', v_user, v_global, v_day; return;
  end if;
  if v_global >= p_global_limit then
    return query select false, 'global_daily_limit', v_user, v_global, v_day; return;
  end if;
  insert into public.diagnostic_runs (run_id, user_id, run_day) values (p_run_id, p_user_id, v_day);
  return query select true, 'ok', v_user + 1, v_global + 1, v_day;
end;
$$;

create function public.finish_diagnostic_run(p_run_id text, p_status text)
returns boolean
language plpgsql
security invoker set search_path = ''
as $$
begin
  if p_status not in ('succeeded', 'failed') then
    raise exception 'bad status %', p_status using errcode = '22023';
  end if;
  update public.diagnostic_runs set status = p_status, finished_at = now()
   where run_id = p_run_id and status = 'running';
  return found;
end;
$$;

-- refund: only for runs that failed because of our error (D-27); idempotent.
create function public.refund_diagnostic_run(p_run_id text)
returns boolean
language plpgsql
security invoker set search_path = ''
as $$
begin
  update public.diagnostic_runs set status = 'refunded', finished_at = coalesce(finished_at, now())
   where run_id = p_run_id and status in ('running', 'failed');
  return found;
end;
$$;

revoke execute on function public.claim_diagnostic_run(uuid, text, int, int) from public, anon, authenticated;
revoke execute on function public.finish_diagnostic_run(text, text) from public, anon, authenticated;
revoke execute on function public.refund_diagnostic_run(text) from public, anon, authenticated;
grant execute on function public.claim_diagnostic_run(uuid, text, int, int) to service_role;
grant execute on function public.finish_diagnostic_run(text, text) to service_role;
grant execute on function public.refund_diagnostic_run(text) to service_role;
