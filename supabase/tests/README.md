# supabase/tests

Tests for `supabase/migrations/*.sql` and `supabase/manual/promote-super-admin.sql` on a **local plain PostgreSQL 16** with stand-ins for Supabase (`shim.sql`: roles `anon`, `authenticated`, `service_role` with BYPASSRLS, `supabase_auth_admin` owning `auth.users`, `lumen_supabase_postgres` as a non-superuser BYPASSRLS stand-in for Supabase's `postgres`, `auth.uid()` and Supabase's default grants). Role attributes follow `supabase/postgres` `nix/tests/expected/roles.out` (checked 2026-12-12). The superuser only creates the database and runs the shim; migrations, checks and the promote script run as `lumen_supabase_postgres`. Not a test of a real Supabase project: re-run the migrations on `supabase start` or a staging project before launch (doc 08 section 7, item 6).

## Run
Start any local PostgreSQL 16 you can connect to as a superuser, then:

```bash
export PGHOST=<socket dir or host> PGUSER=postgres   # PGPORT too if not 5432
bash supabase/tests/run-tests.sh
```

It creates and drops its own database (`lumen_migration_test_<pid>`). Last line on success: `ALL CHECKS PASSED`. It does, in order: applies each migration in filename order; runs `tests.sql` (59 allowed and denied actions by SQLSTATE, including a sign-up fired as `supabase_auth_admin`); applies every migration a second time; checks the repeatable-read and extra-policy guards; runs a 12-way race (one user, expects 3 allowed) and a 20-way race (20 users, expects 15 allowed); runs the promote script against test addresses (one confirmed match updates; zero matches, two matches or an unconfirmed account fail and change nothing).

`shim.sql` is a fixture. Never run it against a real project.
