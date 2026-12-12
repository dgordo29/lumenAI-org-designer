-- 01-local-supabase-shim.sql
-- A minimal stand-in for the parts of a Supabase database that 01-rls-and-run-ledger.sql uses,
-- so the migration can be tested on plain local Postgres 16 with no Supabase CLI or Docker.
-- It copies how Supabase works as documented (retrieved 2026-12-12):
--   * roles anon and authenticated (no login), service_role with BYPASSRLS
--     (getting-started/api-keys: "service_role has the BYPASSRLS attribute")
--   * auth.uid() reads the "sub" claim from the request.jwt.claims setting
--   * auth.users holds users; raw_user_meta_data is user-editable
-- It is a test fixture only. Never run it against a real Supabase project.
-- Roles are cluster-wide, so create them only once (the test database itself is throwaway).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

create table auth.users (
  id                 uuid primary key default gen_random_uuid(),
  email              text unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  is_anonymous       boolean not null default false
);

create function auth.uid() returns uuid
language sql stable
as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;
