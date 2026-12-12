-- 20261212120300_run_ledger_functions.sql
-- Run order 4 of 4 (needs run order 3).
-- Purpose: the three run-ledger functions the Netlify Functions call with SUPABASE_SECRET_KEY:
--          claim_diagnostic_run, finish_diagnostic_run, refund_diagnostic_run.
-- Decisions: D-43, D-42 (3 per user, 15 global per day), D-11 (Eastern day), D-27 (refunds), D-47.
-- Spec: docs/08-auth-and-roles.md 4.2. No dollar caps here: spend caps live in Netlify Blobs.
-- Functions are security invoker (D-43, doc 08), set search_path = '', and execute is revoked
-- from public, anon and authenticated and granted only to service_role.
-- Safe to re-run in the SQL Editor (idempotent).

-- claim: one call = lock the Eastern day, count, insert. A per-user count excludes refunded runs
-- (a refund frees the user's slot, D-27); the global count includes them (every call already
-- spent money, so a refund does not free the global slot).
create or replace function public.claim_diagnostic_run(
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
  -- Fail closed: a null limit (for example an env var that didn't parse and became JSON null)
  -- would make every comparison below null, which would let every claim through.
  if p_user_limit is null or p_global_limit is null or p_user_limit < 0 or p_global_limit < 0 then
    raise exception 'limits must be non-negative integers' using errcode = '22023';
  end if;
  -- The lock-then-count pattern needs a fresh snapshot after the lock. Under repeatable read or
  -- serializable the snapshot can predate the lock and the count can miss committed claims.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'claim_diagnostic_run must run at read committed' using errcode = '55000';
  end if;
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

create or replace function public.finish_diagnostic_run(p_run_id text, p_status text)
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

-- refund: only for runs that failed because of our error (D-27); idempotent; a succeeded run
-- cannot be refunded.
create or replace function public.refund_diagnostic_run(p_run_id text)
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
