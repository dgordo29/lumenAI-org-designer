-- 20261212120100_profiles_signup_trigger.sql
-- Run order 2 of 4 (needs run order 1).
-- Purpose: create a public.profiles row, always with role 'user', whenever a user signs up
--          (after insert on auth.users), and back-fill rows for users who already exist.
-- Decisions: D-43, D-40, D-47. Spec: docs/08-auth-and-roles.md section 4.1.
-- The function ignores raw_user_meta_data on purpose: people can write their own user metadata.
-- security definer so it can insert past RLS; search_path is empty and every name is qualified.
-- Safe to re-run in the SQL Editor (idempotent).

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Back-fill: accounts created before this migration (for example the owner's) get a 'user' row.
insert into public.profiles (id)
select u.id from auth.users u
on conflict (id) do nothing;
