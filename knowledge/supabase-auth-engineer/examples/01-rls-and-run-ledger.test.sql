-- 01-rls-and-run-ledger.test.sql
-- Tests for 01-rls-and-run-ledger.sql on local Postgres with 01-local-supabase-shim.sql.
-- Run all three (plus the concurrency check) with:  bash 01-run-tests.sh
-- Every check raises an exception on failure, so psql -v ON_ERROR_STOP=1 exits non-zero.
\set ON_ERROR_STOP 1
set client_min_messages = notice;

create schema t;
grant usage on schema t to public;

-- Run a statement as the current role; pass if it fails with the expected SQLSTATE.
create function t.expect_error(stmt text, want text, label text) returns void
language plpgsql security invoker as $$
begin
  execute stmt;
  raise exception 'FAIL %: expected SQLSTATE %, statement succeeded', label, want;
exception when others then
  if sqlstate = want then raise notice 'PASS %', label;
  elsif sqlerrm like 'FAIL %' then raise;
  else raise exception 'FAIL %: expected %, got % (%)', label, want, sqlstate, sqlerrm;
  end if;
end $$;

create function t.ok(cond boolean, label text) returns void
language plpgsql security invoker as $$
begin
  if cond is distinct from true then raise exception 'FAIL %', label; end if;
  raise notice 'PASS %', label;
end $$;
grant execute on all functions in schema t to public;

-- Fixed user ids so the tests read clearly.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test');
-- A sign-up that tries to grant itself a role through user metadata.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test', '{"role":"super_admin"}');

select t.ok((select count(*) from public.profiles) = 3, 'trigger created a profile for each new user');
select t.ok((select bool_and(role = 'user') from public.profiles), 'every new profile has role user, metadata ignored');

-- ------------------------------------------------------------ as user A (authenticated)
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);

select t.ok((select count(*) from public.profiles) = 1, 'A reads only its own profile row');
select t.ok((select id from public.profiles) = '00000000-0000-0000-0000-00000000000a', 'the row A sees is A''s');
select t.expect_error($$update public.profiles set role = 'super_admin' where id = auth.uid()$$, '42501', 'A cannot change its own role (no column grant)');
select t.expect_error($$update public.profiles set role = 'super_admin'$$, '42501', 'A cannot change any role');
select t.expect_error($$insert into public.profiles (id) values (auth.uid())$$, '42501', 'A cannot insert a profile');
select t.expect_error($$delete from public.profiles$$, '42501', 'A cannot delete profiles');

update public.profiles set display_name = 'Owner A' where id = '00000000-0000-0000-0000-00000000000a';
update public.profiles set display_name = 'hacked' where id = '00000000-0000-0000-0000-00000000000b';
reset role;
select t.ok((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'Owner A', 'A can update its own display name');
select t.ok((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000000b') is null, 'A''s update of B''s row changed nothing (RLS)');

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
select t.expect_error($$select * from public.claim_diagnostic_run(auth.uid(), 'run-x')$$, '42501', 'A cannot call claim_diagnostic_run');
select t.expect_error($$select public.refund_diagnostic_run('run-x')$$, '42501', 'A cannot call refund_diagnostic_run');
select t.expect_error($$select public.finish_diagnostic_run('run-x', 'succeeded')$$, '42501', 'A cannot call finish_diagnostic_run');
select t.expect_error($$insert into public.diagnostic_runs (run_id, user_id, run_day) values ('run-x', auth.uid(), current_date)$$, '42501', 'A cannot insert a run row');
reset role;

-- ------------------------------------------------------------ anon
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select t.expect_error($$select * from public.profiles$$, '42501', 'anon cannot read profiles');
select t.expect_error($$select * from public.diagnostic_runs$$, '42501', 'anon cannot read runs');
reset role;

-- ------------------------------------------------------------ service_role (secret key)
set role service_role;
select t.ok((select allowed from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000a', 'run-a1')), 'A run 1 allowed');
select t.ok((select allowed from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000a', 'run-a2')), 'A run 2 allowed');
select t.ok((select allowed from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000a', 'run-a3')), 'A run 3 allowed');
select t.ok((select reason from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000a', 'run-a4')) = 'user_daily_limit', 'A run 4 refused: user_daily_limit (3 per user)');
select t.ok((select count(*) from public.diagnostic_runs where run_id = 'run-a4') = 0, 'a refused claim inserts nothing');
select t.ok((select run_day from public.diagnostic_runs where run_id = 'run-a1') = (now() at time zone 'America/New_York')::date, 'run_day is the America/New_York date');

select t.ok(public.finish_diagnostic_run('run-a1', 'succeeded'), 'finish run-a1 succeeded');
select t.ok(not public.refund_diagnostic_run('run-a1'), 'a succeeded run cannot be refunded');
select t.ok(public.finish_diagnostic_run('run-a2', 'failed'), 'finish run-a2 failed');
select t.ok(public.refund_diagnostic_run('run-a2'), 'refund run-a2 (our error)');
select t.ok(not public.refund_diagnostic_run('run-a2'), 'refund is idempotent (second call changes nothing)');
select t.expect_error($$select public.finish_diagnostic_run('run-a3', 'refunded')$$, '22023', 'finish rejects a status other than succeeded/failed');
select t.ok((select allowed from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000a', 'run-a5')), 'after a refund A may run again');
select t.ok((select user_runs from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000b', 'run-b1')) = 1, 'B has its own count');
select t.ok((select global_runs from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000b', 'run-b2')) = 6, 'global count includes the refunded run (5 + 1 = 6)');
select t.ok((select reason from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000c', 'run-c1', 3, 6)) = 'global_daily_limit', 'global limit refuses when the day is full');
select t.expect_error($$select * from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000b', 'run-b1')$$, '23505', 'a run id can be claimed only once');
reset role;

-- ------------------------------------------------------------ A reads its own runs only
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
select t.ok((select count(*) from public.diagnostic_runs) = 4, 'A sees its 4 run rows and none of B''s');
select t.ok((select bool_and(user_id = auth.uid()) from public.diagnostic_runs), 'every visible run row is A''s');
reset role;

select 'ALL SQL CHECKS PASSED' as result;
