-- 20261212120000_profiles.sql
-- Run order 1 of 4.
-- Purpose: the public.profiles table (role default 'user'), row level security and grants.
-- Decisions: D-43 (profiles; people read only their own row and can never change their role),
--            D-40 (super_admin role is read from this table on every console request),
--            D-47 (owned by supabase-auth-engineer, reviewed by security-engineer).
-- Spec: docs/08-auth-and-roles.md section 4.1. Tested: supabase/tests/ (README there).
-- Safe to re-run in the SQL Editor (idempotent). Applied by the owner, never by the Agent Console.
-- Roles change only in the SQL Editor as postgres: see supabase/manual/promote-super-admin.sql.

create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  role         text not null default 'user' check (role in ('user', 'super_admin')),
  display_name text check (char_length(display_name) <= 80),
  created_at   timestamptz not null default now()
);

-- Stop on a pre-existing profiles table that isn't ours (for example one left by a Supabase
-- quickstart): its extra policies would be OR'ed with ours and could expose every row.
-- (security-engineer review, 2026-12-12)
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'profiles' and column_name = 'role')
     or exists (select 1 from pg_policies
                 where schemaname = 'public' and tablename = 'profiles'
                   and policyname not in ('profiles: read own row', 'profiles: update own display name')) then
    raise exception 'public.profiles already exists with another shape or extra policies; review it before applying'
      using errcode = '42P07';
  end if;
end $$;

alter table public.profiles enable row level security;
-- Applies RLS to the table owner too. On Supabase, postgres is NOSUPERUSER but has BYPASSRLS
-- (supabase/postgres nix/tests/expected/roles.out), and so does service_role, so neither is
-- affected; the sign-up trigger (owned by postgres) depends on that. supabase/tests/ runs the
-- migrations as a non-superuser BYPASSRLS stand-in for postgres to check it.
alter table public.profiles force row level security;

-- Start from nothing: Supabase projects may grant anon/authenticated on new tables by default,
-- and policies do not remove grants. service_role (SUPABASE_SECRET_KEY) gets nothing either:
-- the secret key only writes diagnostic_runs (D-41, D-43), so a leaked key can't promote anyone
-- through this table.
revoke all on table public.profiles from public, anon, authenticated, service_role;
grant select on table public.profiles to authenticated;
-- Column-level grant: people may change their display name, never their role.
-- No insert or delete grant for clients: the sign-up trigger (migration 2) creates the row.
grant update (display_name) on table public.profiles to authenticated;

drop policy if exists "profiles: read own row" on public.profiles;
create policy "profiles: read own row"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles: update own display name" on public.profiles;
create policy "profiles: update own display name"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Defense in depth: even if someone later grants UPDATE on the whole table by mistake, a request
-- made as anon, authenticated or service_role (the API roles) can never change a role. Only
-- postgres (SQL Editor) can.
create or replace function public.profiles_block_role_change()
returns trigger
language plpgsql
security invoker set search_path = ''
as $$
begin
  if new.role is distinct from old.role and current_user in ('anon', 'authenticated', 'service_role') then
    raise exception 'role cannot be changed through the API' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.profiles_block_role_change() from public, anon, authenticated;

drop trigger if exists profiles_block_role_change on public.profiles;
create trigger profiles_block_role_change
  before update on public.profiles
  for each row execute function public.profiles_block_role_change();
