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

## LumenAI secret inventory
| Secret | Where it lives | Scope | Rotation |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | Netlify env var (UI, marked secret) | functions only | on exposure; workspace spend limit in Anthropic Console |
| `GITHUB_TOKEN_CONSOLE` | Netlify env var (UI, secret) | fine-grained PAT, this repo, Contents R/W + Metadata R (D-14) | expiry <= 90 days |
| Console owner password hash / session secret | Netlify env var (UI, secret) | console login | on exposure |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | env var; also shipped to the browser | public by design | n/a (not secrets) |
| BLS | none - BLS API v1 needs no key | | |

## What this means for LumenAI
- Netlify env vars are the only practical store on the Free plan; accept the env-var risk and reduce it: never log `process.env`, never echo config in errors, never pass env to child processes, and never put a secret in `netlify.toml` (it is committed, and toml env vars are not visible to functions anyway).
- Env var **scopes are Pro/Enterprise only** (see netlify-engineer `environment-variables.md`). On Free every variable is available to builds as well as functions, so build plugins and build scripts can read `ANTHROPIC_API_KEY`. That is a reason to keep the build simple and the console deny-list on `scripts/**`, `package.json` and `netlify.toml`. Docs 04 and 06 mention a "Functions scope", which is not available on the Free plan (D-13 already says "no env scopes").
- Mark values "Contains secret values" in the Netlify UI so they are masked and covered by Netlify secret scanning (D-13).
- The PAT expiry (<= 90 days) is the rotation schedule: put the date in the ops checklist; when it expires, console commits fail closed, which is acceptable.
- On suspected leak of the GitHub token: revoke it on GitHub first, then create a new one, then update Netlify and redeploy (env changes need a redeploy), then review the repo commit log and the console audit log.
- The kill switch (console disabled flag) should not need a secret to flip.
