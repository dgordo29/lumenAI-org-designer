# Supabase API keys: publishable vs secret

**Source:** Supabase docs, "Understanding API keys", https://supabase.com/docs/guides/getting-started/api-keys (read from the docs source https://raw.githubusercontent.com/supabase/supabase/master/apps/docs/content/guides/getting-started/api-keys.mdx, because supabase.com does not resolve from this build environment). **Retrieved:** 2026-12-12.

## Facts
- Two kinds of key. **Publishable** (`sb_publishable_...`): "Safe to expose online: web page, mobile or desktop app". It "only reaches what Row Level Security allows". **Secret** (`sb_secret_...`): "Only use in backend components"; "It bypasses Row Level Security, so it must never leave your control".
- Publishable and secret keys are short strings, **not JWTs**. A long key starting `eyJ` is a legacy `anon` or `service_role` key.
- Requests with the publishable key run as Postgres role `anon` (or `authenticated` when a user token is sent); requests with a secret key run as `service_role`. "Policies never apply to a secret key, because `service_role` has the `BYPASSRLS` attribute."
- "A secret key doesn't work in a browser. Supabase matches on the `User-Agent` header and returns HTTP 401 Unauthorized." (A safety net, not a control to rely on.)
- Creating new keys doesn't revoke the legacy `anon`/`service_role` keys; they stay valid until disabled in Settings > API Keys.
- Leaked secret key: rotate it (the page links "Rotate a leaked or compromised API key").
- Env naming in the docs example: a public publishable key variable and `SUPABASE_SECRET_KEY=sb_secret_...` for the server.

## How LumenAI uses this (D-41, D-43)
- Browser: `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY` only. A build check refuses anything but `sb_publishable_` (example 02, `assertBrowserConfig`).
- Netlify Functions: verify user tokens with the publishable key (`getClaims`) and read `profiles` with the caller's own token, so RLS applies.
- `SUPABASE_SECRET_KEY` is used by exactly one module, `netlify/functions/_lib/runs-ledger.ts`, to call `claim_diagnostic_run`, `finish_diagnostic_run` and `refund_diagnostic_run`. Those functions are `execute`-granted only to `service_role` (example 01).
- After the new keys work, **disable the legacy `anon` and `service_role` keys** in the dashboard so there is one secret to protect. (Owner action; listed in doc 08 setup.)
