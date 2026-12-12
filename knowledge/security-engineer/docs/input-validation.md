# Input validation
Source: https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html
Retrieved: 2026-12-11

## Principles (paraphrased)
- Validate both **syntax** (correct form: type, length, characters) and **semantics** (makes sense in context: a date range where start < end, an id the user owns).
- Prefer **allow-lists** (what is permitted) over deny-lists (what is forbidden); deny-lists are easy to bypass.
- Enforce **size limits before parsing** and limit parser depth/nesting, so oversized or deeply nested JSON cannot exhaust memory or CPU.
- For JSON, use a schema: required fields, types, ranges, and `additionalProperties: false` so unknown fields are rejected.
- Reject invalid input with a clear error instead of trying to "fix" it.
- Unicode: choose a normalization form (e.g. NFC) and apply it consistently before comparing or storing.
- Regular expressions: anchor to the full string, bound the length, and avoid patterns with catastrophic backtracking (ReDoS).
- Treat `Host` and `Forwarded`/`X-Forwarded-*` headers as untrusted; build absolute URLs from configuration.
- Reject CR, LF and NUL in anything that ends up in a header value.
- Decode once, then validate (double decoding lets `%252e` become `.`).
- Client-side validation is for usability only; the server must re-validate.
- Do not log rejected input verbatim (log injection and data leakage).

## Applying it to LumenAI request bodies
| Endpoint | Body | Rules |
|---|---|---|
| `POST /api/diagnostic/start` | `{ description, zip? }` | body <= 16 KB before `JSON.parse`; description string 80-6,000 chars after NFC and trim (D-48); zip `^\d{5}$`; no extra keys |
| `POST /api/diagnostic/step` | `{ runId }` | runId must match server-issued format and belong to the caller (`sub`) |
| `POST /api/console/approve` | proposal id | proposal must exist, belong to the owner session, and pass the path guard again at commit time |
| file paths in console proposals | string | full allow-list normalization in `examples/01-path-guard.mjs` |

(The limits above are suggested values for LumenAI, not OWASP numbers.)

## What this means for LumenAI
- Check `Content-Length` / actual body length before parsing; the Netlify sync function payload limit is 6 MB, far larger than anything LumenAI needs, so set our own small cap.
- Use zod schemas (`.strict()`) at every boundary; the same schemas validate Claude's JSON output, which is also untrusted input (OWASP LLM05 Improper Output Handling).
- The console path guard is the most important validator in the app: allow-list characters, decode nothing, normalize to NFC, compare case-insensitively, and let the deny-list win.
- Never build Blobs keys from raw input: build them only from the verified JWT `sub` (a UUID) and server-computed dates. Netlify's Blobs docs give the same warning.
- Never construct redirect or callback URLs from the request's `Host` header; use the `URL` env var Netlify provides.
- Log the *reason* a request was rejected, not the description text.
