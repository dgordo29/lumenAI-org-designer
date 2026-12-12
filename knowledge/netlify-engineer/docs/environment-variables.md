# Environment variables
Source: https://docs.netlify.com/build/environment-variables/overview/ , https://docs.netlify.com/build/functions/environment-variables/
Retrieved: 2026-12-11

## How functions see variables
- Functions read variables set in the **Netlify UI, CLI or API** via `process.env`.
- **Variables declared in `netlify.toml` are NOT available to functions** at runtime (they apply to builds). If the same key is in the UI and in `netlify.toml`, the toml value wins for the build.
- Values are captured **at deploy time**: after changing a variable you must redeploy for functions to see it.
- Netlify sets read-only runtime variables for functions, including `URL`, `SITE_NAME` and `SITE_ID`.
- On credit-based plans Netlify can auto-set AI Gateway variables (e.g. `ANTHROPIC_API_KEY` and a base URL) for functions unless you provide your own keys.

## Scopes, contexts, secrets
- **Scopes** (Builds, Functions, Runtime, Post processing) let you restrict where a variable is visible - **Pro and Enterprise only**. On Free, every variable is visible to all scopes.
- **Deploy contexts** (production, deploy previews, branch deploys, local dev) can have different values.
- "Contains secret values" marks a variable as secret: the value is masked in the UI and logs, and Netlify's secret scanning checks build output for it (Secrets Controller).
- Keys: letters, digits and underscores, starting with a letter, up to 255 characters. Values up to 5,000 characters. A combined 4 KB limit only applies to functions running in AWS Lambda compatibility mode.

## LumenAI variable set
| Variable | Secret? | Used by |
|---|---|---|
| `ANTHROPIC_API_KEY` | yes | diagnostic functions only (own key and Anthropic workspace, not the Gateway; D-41) |
| `ANTHROPIC_API_KEY_CONSOLE` | yes | console chat only (own workspace; D-41) |
| `GITHUB_TOKEN` | yes | console commit function (D-14, D-41) |
| `SUPABASE_SECRET_KEY` (`sb_secret_...`) | yes | `_lib/runs-ledger.ts` only: the three `service_role`-only run functions (D-43) |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | no (public) | functions and the browser (D-07) |
| `USER_DAILY_RUNS` (3), `GLOBAL_DAILY_RUNS` (15) | no | run limits (D-42) |
| `DIAG_DAILY_SPEND_CAP_USD` (5), `DIAG_MONTHLY_SPEND_CAP_USD` (20) | no | diagnostics spend ledger (D-42) |
| `CONSOLE_DAILY_SPEND_CAP_USD` (3), `CONSOLE_MONTHLY_SPEND_CAP_USD` (10) | no | console spend ledger (D-42) |
| `CONSOLE_ENABLED` | no | console kill switch |

Removed 2026-12-12: `CONSOLE_PASSWORD_HASH`, `CONSOLE_SESSION_SECRET`/`SESSION_SECRET` (D-40: the console uses Supabase sign-in), `MONTHLY_RUN_CAP`, `MONTHLY_SPEND_CAP_USD` (the 150 here was a stale default; D-42 sets dollar caps), `DAILY_CAP_USD`, `GITHUB_TOKEN_CONSOLE` (renamed `GITHUB_TOKEN`). Set every secret for the **production** deploy context only, so deploy previews never hold them.

## What this means for LumenAI
- Put every runtime value in the **Netlify UI**, never in `netlify.toml` - toml env vars would not reach the functions at all, and toml is committed.
- **Resolved by D-48** (was a contradiction with docs/04 and docs/06, which said to give the Anthropic key a "Functions scope"). Scopes are Pro/Enterprise only; on the Free plan (D-13) the key is also visible to the build. D-13 itself already says "no env scopes", so the decisions file is correct and docs 04/06 should be read as "Pro only". (Round-two brief, 2026-12-11: env-var scopes are not available on Free; D-13's table states it.)
- **AI Gateway risk**: if `ANTHROPIC_API_KEY` is not set (or is removed) on a credit-based plan, the Anthropic SDK can pick up the Gateway variables Netlify injects, and model usage is billed at 180 credits per $1. On Free that is about $1.67 of model usage per 300 credits - enough to pause every project on the team. Always set our own key, and make the function refuse to start a run if `ANTHROPIC_BASE_URL` points anywhere other than the Anthropic API (or is set at all).
- Changing a cap or rotating a key requires a redeploy; on Free each production deploy costs 15 credits (see `free-plan-credits.md`). A "Clear cache and deploy" is a production deploy too.
- Mark all secrets "Contains secret values" so secret scanning can fail a build that leaks them (D-13).
- Never log `process.env` or return it in errors.
