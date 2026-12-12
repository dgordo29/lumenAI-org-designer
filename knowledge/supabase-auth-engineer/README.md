# Knowledge: supabase-auth-engineer

Reference notes from the official Supabase docs (retrieved 2026-12-12) and tested examples for the owner of Supabase Auth, the `profiles` and `diagnostic_runs` tables, row level security and the token and role checks in Netlify Functions. `docs/decisions.md` (D-01 to D-48; mainly D-40, D-41, D-43, D-47) overrides anything here. The design these notes support is [docs/08-auth-and-roles.md](../../docs/08-auth-and-roles.md).

**How the sources were read:** supabase.com does not resolve from this build environment, so each note was taken from the official docs **source files** in the supabase/supabase repository (`apps/docs/content/guides/...mdx` on raw.githubusercontent.com), which is what supabase.com/docs renders. Each note gives both URLs. The Google sign-in guide could not be fetched (its source path wasn't found); its notes are marked unverified.

## docs/
- [docs/api-keys-and-secret-key.md](docs/api-keys-and-secret-key.md): publishable vs secret keys, `service_role` and `BYPASSRLS`, the browser User-Agent block, legacy keys.
- [docs/jwt-claims-and-getclaims.md](docs/jwt-claims-and-getclaims.md): claims (`sub`, `role`, `aud`, `exp`, `is_anonymous`, `session_id`, `amr`), `amr` methods, `getClaims` and JWKS with asymmetric keys, why roles come from `profiles` and not a hook claim, anonymous users.
- [docs/row-level-security-and-functions.md](docs/row-level-security-and-functions.md): RLS rules (revoke default grants, `to authenticated`, `(select auth.uid())`, views bypass RLS), `security invoker` vs `definer`, `search_path = ''`, revoking `execute`, the profiles trigger.
- [docs/supabase-auth-flows.md](docs/supabase-auth-flows.md): sign up / sign in / sign out / reset password, PKCE, Google (unverified), redirect URL allow list and wildcards, session limits (time-box and inactivity are Pro-only).

## examples/ (reference only; nothing here ships, no package.json)
- [examples/01-rls-and-run-ledger.sql](examples/01-rls-and-run-ledger.sql): the `profiles` and `diagnostic_runs` tables, RLS, the sign-up trigger and the three `service_role`-only functions (`claim_diagnostic_run`, `finish_diagnostic_run`, `refund_diagnostic_run`). Tested by [01-rls-and-run-ledger.test.sql](examples/01-rls-and-run-ledger.test.sql) on plain Postgres with [01-local-supabase-shim.sql](examples/01-local-supabase-shim.sql), driven by [01-run-tests.sh](examples/01-run-tests.sh).
- [examples/02-function-auth-checks.mjs](examples/02-function-auth-checks.mjs) + test: bearer token parsing, `requireUser` (rejects anonymous, `anon`, `service_role`, expired, non-UUID `sub`), `requireSuperAdmin` (role read from `profiles` per request), `requireRecentSignIn` (≤ 900 s from `amr`, never `token_refresh`), console idle 15 min / absolute 8 h, browser-config guard (`sb_publishable_` only).
- [examples/03-browser-auth-flows.mjs](examples/03-browser-auth-flows.mjs) + test: sign up, sign in, Google, sign out, forgot password and new password against an injected client; generic error messages that don't reveal whether an account exists.

## How examples were verified (2026-12-12, Node 22.23.5, PostgreSQL 16.15)
- **01:** `PGHOST=<socket dir> PGUSER=postgres bash examples/01-run-tests.sh` on a throwaway local PostgreSQL 16.15 cluster (no Supabase CLI or Docker here) → **35 SQL checks passed** and the concurrency check passed (12 parallel claims for one user → exactly 3 allowed, 3 rows). The shim imitates Supabase's roles and `auth.uid()`; re-run against `supabase start` or a staging project before launch.
- **02:** `node --test examples/02-function-auth-checks.test.mjs` → **18 passed, 0 failed** (fake `getClaims` and profile reader).
- **03:** `node --test examples/03-browser-auth-flows.test.mjs` → **10 passed, 0 failed** (fake client).
- Not verified here (needs a real project): the `amr` contents after a token refresh, Google sign-in end to end, the exact `weak_password` error code, and the supabase-js default `flowType`.
