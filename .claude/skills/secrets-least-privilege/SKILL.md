---
name: secrets-least-privilege
description: "Secrets handling and least privilege: env-var secrets, token scope and expiry, path allow/deny lists, audit log, kill switch. Use when touching credentials, the console commit path or deploy config."
user-invocable: false
---
# Secrets and least privilege

- Secrets live only in Netlify env vars marked "Contains secret values": `ANTHROPIC_API_KEY`, `GITHUB_TOKEN_CONSOLE`, `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`. On the Free plan scopes aren't available (D-13), so **front-end code must never reference them**, and secret scanning stays on.
- Nothing secret in `site/`, the generated `agents.json`, logs, error messages or the service-worker cache.
- GitHub token (D-14): fine-grained PAT, this repo only, Contents read/write, expiry ≤ 90 days, rotation reminder in the docs. Never Workflows, Administration or Pull requests permissions.
- Console write paths: **allow** `site/**`, `src/**`, `docs/**`, `.claude/agents/**`, `.claude/skills/**`, `crew/**`. **Deny always wins:** `netlify/**`, `netlify.toml`, `scripts/**`, `.github/**`, `package.json`, lockfiles, `.claude/settings*`, any path with `..`, a backslash, a NUL byte, encoded traversal or a leading `/`. Limits: at most 20 files and 200 KB each; UTF-8 text only; mode `100644` only.
- Secret-file deny rules (D-22) apply anywhere, even inside allowed folders, and match paths and file names, never words: `.env` and `.env.*`; `.pem`, `.key`, `.p12`, `.pfx`, `.jks`, `.keystore`; names starting `id_rsa`, `id_ecdsa`, `id_ed25519`; `.npmrc`, `.netrc`, `.pypirc`, `.git-credentials`, `credentials.json`, `token.json`, `tokens.json`, `secrets.json|yml|yaml|toml`, `.secrets`, `*.token`; `netlify.toml`, `_headers`, `_redirects` in any folder; anything under `.netlify/`. No `/secret|credential|token/i` word rule: tests assert `.claude/skills/design-tokens/SKILL.md` and `.claude/skills/secrets-least-privilege/SKILL.md` stay editable and every rule still denies.
- Commits go straight to `main` (D-12), so the deny-list is the safety control. Validate at proposal time and again at approval time with the same function.
- Append-only audit log in Blobs for every login, proposal, approval and commit.
- Anthropic Console: a dedicated workspace and key for this app, with a spend limit.
