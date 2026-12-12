---
name: supabase-auth
description: "Supabase Auth for LumenAI: email and password sign-up, sign-in, sign-out and password reset, Continue with Google, redirect URLs, publishable vs secret keys, and verifying access tokens, roles and recent sign-in in Netlify Functions. Use when touching sign-in, sessions, the Agents page gate or any function's auth check."
user-invocable: false
---
# Supabase Auth

Decisions: D-40 (console via Supabase + `super_admin`, Approve needs a sign-in within 15 minutes), D-41 (secret names), D-43 (auth methods, `profiles`, `diagnostic_runs`), D-47 (owner). Design: `docs/08-auth-and-roles.md`. Reference code and tests: `knowledge/supabase-auth-engineer/examples/`.

- **Browser:** only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`). Never a secret key (`sb_secret_...`) or a legacy `eyJ...` key; a build check refuses anything else. Client: `createClient(url, publishableKey, { auth: { flowType: 'pkce', detectSessionInUrl: true } })`.
- **Flows on `/signin`:** `signUp({ email, password, options: { emailRedirectTo } })` with email confirmation on; `signInWithPassword`; `signOut({ scope: 'local' })`; `resetPasswordForEmail(email, { redirectTo })` then `updateUser({ password })`; `signInWithOAuth({ provider: 'google', options: { redirectTo } })`. Messages never reveal whether an account exists.
- **Redirect URLs:** exact production URLs plus localhost for development. No deploy-preview wildcards (previews get no production secrets). Google's Authorized redirect URI is `https://<project-ref>.supabase.co/auth/v1/callback`; the Google client secret lives only in the Supabase dashboard.
- **Every function, every request:** `Authorization: Bearer <access token>` → `supabase.auth.getClaims(token)` → require `role === 'authenticated'`, `aud === 'authenticated'`, `is_anonymous !== true`, `exp` in the future, UUID `sub`. The user ID comes from `sub` only. Anonymous sign-ins stay off in the dashboard.
- **Console:** then read `profiles.role` with the caller's own token (RLS returns only their row) and require `super_admin`. Never trust a role from `user_metadata`, a request body or a token claim.
- **Approve:** newest `amr` entry with method `password`, `oauth`, `otp`, `magiclink` or `recovery` at most 900 s old; else `401 {"error":{"code":"reauth_required"}}`. Console sessions: 15 min idle (last seen in Blobs by `session_id`) and 8 h absolute. Supabase's own time-box and inactivity settings need a Pro plan.
- **Signing keys:** move the project to an asymmetric key (ES256) so `getClaims` verifies locally against JWKS. Disable the legacy `anon`/`service_role` keys once the new keys work.
- **Secret key:** `SUPABASE_SECRET_KEY` only in Netlify Function env vars (production context), used only by `netlify/functions/_lib/runs-ledger.ts` to call the three run-ledger functions.
- Every change is reviewed by the security-engineer (D-47). Verify on a real project before launch: `amr` after a refresh, Google end to end, error codes.
