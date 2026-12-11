---
name: netlify-platform-ops
description: "Netlify project operations on the Free plan: netlify.toml, builds, deploy previews, env vars and secrets, Supabase Auth settings, headers, usage credits. Use when configuring the site, deploys or environment."
user-invocable: false
---
# Netlify platform ops

- **Free plan (D-13).** Constraints: 2 rate-limit rules; no env var scopes (no "Functions" scope; everything is visible to builds and functions); no function memory or region settings; no site-wide password protection; usage is metered in monthly credits. Production deploys cost 15 credits each of 300 a month, and at 0 every project on the account pauses. Watch usage and warn the owner before the limit.
- Set our own `ANTHROPIC_API_KEY`, or Netlify's AI Gateway may bill model use in credits.
- `netlify.toml`: `[build] command`, `publish = "site"`, `functions = "netlify/functions"`, `[functions] node_bundler = "esbuild"`, `included_files = ["crew/**", "data/**"]`.
- Deploys: every push to `main` builds production (the Agent Console's Approve relies on this, D-12), except that `ignore = "bash ./scripts/netlify-ignore.sh"` skips the build (exit 0) when every changed path is under `docs/`, `knowledge/`, `.claude/` or `crew/`, and builds (exit 1) when `CACHED_COMMIT_REF` is empty or unknown (D-17). About 20 deploying Approves a month fit. Trade-off: `crew/` and `.claude/agents/` changes go live with the next real deploy or a manual "Trigger deploy". Deploy previews for PRs (the monthly wage-snapshot PR, D-05).
- Env vars (UI/CLI, mark secrets "Contains secret values"): `ANTHROPIC_API_KEY`, `GITHUB_TOKEN_CONSOLE`, `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, `CONSOLE_ENABLED`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `USER_DAILY_RUNS=3`, `GLOBAL_DAILY_RUNS=30`, `MONTHLY_RUN_CAP=600`, `MONTHLY_SPEND_CAP_USD=168`, `DAILY_CAP_USD=10` (D-20).
- Netlify secret scanning fails the build if a secret value appears in the output: keep it on.
- `site/_headers`: `sw.js` no-cache, manifest `application/manifest+json`, long cache for hashed assets, `no-store` on `/console*`, CSP with `connect-src 'self' https://YOUR-PROJECT-REF.supabase.co wss://YOUR-PROJECT-REF.supabase.co` (D-18; the owner replaces the placeholder at deploy).
- Supabase Auth: set the Site URL and redirect URLs to the production and preview domains; turn on asymmetric JWT signing keys; prevent the free-project pause (D-07).
