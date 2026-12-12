-- promote-super-admin.sql
-- NOT a migration (it lives in supabase/manual/, so `supabase db push` never runs it).
-- Purpose: make ONE account super_admin so it can open the Agent Console (D-40, D-43).
-- Run it by hand in the Supabase Dashboard > SQL Editor, which runs as the postgres role.
-- Nothing else can change profiles.role: people have no grant on it and the API roles are
-- blocked by a trigger (docs/08-auth-and-roles.md 4.1).
--
-- Before you start: sign up on the site once and confirm your email, so the account exists.
-- Replace owner@example.com with your own address in ALL THREE steps (it appears three times).
-- Do not commit the file with your real address in it.
--
-- Effect: the Netlify Functions read profiles.role on every console request (doc 08 5.2), so
-- the change works on your next request. You do not need to sign out and in again.
-- To undo: the same UPDATE with role = 'user'.

-- Step 1: look at the account. Expect exactly one row with email_confirmed_at filled in.
select u.id, u.email, u.created_at, u.email_confirmed_at, p.role
  from auth.users u
  left join public.profiles p on p.id = u.id
 where lower(u.email) = lower('owner@example.com');

-- Step 2: promote it. Raises (and changes nothing) unless exactly one CONFIRMED account matches,
-- so an unconfirmed sign-up someone else made with your address can't be promoted.
do $$
declare
  v_email text := 'owner@example.com';
  v_count int;
begin
  update public.profiles p
     set role = 'super_admin'
    from auth.users u
   where u.id = p.id
     and lower(u.email) = lower(v_email)
     and u.email_confirmed_at is not null;
  get diagnostics v_count = row_count;
  if v_count <> 1 then
    raise exception 'expected to update exactly 1 confirmed profile for %, updated % (nothing was changed)', v_email, v_count;
  end if;
end $$;

-- Step 3: confirm. role should now read super_admin.
select u.id, u.email, u.created_at, u.email_confirmed_at, p.role
  from auth.users u
  left join public.profiles p on p.id = u.id
 where lower(u.email) = lower('owner@example.com');
