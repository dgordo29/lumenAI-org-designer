# Row level security, database functions and the profiles trigger

**Sources** (official Supabase docs, read from the docs sources in the supabase/supabase repo because supabase.com does not resolve from this build environment). **Retrieved:** 2026-12-12.
- Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security (`apps/docs/content/guides/database/postgres/row-level-security.mdx`)
- Database functions: https://supabase.com/docs/guides/database/functions (`.../database/functions.mdx`)
- User management / managing user data: https://supabase.com/docs/guides/auth/managing-user-data (`.../auth/managing-user-data.mdx`)
- Postgres RLS reference: https://www.postgresql.org/docs/current/ddl-rowsecurity.html

## RLS rules to follow
- "A table in an exposed schema without RLS is readable and writable by any role with a grant on it. Enable RLS on every table in an exposed schema." Projects may still grant `anon` and `authenticated` by default: **revoke those grants; adding policies doesn't remove them.**
- Write policies `to authenticated` (or `anon`) and compare with `(select auth.uid())`; the docs' examples wrap `auth.uid()` in a `select`.
- `using` decides which existing rows are visible or updatable; `with check` decides what new or changed rows may look like. Without `with check`, `using` does both.
- **Views bypass RLS by default** (they are created as the `postgres` user, effectively security definer). Don't put a view over `profiles` or `diagnostic_runs`.
- Policies never apply to the secret key (`service_role` has `BYPASSRLS`).
- The docs' procedure: enable RLS, grant only needed privileges, add policies, test with `supabase test db` (pgTAP). A `with check` violation raises `42501`.

## Functions
- "Prefer `security invoker`, which is also the default. When you use `security definer`, you must set the `search_path`." Use `set search_path = ''` and schema-qualify every name (`public.profiles`).
- A `security definer` function runs with its owner's rights; functions created in the dashboard or a migration are owned by `postgres`, which bypasses RLS.
- Pinning `search_path` doesn't change who can call a function: **revoke `execute` from `public` and from roles like `anon`, then grant it to the roles that need it.**

## Profiles trigger
- The docs create a `public.profiles` row with an `after insert on auth.users` trigger calling a `security definer set search_path = ''` function. "If the trigger fails, it could block signups, so test your code thoroughly."
- "Don't insert the profile from the client after sign-up": with no insert policy a client insert fails with an RLS error.
- Users can edit their own `user_metadata`, so "a role or tenant ID stored there lets a user grant themselves access". Store values users must not change in `app_metadata` or, as we do, in a table they can't write.

## How LumenAI applies this (D-43; example 01)
- `profiles`: RLS on; `select` own row; **column-level** `update (display_name)` only, so `update ... set role` fails with `42501`; no insert/delete grants. Role changes only via the SQL editor as `postgres`.
- `diagnostic_runs`: RLS on; `select` own rows; no client writes. Writes only through three `security invoker` functions granted to `service_role` alone, which the functions call with `SUPABASE_SECRET_KEY`.
- `claim_diagnostic_run` takes `pg_advisory_xact_lock` on the Eastern date, counts and inserts in one transaction; tested with 12 parallel claims → exactly 3 allowed.
