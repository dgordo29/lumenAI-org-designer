---
name: netlify-platform-ops
description: "Netlify project operations on the Free plan: netlify.toml, builds, deploy previews, env vars and secrets, Supabase Auth settings, headers, usage credits. Use when configuring the site, deploys or environment."
user-invocable: false
---
# Netlify platform ops

- **Free plan (D-13).** Constraints: 2 rate-limit rules; no env var scopes; no site-wide password protection; usage is metered in monthly credits. Watch usage and warn the owner before the limit.
- `netlify.toml`: `[build] command`, `publish = "site"`, `functions = "netlify/functions"`, `[functions] node_bundler = "esbuild"`, `included_files = ["crew/**", "data/**"]`.
- Deploys: every push to `main` builds production (the Agent Console's Approve relies on this, D-12). Deploy previews for PRs (the monthly wage-snapshot PR, D-05).
- Env vars (UI/CLI, mark secrets "Contains secret values"): `ANTHROPIC_API_KEY`, `GITHUB_TOKEN_CONSOLE`, `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, `CONSOLE_ENABLED`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `USER_DAILY_RUNS=3`, `GLOBAL_DAILY_RUNS=30`, `MONTHLY_RUN_CAP`, `MONTHLY_SPEND_CAP_USD`.
- Netlify secret scanning fails the build if a secret value appears in the output: keep it on.
- `site/_headers`: `sw.js` no-cache, manifest `application/manifest+json`, long cache for hashed assets, `no-store` on `/console*`, CSP with `connect-src 'self' https://<project>.supabase.co`.
- Supabase Auth: set the Site URL and redirect URLs to the production and preview domains; turn on asymmetric JWT signing keys; prevent the free-project pause (D-07).
