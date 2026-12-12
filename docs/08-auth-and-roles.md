# 08 — Supabase Auth, roles and run records

> **Owner decisions in [decisions.md](decisions.md) override this doc** wherever they differ. This doc implements D-40, D-41, D-42 and D-43 (2026-12-12).

**Owner:** `supabase-auth-engineer` (Hollis), reviewed by `security-engineer` (Rook) (D-47) · **Status:** design with tested reference examples; nothing applied to a live project · **Researched:** 2026-12-12 · **Notes and tests:** [`knowledge/supabase-auth-engineer/`](../knowledge/supabase-auth-engineer/)

Sources are the official Supabase docs, read from their source files in the supabase/supabase repository because supabase.com doesn't resolve from the build environment. Each note in the knowledge folder gives the supabase.com URL and the source path. The Google sign-in guide could not be fetched; the Google steps below are marked **unverified** until someone reads [the guide](https://supabase.com/docs/guides/auth/social-login/auth-google).

---

## 1. What the owner asked for

| Requirement | Where it's met |
|---|---|
| Email and password: sign up, sign in, sign out, forgot password | §3, `/signin` |
| Continue with Google: `supabase.auth.signInWithOAuth({ provider: 'google' })` | §3.3 |
| `profiles` table, `role` default `user`, people read only their own row and can never change their role | §4.1 |
| `diagnostic_runs` table written only by a Netlify Function, so the run limits hold | §4.2 |
| Only `super_admin` opens the Agents page, chats with agents or clicks Approve | §5.2 |
| Every function checks the access token and the role on every request | §5 |
| The browser has only the project URL and the publishable key | §2 |
| The sample report needs no sign-in | `/sample` and `/sample/report.json` are static (D-15) |

## 2. Keys and env vars (D-41)

| Name | Where | What it is |
|---|---|---|
| `SUPABASE_URL` | browser config + functions | `https://<project-ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | browser config + functions | `sb_publishable_...`; only reaches what RLS allows |
| `SUPABASE_SECRET_KEY` | Netlify Function env var only, production context, "Contains secret values" | `sb_secret_...`; acts as `service_role`, **bypasses RLS**; used only by `_lib/runs-ledger.ts` |

- A build check refuses any browser key that isn't `sb_publishable_` (reference: `assertBrowserConfig` in example 02). Supabase also blocks secret keys from browsers by User-Agent, but that's a safety net, not our control.
- After the new keys work, the owner disables the legacy `anon` and `service_role` JWT keys in Settings > API Keys.
- Switch the project to an **asymmetric JWT signing key (ES256)** so `getClaims` verifies tokens locally against `/auth/v1/.well-known/jwks.json` instead of calling the Auth server on every request.

## 3. Sign-in flows (`/signin`)

Browser client: `createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { flowType: 'pkce', detectSessionInUrl: true } })`. Reference code: `knowledge/supabase-auth-engineer/examples/03-browser-auth-flows.mjs` (10 tests).

### 3.1 Email and password
- **Sign up:** `signUp({ email, password, options: { emailRedirectTo: <site>/signin?confirmed=1 } })`. Email confirmation is **on**. The page always says "Check your email to confirm your account".
- **Sign in:** `signInWithPassword`. Every failure shows one message, so the page can't be used to test which emails have accounts.
- **Sign out:** `signOut({ scope: 'local' })`. The console also offers "Sign out everywhere" (`scope: 'global'`).
- **Forgot password:** `resetPasswordForEmail(email, { redirectTo: <site>/signin/?mode=reset })`, then `updateUser({ password })`. The answer is the same whether or not the account exists (Supabase does the same).
- Password strength and leaked-password settings are configured in the dashboard (Auth > Providers > Email); the owner picks them (open item 4).

### 3.2 Redirect URLs (Auth > URL Configuration)
- Site URL: the production origin. Allowed redirect URLs: the exact production `/signin` URLs above, plus `http://localhost:8888/**` for `netlify dev`.
- **No deploy-preview wildcards.** Previews run without production secrets (doc 07), so they don't need sign-in. This is stricter than the Supabase docs' Netlify suggestion (`https://**--<site>.netlify.app/**`), on purpose.

### 3.3 Continue with Google (unverified details)
1. Google Cloud: OAuth consent screen; OAuth client of type **Web application**; Authorized JavaScript origin = the site origin; Authorized redirect URI = `https://<project-ref>.supabase.co/auth/v1/callback`.
2. Supabase: Auth > Providers > Google, paste the client ID and secret. The Google client secret lives only in the Supabase dashboard, never in Netlify or the repo.
3. App: `signInWithOAuth({ provider: 'google', options: { redirectTo: <site>/signin?mode=callback } })`.

