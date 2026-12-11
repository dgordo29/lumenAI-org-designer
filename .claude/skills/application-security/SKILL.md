---
name: application-security
description: "Application security for LumenAI: threat model, OWASP Top 10 and LLM Top 10, auth, sessions, CSRF, CSP, input limits. Use when designing, building or reviewing anything that handles auth, input or secrets."
user-invocable: false
---
# Application security

Sources: `docs/05-agent-console.md` (threat model), `docs/06-access-and-cost-control.md`.

- Public diagnostic: Supabase JWT verified server-side on every call (`getClaims`); user ID from `sub` only; `Origin` check on POSTs; input cap of 6,000 characters; quota charged at `/start`.
- Agent Console:
  - Single admin password stored only as an Argon2id hash (or scrypt) in `CONSOLE_PASSWORD_HASH`, compared in constant time.
  - Session: HMAC-signed `__Host-` cookie, `HttpOnly`, `Secure`, `SameSite=Strict`, 8 h maximum, 30 min idle.
  - CSRF: Origin check plus a custom header.
  - Login rate limit (Netlify rule) and lockout counter in Blobs.
  - `CONSOLE_ENABLED` kill switch.
- CSP: `default-src 'self'`; `connect-src 'self' https://YOUR-PROJECT-REF.supabase.co wss://YOUR-PROJECT-REF.supabase.co` (D-18; placeholder in `site/_headers`, replaced by the owner at deploy); no inline scripts; `frame-ancestors 'none'`. `_headers` doesn't apply to function responses, so functions set their own headers.
- Render model output as text or sanitized Markdown, never as raw HTML.
- OWASP LLM Top 10: prompt injection, insecure output handling, excessive agency (crew agents have no tools; console agents can only propose changes), sensitive data disclosure.
- The security-engineer can block any release. Every finding gets severity, a fix and a test.
