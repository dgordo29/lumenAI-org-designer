---
name: netlify-platform-ops
description: "Netlify project operations on the Free plan: netlify.toml, builds, deploy previews, env vars and secrets, Supabase Auth settings, headers, usage credits. Use when configuring the site, deploys or environment."
user-invocable: false
---
# Netlify platform ops

- **Free plan (D-13).** Constraints: 2 rate-limit rules; no env var scopes (no "Functions" scope; everything is visible to builds and functions); no function memory or region settings; no site-wide password protection; usage is metered in monthly credits. Production deploys cost 15 credits each of 300 a month, and at 0 every project on the account pauses. Watch usage and warn the owner before the limit.
- Set our own `ANTHROPIC_API_KEY` and `ANTHROPIC_API_KEY_CONSOLE`, or Netlify's AI Gateway may bill model use in credits; the Claude client refuses to start if `ANTHROPIC_BASE_URL` is set (D-42).
- Build command (D-34): typecheck, manifest generators, `check-function-imports.mjs`, `check-crew-pins.mjs`, bundling. **No tests in the Netlify build**; tests run in GitHub Actions on every push and don't gate deploys.
- `netlify.toml`: `[build] command`, `publish = "site"`, `functions = "netlify/functions"`, `[functions] node_bundler = "esbuild"`, `included_files = ["crew/**", "data/**"]`.
- Deploys: every push to `main` builds production (the Agent Console's Approve relies on this, D-12), except that `ignore = "bash ./scripts/netlify-ignore.sh"` skips the build (exit 0) when every changed path is under `docs/`, `knowledge/`, `.claude/` or `crew/`, and builds (exit 1) when `CACHED_COMMIT_REF` is empty or unknown (D-17). About 20 deploying Approves a month fit. Trade-off: `crew/` and `.claude/agents/` changes go live with the next real deploy or a manual "Trigger deploy". Deploy previews for PRs (the monthly wage-snapshot PR, D-05).
- Env vars (UI/CLI, mark secrets "Contains secret values", production context; D-41, D-42): secrets `ANTHROPIC_API_KEY`, `ANTHROPIC_API_KEY_CONSOLE`, `GITHUB_TOKEN`, `SUPABASE_SECRET_KEY`; public `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`; config `CONSOLE_ENABLED`, `USER_DAILY_RUNS=3`, `GLOBAL_DAILY_RUNS=15`, `DIAG_DAILY_SPEND_CAP_USD=5`, `DIAG_MONTHLY_SPEND_CAP_USD=20`, `CONSOLE_DAILY_SPEND_CAP_USD=3`, `CONSOLE_MONTHLY_SPEND_CAP_USD=10`. Gone: `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, `MONTHLY_RUN_CAP`, `MONTHLY_SPEND_CAP_USD`, `DAILY_CAP_USD`.
- Netlify secret scanning fails the build if a secret value appears in the output: keep it on.
- `site/_headers`: `sw.js` no-cache, manifest `application/manifest+json`, long cache for hashed assets, `no-store` on `/console*`, CSP with `connect-src 'self' https://YOUR-PROJECT-REF.supabase.co wss://YOUR-PROJECT-REF.supabase.co` (D-18; the owner replaces the placeholder at deploy).
- Supabase Auth (D-43): email + password (confirm email on) and Google; set the Site URL and exact production redirect URLs (wildcards only for previews); turn on asymmetric JWT signing keys; leave anonymous sign-ins off; prevent the free-project pause (D-07), which now also stops run counting.