### 3.4 Off
Anonymous sign-ins, phone sign-in and magic links stay **off**. Code rejects anonymous users anyway (§5.1).

## 4. Database (migrations in `supabase/migrations/`; reference example: `examples/01-rls-and-run-ledger.sql`)

**Run order in the SQL Editor** (each file is idempotent; paste them one at a time, in this order; owner applies them, never the Agent Console):
1. `supabase/migrations/20261212120000_profiles.sql`: table, RLS (forced), grants, role-change guard trigger
2. `supabase/migrations/20261212120100_profiles_signup_trigger.sql`: sign-up trigger and back-fill
3. `supabase/migrations/20261212120200_diagnostic_runs.sql`: table, RLS, grants
4. `supabase/migrations/20261212120300_run_ledger_functions.sql`: the three `service_role`-only functions

Then, once you have signed up on the site and confirmed your email, run `supabase/manual/promote-super-admin.sql` (not a migration) to make your account `super_admin`; it takes effect on your next request because functions read `profiles.role` every time. Tests: `supabase/tests/` (59 SQL checks and 15 shell checks: re-run of every file, policy and isolation guards, 12-way and 20-way races, promote script; plain Postgres 16 with a shim, not a real project). The shim runs the migrations as a non-superuser `BYPASSRLS` stand-in for Supabase's `postgres` role and fires the sign-up trigger as `supabase_auth_admin`, matching the role attributes in Supabase's image (`supabase/postgres` repo, `nix/tests/expected/roles.out`, checked 2026-12-12). `force row level security` on both tables relies on `postgres` having `BYPASSRLS` there: without it, sign-ups would fail (shown by a negative control). Each migration stops if its table already has a policy it did not create (policies are OR'ed, so a stray one could expose rows).

Tested on local PostgreSQL 16.15 with a shim for Supabase's roles and `auth.uid()`: **35 SQL checks and a 12-way race passed** (`01-run-tests.sh`). Before launch, re-run on `supabase start` or a staging project; then the owner applies it from `supabase/migrations/`. The Agent Console can never edit migrations (they're outside the allow-list, D-32).

### 4.1 `profiles`
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK → `auth.users(id)` on delete cascade | |
| `role` | text, default `'user'`, check in (`user`, `super_admin`) | changed only in the SQL editor as `postgres` |
| `display_name` | text ≤ 80 | the one column a user may edit |
| `created_at` | timestamptz | |

- RLS on. All default grants revoked from `anon`, `authenticated` and `public`; then `grant select` and the column grant `update (display_name)` to `authenticated`.
- Policies: select own row; update own row (`using` and `with check` on `(select auth.uid()) = id`).
- `update profiles set role = ...` fails with `42501` (no column privilege). No insert or delete for clients.
- A trigger on `auth.users` (`security definer set search_path = ''`) creates the row with role `user` and ignores user metadata, which users can edit.
- `service_role` (the secret key) has **no** grant on `profiles`: the secret key only writes `diagnostic_runs` (D-41), so a leaked key can't promote anyone through PostgREST.
- A `before update` trigger also refuses any role change made as `anon`, `authenticated` or `service_role`, as defense in depth if a table-wide update grant is ever added by mistake.
- **Making the owner `super_admin`** (one time, SQL editor): `supabase/manual/promote-super-admin.sql` (shows the account by email, then updates exactly one row, and only if its email is confirmed).

### 4.2 `diagnostic_runs` (source of truth for run limits, D-43)
| Column | Type | Notes |
|---|---|---|
| `id` | bigint identity PK | |
| `run_id` | text unique | the Blobs run ID; a claim can't be counted twice |
| `user_id` | uuid → `auth.users(id)` | |
| `run_day` | date | America/New_York day (D-11) |
| `status` | `running`, `succeeded`, `failed`, `refunded` | |
| `started_at`, `finished_at` | timestamptz | |

- RLS on; people can **read** their own rows ("2 of 3 runs left today"); clients have no write grants. `service_role` gets only `select, insert, update` (no delete or truncate).
- Writes only through three functions, `security invoker`, `search_path = ''`, `execute` revoked from `public`, `anon` and `authenticated` and granted only to `service_role`:
  - `claim_diagnostic_run(user_id, run_id, user_limit = 3, global_limit = 15)`: refuses (`22023`) a null or negative limit, so an env var that fails to parse can't switch the limits off, and refuses (`55000`) to run above `read committed`; takes `pg_advisory_xact_lock` on the Eastern date, counts the user's non-refunded runs and all runs that day, inserts if both are under the limit, and returns `allowed`, `reason` (`ok`, `user_daily_limit`, `global_daily_limit`), the counts and the day.
  - `finish_diagnostic_run(run_id, 'succeeded' | 'failed')`.
  - `refund_diagnostic_run(run_id)`: only for runs that failed from our error (D-27); idempotent; a succeeded run can't be refunded.
