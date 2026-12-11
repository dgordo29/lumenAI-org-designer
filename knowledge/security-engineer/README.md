# security-engineer knowledge

Reference notes and runnable examples for the security-engineer agent (`.claude/agents/security-engineer.md`). Notes are fetched from official sources on 2026-12-11; each ends with "What this means for LumenAI". `docs/decisions.md` wins over anything here.

## docs/
- `docs/owasp-llm-top10-2025.md` - OWASP LLM Top 10 2025; LLM01 prompt injection, LLM02 disclosure, LLM06 excessive agency, LLM10 unbounded consumption (Denial of Wallet) mapped to quotas and the console.
- `docs/owasp-top10-2025.md` - OWASP Top 10:2025 list, A01 Broken Access Control, and a category-by-surface table for LumenAI (fail-closed quota checks).
- `docs/content-security-policy.md` - CSP and HTTP security header recommendations; flags that docs 03/04/06 `connect-src 'self'` would block Supabase Auth.
- `docs/secrets-management.md` - OWASP secrets practices, LumenAI secret inventory, Free-plan env-var limits, leak response order.
- `docs/input-validation.md` - allow-list validation, size-before-parse, NFC, Host header distrust; suggested limits per endpoint.
- `docs/sessions-and-jwt.md` - cookie attributes, `__Host-` prefix, idle/absolute timeouts, JWT pitfalls; review of the console cookie in docs/05.
- `docs/github-fine-grained-pat.md` - fine-grained PAT creation, repo selection, expiry, org policies, and the exact permission each Git Data API call needs (D-14).
- `docs/supabase-jwt-verification.md` - `getClaims()`, JWKS caching, asymmetric signing keys and rotation (D-07).

## examples/
- `examples/01-path-guard.mjs` + `01-path-guard.test.mjs` - allow/deny checker for console commits: normalization, `..`, absolute paths, backslashes, encoding, look-alike Unicode, case tricks, symlink/submodule modes, caps; deny wins.
- `examples/02-security-headers.toml` + `02-verify-headers.mjs` - netlify.toml `[[headers]]` with CSP and security headers explained line by line, plus a headless-Chromium check of what the CSP blocks.
- `examples/03-prompt-injection-cases.mjs` + `03-prompt-injection-cases.test.mjs` - 12 realistic injected business descriptions with expected handling, an input gate and a deterministic output validator.

## How examples were verified
- 01: `node --test 01-path-guard.test.mjs` -> 48 passed, 0 failed (Node v22.23.5), 2026-12-11.
- 02: `NODE_PATH=<scratch>/node_modules:<global>/node_modules node 02-verify-headers.mjs` -> TOML parsed with smol-toml; Playwright 1.63 + Chromium served a test page locally with the `/*` headers: 9/9 checks passed (same-origin script runs; inline script, inline handler, cross-origin script, framing and unlisted `connect-src` blocked; Supabase origin allowed), 2026-12-11. Not tested on a real Netlify deploy; packages live only in the scratch dir.
- 03: `node --test 03-prompt-injection-cases.test.mjs` -> 17 passed, 0 failed, 2026-12-11. Validator and case set only: no live Claude call (no API key in this environment); the cases are meant for the budgeted eval suite.
