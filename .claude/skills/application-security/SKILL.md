---
name: application-security
description: "Application security for LumenAI: threat model, OWASP Top 10 and LLM Top 10, auth, sessions, CSRF, CSP, input limits. Use when designing, building or reviewing anything that handles auth, input or secrets."
user-invocable: false
---
# Application security

Sources: `docs/05-agent-console.md` (threat model), `docs/06-access-and-cost-control.md`.

- Every function, every request: Supabase JWT verified server-side (`getClaims`); `role` claim `authenticated` and `is_anonymous` not true; user ID from `sub` only; `Origin` check on POSTs; input cap of 80–6,000 characters; run charged once at `/start` through `diagnostic_runs` (D-43).
- Enforcing code (auth, quotas, spend, Claude client, path guard, schemas, economics, crew pins) lives only in `netlify/functions/_lib/`, out of console reach, with a build-time import check (D-31, D-33).
- Agent Console (D-40): no password of its own.
  - Supabase sign-in plus `profiles.role = 'super_admin'`, read from the table on every request.
  - Approve needs a sign-in within 15 minutes (`amr` timestamp, never `token_refresh`); 15 min idle, 8 h absolute.
  - CSRF: bearer token in a header (no ambient cookie), plus `Origin` and JSON content-type checks.
  - Rate-limit rule on `/api/console/chat`; console spend $3/day, $10/month; `CONSOLE_ENABLED` kill switch; audit log.
- CSP: `default-src 'self'`; `connect-src 'self' https://YOUR-PROJECT-REF.supabase.co wss://YOUR-PROJECT-REF.supabase.co` (D-18; placeholder in `site/_headers`, replaced by the owner at deploy); no inline scripts; `frame-ancestors 'none'`. `_headers` doesn't apply to function responses, so functions set their own headers.
- Render model output as text or sanitized Markdown, never as raw HTML.
- OWASP LLM Top 10: prompt injection, insecure output handling, excessive agency (crew agents have no tools; console agents can only propose changes), sensitive data disclosure.
- The security-engineer can block any release. Every finding gets severity, a fix and a test.