- A refund frees the **user's** slot but not the **global** one, because every API call already counted toward spend (D-27, D-42).
- Retention: rows older than 90 days are deleted by a monthly job (doc 06 privacy table). That job is still to design (open item 5).
- If Supabase is paused or down, `start` refuses new runs with a clear message; sign-in is down then anyway.

### 4.3 What stays in Netlify Blobs
Run state and step outputs, step attempt claims (D-35), the diagnostics and console spend ledgers (D-42), console proposals, console idle times (by `session_id`) and the audit log.

## 5. Checks in every function (`netlify/functions/_lib/auth.ts`, D-31)

Reference code: `examples/02-function-auth-checks.mjs` (18 tests).

### 5.1 Every request
1. Read `Authorization: Bearer <access token>`; else `401 unauthenticated`.
2. `supabase.auth.getClaims(token)` with a server client built from the publishable key (`persistSession: false`, `autoRefreshToken: false`, `detectSessionInUrl: false`).
3. Require `role === 'authenticated'`, `aud === 'authenticated'`, `is_anonymous !== true`, `exp` in the future and a UUID `sub`. The user ID comes **only** from `sub`, never from the request body.

### 5.2 Console functions (`/api/console/*`)
4. Read `profiles.role` with the **caller's own token** (`global.headers.Authorization`), so RLS returns only their row; require `super_admin`, else `403 forbidden`. Read on every request: removing the role works at once, without waiting for the token to expire. A role claim in the token (hook, `app_metadata`, `user_metadata`) is never trusted.
5. Session limits: 15 minutes idle (last-seen time in Blobs, keyed by `session_id`) and 8 hours after sign-in; else `401 session_expired`. Supabase's own time-box and inactivity settings need a Pro plan, so the app enforces these itself.
6. `CONSOLE_ENABLED` kill switch, origin check and audit log stay as in doc 05.

### 5.3 Approve (`/api/console/approve`)
7. The newest `amr` entry whose method is `password`, `oauth`, `otp`, `magiclink` or `recovery` must be at most **900 seconds** old; `token_refresh` never counts. Else `401 {"error":{"code":"reauth_required","message":...}}` and the UI asks the owner to sign in again.

### 5.4 Diagnostic start (`/api/diagnostic/start`)
8. After 5.1, call `claim_diagnostic_run` through `_lib/runs-ledger.ts` with `SUPABASE_SECRET_KEY`. If `allowed` is false, return `429` with the reason and the reset time (midnight America/New_York). Spend caps are checked in Blobs as before (D-42).

### 5.5 Implementation (built 2026-12-12; verified against stand-ins only, no live project)
| File | What it does |
|---|---|
| `netlify/functions/_lib/auth.ts` | `requireUser(req)`, `requireSuperAdmin(req)`, `requireRecentSignIn(claims)`, `checkConsoleSession`, `AuthError` (401 `unauthenticated` / `reauth_required` / `session_expired`, 403 `forbidden`), `authErrorResponse(err)`. Deps (`getClaims`, `readOwnRole`, `nowS`) are injectable for tests. |
| `netlify/functions/_lib/supabase-admin.ts` | `publicClient()`, `clientForUser(token)`, `adminClient()` (secret key, no session persistence, used only by `runs-ledger.ts`). |
| `netlify/functions/_lib/runs-ledger.ts` | `claimRun`, `finishRun`, `refundRun`; limits parsed as plain non-negative integers from `USER_DAILY_RUNS` (default 3) and `GLOBAL_DAILY_RUNS` (default 15), else `bad_config` and no database call. `23505` = `already_claimed`; `22023`, `55000` = `ledger_refused`; any other error or odd answer = refusal. Never throws. The result carries `userRuns`, `globalRuns`, `limits`, `runDay` and `resetsAt` (next America/New_York midnight, DST-safe). |
| `netlify/functions/config.mts` | `GET /api/config` returns `{ supabaseUrl, supabasePublishableKey }` only (refuses a key not starting `sb_publishable_`); `cache-control: public, max-age=300`. |
| `netlify/functions/me.mts` | `GET /api/me` returns `{ id, email, role, runs: { used, limit, remaining, globalLimit, resetsAt } }`; `used` is read with the caller's own token (RLS). |
| `src/web/auth.ts` | Browser wrapper: PKCE client built from `/api/config` (awaits `getSession()` so a `?code=` is exchanged first), `signUp`, `signInWithPassword`, `continueWithGoogle`, `signOut` (local), `requestPasswordReset` (redirect `/signin/?mode=reset`), `setNewPassword`, `onAuthChange`, `getAccessToken`, `authFetch` (adds Bearer; one refresh and retry on 401), `safeNext` (same-origin paths only). Google redirects to `/signin/?next=<path>`. |

