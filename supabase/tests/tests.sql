-- tests.sql: checks for supabase/migrations/*.sql on a database prepared with shim.sql.
-- Run through run-tests.sh. Every check raises an exception on failure (ON_ERROR_STOP).
set client_min_messages = notice;
create schema t;
grant usage on schema t to public;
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

-- A user that existed before the migrations ran must be back-filled (run-tests.sh creates it).
select t.ok((select role from public.profiles where id = '00000000-0000-0000-0000-0000000000e0') = 'user', 'back-fill created a profile for a pre-existing user');

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test');
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test', '{"role":"super_admin"}');
select t.ok((select count(*) from public.profiles) = 4, 'trigger created a profile for each new user');
select t.ok((select bool_and(role = 'user') from public.profiles), 'every new profile has role user, metadata ignored');
select t.expect_error($$insert into public.profiles (id, role) values (gen_random_uuid(), 'root')$$, '23514', 'role check rejects unknown roles');

-- Supabase Auth inserts sign-ups as supabase_auth_admin (not a superuser, noinherit, no grants on
-- public): the security definer trigger must still create the profile, as 'user', past forced RLS.
set role supabase_auth_admin;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a5', 'auth-admin@example.test', '{"role":"super_admin"}');
reset role;
select t.ok((select role from public.profiles where id = '00000000-0000-0000-0000-0000000000a5') = 'user', 'sign-up fired by supabase_auth_admin creates a user profile, metadata ignored');
select t.ok(not has_function_privilege('supabase_auth_admin', 'public.handle_new_user()', 'execute'), 'supabase_auth_admin needs no execute grant on the trigger function');
delete from auth.users where id = '00000000-0000-0000-0000-0000000000a5';
select t.ok((select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000a5') = 0, 'deleting the auth user deletes the profile');

-- ---------------------------------------------------- user A (authenticated)
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
select t.ok((select count(*) from public.profiles) = 1, 'A reads only its own profile row');
select t.ok((select id from public.profiles) = '00000000-0000-0000-0000-00000000000a', 'the row A sees is A''s');
select t.ok((select count(*) from public.profiles where id = '00000000-0000-0000-0000-00000000000b') = 0, 'A cannot read B''s profile');
select t.expect_error($$update public.profiles set role = 'super_admin' where id = auth.uid()$$, '42501', 'A cannot change its own role (no column grant)');
select t.expect_error($$update public.profiles set role = 'super_admin'$$, '42501', 'A cannot change any role');
select t.expect_error($$insert into public.profiles (id) values (auth.uid())$$, '42501', 'A cannot insert a profile');
select t.expect_error($$delete from public.profiles$$, '42501', 'A cannot delete profiles');
update public.profiles set display_name = 'Owner A' where id = '00000000-0000-0000-0000-00000000000a';
update public.profiles set display_name = 'hacked' where id = '00000000-0000-0000-0000-00000000000b';
select t.expect_error($$update public.profiles set display_name = repeat('x', 81) where id = auth.uid()$$, '23514', 'display_name over 80 characters is refused');
reset role;
select t.ok((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'Owner A', 'A can update its own display name');
select t.ok((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000000b') is null, 'A''s update of B''s row changed nothing (RLS)');

-- Defense in depth: even with a table-wide UPDATE grant, the trigger blocks a role change.
grant update on table public.profiles to authenticated;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
select t.expect_error($$update public.profiles set role = 'super_admin' where id = auth.uid()$$, '42501', 'trigger blocks a role change even if UPDATE were granted on the table');
reset role;
revoke update on table public.profiles from authenticated;
grant update (display_name) on table public.profiles to authenticated;
select t.ok((select role from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'user', 'A is still role user');

-- ---------------------------------------------------- ledger as A and as anon
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
select t.expect_error($$select * from public.claim_diagnostic_run(auth.uid(), 'run-x')$$, '42501', 'authenticated cannot call claim_diagnostic_run');
select t.expect_error($$select public.refund_diagnostic_run('run-x')$$, '42501', 'authenticated cannot call refund_diagnostic_run');
select t.expect_error($$select public.finish_diagnostic_run('run-x', 'succeeded')$$, '42501', 'authenticated cannot call finish_diagnostic_run');
select t.expect_error($$insert into public.diagnostic_runs (run_id, user_id, run_day) values ('run-x', auth.uid(), current_date)$$, '42501', 'authenticated cannot insert a run row');
select t.expect_error($$update public.diagnostic_runs set status = 'refunded'$$, '42501', 'authenticated cannot update run rows');
select t.expect_error($$delete from public.diagnostic_runs$$, '42501', 'authenticated cannot delete run rows');
reset role;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select t.expect_error($$select * from public.profiles$$, '42501', 'anon cannot read profiles');
select t.expect_error($$select * from public.diagnostic_runs$$, '42501', 'anon cannot read runs');
select t.expect_error($$insert into public.diagnostic_runs (run_id, user_id, run_day) values ('run-y', gen_random_uuid(), current_date)$$, '42501', 'anon cannot insert a run row');
select t.expect_error($$select * from public.claim_diagnostic_run(gen_random_uuid(), 'run-y')$$, '42501', 'anon cannot call claim_diagnostic_run');
select t.expect_error($$select public.refund_diagnostic_run('run-y')$$, '42501', 'anon cannot call refund_diagnostic_run');
select t.expect_error($$select public.finish_diagnostic_run('run-y', 'failed')$$, '42501', 'anon cannot call finish_diagnostic_run');
reset role;

-- ---------------------------------------------------- service_role
-- The secret key writes diagnostic_runs only (D-41, D-43): no access to profiles, no deletes.
set role service_role;
select t.expect_error($$select * from public.profiles$$, '42501', 'service_role cannot read profiles');
select t.expect_error($$update public.profiles set role = 'super_admin'$$, '42501', 'service_role cannot change a role');
select t.expect_error($$delete from public.diagnostic_runs$$, '42501', 'service_role cannot delete run rows');
select t.expect_error($$select * from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000a', 'run-null', null, 15)$$, '22023', 'a null user limit is refused (fail closed)');
select t.expect_error($$select * from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000a', 'run-null', 3, null)$$, '22023', 'a null global limit is refused (fail closed)');
select t.expect_error($$select * from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000a', 'run-null', -1, 15)$$, '22023', 'a negative limit is refused');
reset role;
-- Even with table-wide SELECT and UPDATE grants, the trigger blocks a role change made as service_role.
grant select, update on table public.profiles to service_role;
set role service_role;
select t.expect_error($$update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000000a'$$, '42501', 'trigger blocks a role change by service_role even if UPDATE were granted');
reset role;
revoke select, update on table public.profiles from service_role;
set role service_role;
select t.ok((select allowed from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000a', 'run-a1')), 'service_role: A run 1 allowed');
select t.ok((select allowed from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000a', 'run-a2')), 'A run 2 allowed');
select t.ok((select allowed from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000a', 'run-a3')), 'A run 3 allowed');
select t.ok((select reason from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000a', 'run-a4')) = 'user_daily_limit', 'A run 4 refused: user_daily_limit (3 per user)');
select t.ok((select count(*) from public.diagnostic_runs where run_id = 'run-a4') = 0, 'a refused claim inserts nothing');
select t.ok((select run_day from public.diagnostic_runs where run_id = 'run-a1') = (now() at time zone 'America/New_York')::date, 'run_day is the America/New_York date');
select t.ok(public.finish_diagnostic_run('run-a1', 'succeeded'), 'finish run-a1 succeeded');
select t.ok(not public.refund_diagnostic_run('run-a1'), 'a succeeded run cannot be refunded');
select t.ok(public.finish_diagnostic_run('run-a2', 'failed'), 'finish run-a2 failed');
select t.ok(public.refund_diagnostic_run('run-a2'), 'refund run-a2 (our error)');
select t.ok(not public.refund_diagnostic_run('run-a2'), 'refund is idempotent');
select t.expect_error($$select public.finish_diagnostic_run('run-a3', 'refunded')$$, '22023', 'finish rejects a status other than succeeded/failed');
select t.ok((select allowed from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000a', 'run-a5')), 'after a refund A may run again');
select t.ok((select user_runs from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000b', 'run-b1')) = 1, 'B has its own count');
select t.ok((select global_runs from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000b', 'run-b2')) = 6, 'global count includes the refunded run (5 + 1 = 6)');
select t.ok((select reason from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000c', 'run-c1', 3, 6)) = 'global_daily_limit', 'global limit refuses when the day is full');
select t.expect_error($$select * from public.claim_diagnostic_run('00000000-0000-0000-0000-00000000000b', 'run-b1')$$, '23505', 'a run id can be claimed only once');
reset role;

-- A reads only its own runs
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', false);
select t.ok((select count(*) from public.diagnostic_runs) = 4, 'A sees its 4 run rows and none of B''s');
select t.ok((select bool_and(user_id = auth.uid()) from public.diagnostic_runs), 'every visible run row is A''s');
reset role;

-- Defaults of the real limits: 15 global with the default arguments (a fresh day's worth).
truncate public.diagnostic_runs;
insert into auth.users (id, email) select ('10000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid, 'u' || g || '@example.test' from generate_series(1, 6) g;
set role service_role;
select t.ok((select count(*) from (select public.claim_diagnostic_run(('10000000-0000-0000-0000-' || lpad(((g - 1) / 3 + 1)::text, 12, '0'))::uuid, 'g-' || g) from generate_series(1, 15) g) s) = 15, '15 claims (3 each for 5 users) all run');
select t.ok((select reason from public.claim_diagnostic_run('10000000-0000-0000-0000-000000000006', 'g-16')) = 'global_daily_limit', 'the 16th run of the day is refused with the default global limit of 15');
reset role;

select 'ALL SQL CHECKS PASSED' as result;
