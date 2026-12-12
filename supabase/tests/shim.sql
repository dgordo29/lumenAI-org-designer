-- shim.sql: a minimal stand-in for the parts of a Supabase database the migrations use.
-- Test fixture only. NEVER run it against a real Supabase project. Run it as a superuser.
-- Imitates (role attributes from supabase/postgres nix/tests/expected/roles.out and
-- migrations/db/init-scripts/00000000000000-initial-schema.sql):
--   * anon, authenticated (nologin, noinherit), service_role (nologin, noinherit, BYPASSRLS)
--   * supabase_auth_admin (noinherit, not superuser), owner of auth.users; Supabase Auth inserts
--     sign-ups as this role, so the sign-up trigger is tested firing as it
--   * lumen_supabase_postgres: stand-in for Supabase's postgres role, which is NOT a superuser
--     (NOSUPERUSER CREATEDB CREATEROLE BYPASSRLS, migrations/db/migrations/10000000000000_demote-postgres.sql)
--     and has all privileges on auth tables. run-tests.sh applies the migrations, the checks and the
--     promote script as this role, so anything that would need a real superuser fails here too.
--   * auth.uid() reading the "sub" claim from request.jwt.claims
--   * Supabase's default grants on new public objects to anon, authenticated and service_role,
--     which the migrations must undo
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then create role supabase_auth_admin nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'lumen_supabase_postgres') then create role lumen_supabase_postgres login; end if;
end $$;
alter role lumen_supabase_postgres nosuperuser createdb createrole bypassrls login;
-- Test-only memberships so the checks can SET ROLE to each API role and to the Auth role.
grant anon, authenticated, service_role, supabase_auth_admin to lumen_supabase_postgres;

do $$ begin execute format('grant create on database %I to lumen_supabase_postgres', current_database()); end $$;
grant usage, create on schema public to lumen_supabase_postgres;
grant usage on schema public to anon, authenticated, service_role;

create schema auth authorization supabase_auth_admin;
grant usage on schema auth to anon, authenticated, service_role, lumen_supabase_postgres;

create table auth.users (
  id                 uuid primary key default gen_random_uuid(),
  email              text,
  created_at         timestamptz not null default now(),
  email_confirmed_at timestamptz,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  is_anonymous       boolean not null default false
);
alter table auth.users owner to supabase_auth_admin;
grant all on auth.users to lumen_supabase_postgres;

create function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid $$;
alter function auth.uid() owner to supabase_auth_admin;
grant execute on function auth.uid() to anon, authenticated, service_role, lumen_supabase_postgres;

-- Supabase grants new public tables, sequences and functions created by postgres to the API roles.
alter default privileges for role lumen_supabase_postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role lumen_supabase_postgres in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role lumen_supabase_postgres in schema public grant all on functions to anon, authenticated, service_role;