- **Role read:** `profiles.role` is read with the **caller's own token** (RLS), not the secret key, because `service_role` has no grant on `profiles` on purpose (§4.1). A missing row, error or any value other than `super_admin` is `403`.
- **Recent sign-in source:** only `amr`. Supabase tokens carry no `auth_time` claim (none appears in the claims notes), so there is no second source; missing or unreadable `amr` fails closed with `reauth_required`. The boundary is inclusive (900 s passes, 901 s fails) with 60 s of clock skew allowed. Fallback if open item 1 fails on a real project: call `reauthenticate()` and require a nonce, then note it on D-40.
- **Routes:** the sign-in page lives at `/signin/` (trailing slash). Modes: `?confirmed=1`, `?mode=reset` (replaces `update-password` in §3.1), `?next=<path>`. Add these exact URLs to Auth > URL Configuration.
- Tests: `tests/unit/auth.test.ts`, `runs-ledger.test.ts`, `web-auth.test.ts` (65 checks, Vitest, mocked claims, RPC and client).

## 6. Threats and controls (for Rook's review)

| Threat | Control | Test |
|---|---|---|
| User makes themselves `super_admin` | no column grant on `role`; trigger ignores metadata; role read from table | SQL checks "cannot change its own role", "metadata ignored" |
| Browser gets the secret key | build check `sb_publishable_` only; secret key only in function env vars | example 02 `assertBrowserConfig` |
| Client writes or forges run rows | no write grants; functions granted only to `service_role` | SQL checks "cannot insert a run row", "cannot call claim" |
| Race past 3 per user | advisory lock + count + insert in one transaction | 12 parallel claims → exactly 3 |
| Leaked `SUPABASE_SECRET_KEY` promotes an account through PostgREST | no `service_role` grant on `profiles`; role-change trigger also blocks `service_role` | SQL checks "service_role cannot change a role" |
| Leaked `SUPABASE_SECRET_KEY` takes over the owner's account through the Auth admin API (reset password, then sign in) | **residual:** the database can't stop this; keep the key only in function env vars, rotate on exposure, consider MFA for the console (open item 7) | none yet |
| Bad limit config switches limits off | `claim_diagnostic_run` refuses null or negative limits | SQL check "a null user limit is refused" |
| Anonymous Supabase user runs diagnostics | anonymous sign-ins off; `is_anonymous` rejected | example 02 |
| Stolen session approves a commit | Approve needs a real sign-in ≤ 900 s; 15 min idle; 8 h absolute | example 02 |
| Removed admin keeps access until token expiry | role read from `profiles` per request | example 02 "role claim ignored" |
| Open redirect after sign-in | exact allow-listed redirect URLs; no preview wildcards | manual check on the dashboard |
| Account enumeration | one sign-in error message; same reset answer | example 03 |

## 7. Open items (verify on a real project before launch)
1. **`amr` after refresh:** confirm that a refreshed access token still carries the original sign-in method and timestamp, and that a refresh adds no newer `password`/`oauth` entry. If it doesn't behave that way, Approve must ask for a fresh sign-in differently (for example `reauthenticate()`), and D-40 needs a note.
2. **Google end to end:** read the Google guide (not fetched here) and test sign-in on the production domain.
3. **Error codes:** confirm the `weak_password` error code and the supabase-js default `flowType`.
4. **Password policy:** minimum length and the leaked-password check are dashboard settings the owner picks.
5. **Retention job:** where the 90-day delete of `diagnostic_runs` runs (a scheduled Netlify Function with the secret key, or `pg_cron` in Supabase).
6. **Shim vs Supabase:** re-run `01-run-tests.sh` against `supabase start` or a staging project.
7. **Secret key and the console (security review 2026-12-12):** anyone holding `SUPABASE_SECRET_KEY` can use the Auth admin API to change the owner's password and sign in, which passes the 15-minute check on Approve. Options for the owner: require Supabase MFA (TOTP, `aal2` claim) for console functions, or accept the risk with the key kept only in function env vars.
