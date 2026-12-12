# Secrets management
Source: https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html
Retrieved: 2026-12-11

## Core practices (paraphrased from the cheat sheet)
- **Least privilege**: each secret grants only what its consumer needs; separate secrets per environment and purpose.
- **Automate** creation, rotation and revocation where possible; humans copying secrets around is a leak path.
- **Create secrets with a CSPRNG**, with enough length and entropy.
- **Rotation**: rotate regularly and immediately after suspected exposure; design apps to tolerate rotation (e.g. two valid keys during the switch).
- **Expiration / revocation**: prefer short-lived credentials; know how to revoke each one quickly.
- **Environment variables**: the cheat sheet warns they are convenient but can leak - visible to processes that can read the environment, inherited by child processes, captured in crash dumps or logs. Where feasible prefer a secrets manager or injected files; where env vars are used, minimize who/what can read them.
- **Auditing**: record who created, read, rotated or revoked a secret and when.
- **Detection**: scan for secrets before commit (pre-commit hooks) and in CI; use more than one tool because each misses different patterns.
- **Incident response order**: revoke -> rotate -> delete from where it leaked -> log what happened (who had access, when it was last used, when it was last rotated).

## LumenAI secret inventory (D-41, D-43; updated 2026-12-12)
| Secret | Where it lives | Scope | Rotation |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | Netlify env var (UI, marked secret, production context) | diagnostics only; its own Anthropic workspace, spend limit just above $20/month (D-42) | on exposure |
| `ANTHROPIC_API_KEY_CONSOLE` | Netlify env var (UI, secret, production) | console chat only; separate workspace, limit just above $10/month (D-42) | on exposure |
| `GITHUB_TOKEN` | Netlify env var (UI, secret, production) | fine-grained PAT, this repo only, Contents R/W + Metadata R (D-14) | expiry <= 90 days |
| `SUPABASE_SECRET_KEY` (`sb_secret_...`) | Netlify env var (UI, secret, production) | bypasses RLS; used only by `_lib/runs-ledger.ts` to call three `service_role`-only database functions (D-43) | on exposure; rotate in Supabase Settings > API Keys |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | env var; also shipped to the browser | public by design | n/a (not secrets) |
| BLS | none - BLS API v1 needs no key | | |

The console password hash, pepper and session secret are gone (D-40): the console uses Supabase sign-in plus the `super_admin` role.

## What this means for LumenAI
- Netlify env vars are the only practical store on the Free plan; accept the env-var risk and reduce it: never log `process.env`, never echo config in errors, never pass env to child processes, and never put a secret in `netlify.toml` (it is committed, and toml env vars are not visible to functions anyway).
- Env var **scopes are Pro/Enterprise only** (see netlify-engineer `environment-variables.md`). On Free every variable is available to builds as well as functions, so build plugins and build scripts can read `ANTHROPIC_API_KEY`. That is a reason to keep the build simple and the console deny-list on `scripts/**`, `package.json` and `netlify.toml`. Docs 04 and 06 used to mention a "Functions scope", which is not available on the Free plan (resolved by D-48). Because every env var is visible to the build, D-34 keeps tests and other console-editable code out of the Netlify build.
- Mark values "Contains secret values" in the Netlify UI so they are masked and covered by Netlify secret scanning (D-13).
- The PAT expiry (<= 90 days) is the rotation schedule: put the date in the ops checklist; when it expires, console commits fail closed, which is acceptable.
- Never let the Claude client follow `ANTHROPIC_BASE_URL`: set `baseURL` explicitly and refuse to start if that variable exists (D-42), so a key is never sent to another host.
- On suspected leak of the GitHub token: revoke it on GitHub first, then create a new one, then update Netlify and redeploy (env changes need a redeploy), then review the repo commit log and the console audit log.
- The kill switch (console disabled flag) should not need a secret to flip.
