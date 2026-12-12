# security-engineer knowledge

Reference notes and runnable examples for the security-engineer agent (`.claude/agents/security-engineer.md`). Notes are fetched from official sources on 2026-12-11; each ends with "What this means for LumenAI". `docs/decisions.md` wins over anything here.

## docs/
- `docs/owasp-llm-top10-2025.md` - OWASP LLM Top 10 2025; LLM01 prompt injection, LLM02 disclosure, LLM06 excessive agency, LLM10 unbounded consumption (Denial of Wallet) mapped to quotas and the console.
- `docs/owasp-top10-2025.md` - OWASP Top 10:2025 list, A01 Broken Access Control, and a category-by-surface table for LumenAI (fail-closed quota checks).
- `docs/content-security-policy.md` - CSP and HTTP security header recommendations; docs 03/04/06's `connect-src 'self'` would block Supabase Auth, resolved by D-18 (`https:` + `wss:` Supabase origin placeholder in `site/_headers`).
- `docs/secrets-management.md` - OWASP secrets practices, LumenAI secret inventory, Free-plan env-var limits, leak response order.
- `docs/input-validation.md` - allow-list validation, size-before-parse, NFC, Host header distrust; suggested limits per endpoint.
- `docs/sessions-and-jwt.md` - cookie attributes, `__Host-` prefix, idle/absolute timeouts, JWT pitfalls; review of the console cookie in docs/05.
- `docs/github-fine-grained-pat.md` - fine-grained PAT creation, repo selection, expiry, org policies, and the exact permission each Git Data API call needs (D-14).
- `docs/supabase-jwt-verification.md` - `getClaims()`, JWKS caching, asymmetric signing keys and rotation (D-07).

## examples/
- `examples/01-path-guard.mjs` + `01-path-guard.test.mjs` - allow/deny checker for console commits: normalization, `..`, absolute paths, backslashes, encoding, look-alike Unicode, case tricks, symlink/submodule modes, caps; deny wins; D-22 secret-file rules by path and name, not words; D-31/D-32 round-three rules (enforcing code, `site/console/`, `site/sw.js`, `site/manifest.webmanifest`, tool config files) and `checkFrontmatterUnchanged` (agent and skill files: body-only edits).
- `examples/02-security-headers.toml` + `02-verify-headers.mjs` - netlify.toml `[[headers]]` with CSP and security headers explained line by line, plus a headless-Chromium check of what the CSP blocks.
- `examples/03-prompt-injection-cases.mjs` + `03-prompt-injection-cases.test.mjs` - 12 realistic injected business descriptions with expected handling, an input gate and a deterministic output validator.

## How examples were verified
- 01: `node --test 01-path-guard.test.mjs` -> 69 passed, 0 failed (Node v22.23.5), 2026-12-11, re-run after implementing the D-22 secret-file deny rules (env, key/cert, token/credential files, Netlify config and `.netlify/`); tests assert `.claude/skills/design-tokens/SKILL.md` and `.claude/skills/secrets-least-privilege/SKILL.md` are allowed.
- 01 (round three): `node --test 01-path-guard.test.mjs` -> 97 passed, 0 failed (Node v22.23.5), 2026-12-12. `src/lib/economics.ts` is now **denied** (D-31), new tests cover D-32 and frontmatter-unchanged checks.
- 01 (W3-03): `node --test 01-path-guard.test.mjs` -> 99 passed, 0 failed, 2026-12-12, after adding `src/web/console*` and `src/web/lib/console/` denies.
- 03: re-run 2026-12-12 with the D-48 limits (80-6,000 chars): 17 passed.
- 02: `NODE_PATH=<scratch>/node_modules:<global>/node_modules node 02-verify-headers.mjs` -> TOML parsed with smol-toml; Playwright 1.63 + Chromium served a test page locally with the `/*` headers: 12/12 checks passed (same-origin script runs; inline script, inline handler, cross-origin script, framing, and unlisted `connect-src` fetch and websocket blocked; Supabase `https:` and `wss:` origins allowed; both D-18 placeholders present), 2026-12-11, re-run for D-18. Negative control: removing the `wss:` origin fails 2 checks. Not tested on a real Netlify deploy; packages live only in the scratch dir.
- 03: `node --test 03-prompt-injection-cases.test.mjs` -> 17 passed, 0 failed, 2026-12-11. Validator and case set only: no live Claude call (no API key in this environment); the cases are meant for the budgeted eval suite.
