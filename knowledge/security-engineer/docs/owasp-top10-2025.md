# OWASP Top 10:2025 (web applications)
Source: https://owasp.org/Top10/2025/ , https://top10.owasp.org/2025/0x00_2025-Introduction/ , https://top10.owasp.org/2025/A01_2025-Broken_Access_Control/
Retrieved: 2026-12-11

## The 2025 list
| Rank | Category | Note |
|---|---|---|
| A01 | Broken Access Control | still #1 |
| A02 | Security Misconfiguration | |
| A03 | Software Supply Chain Failures | new / broadened category |
| A04 | Cryptographic Failures | |
| A05 | Injection | |
| A06 | Insecure Design | |
| A07 | Authentication Failures | |
| A08 | Software or Data Integrity Failures | |
| A09 | Security Logging and Alerting Failures | |
| A10 | Mishandling of Exceptional Conditions | new |

The introduction says the 2025 edition tries to name **root causes** rather than symptoms, which is why categories such as "Mishandling of Exceptional Conditions" appear.

## A01 Broken Access Control (the one that matters most here)
Key points from the A01 page (paraphrased):
- Deny by default, except for public resources.
- Enforce access control in trusted server-side code; client-side checks are not controls.
- Typical failures: changing an identifier to reach another user's record (IDOR) and forced browsing to pages or APIs that were only "hidden", not protected.
- (Only the page summary was captured for this note; read the full A01 page for its complete prevention list before relying on further details.)

## How each category maps onto LumenAI
| Category | LumenAI surface | Control |
|---|---|---|
| A01 | `/api/diagnostic/*` keyed by user; `/api/console/*` owner-only | user id only from verified JWT `sub` (D-07), never from the request body; console checks owner session on every call |
| A02 | `netlify.toml`, `_headers`, function responses | security headers (see `content-security-policy.md`), generic errors, no debug output in production |
| A03 | npm deps, GitHub Actions | lockfile in repo, pinned actions, Dependabot / review; console deny-list blocks `package.json` and lockfiles (D-12) |
| A04 | cookies, tokens | HTTPS only (Netlify), Secure cookies, Supabase asymmetric keys |
| A05 | prompt building, Blobs keys, GitHub paths | allow-list validation, never build Blobs keys or file paths from raw input |
| A06 | console commits straight to `main` (D-12) | design-level guard: path deny-list, file count/size caps, kill switch |
| A07 | Supabase sign-in, console access | Supabase Auth (not Netlify Identity), rate-limit `/api/console/chat` (D-13, D-40); console = Supabase sign-in + `super_admin` role, Approve needs a sign-in within 15 min (D-40) |
| A08 | wage snapshot, console commits | snapshot schema validation at build; commits only via validated tree with mode 100644 |
| A09 | audit log in Blobs | log every console commit and quota refusal (no description text, no tokens) |
| A10 | quota counter, Claude timeouts | fail closed: if Blobs or the quota check errors, refuse the run instead of allowing it |

## What this means for LumenAI
- A01 and A10 together give the most important rule for the quota code: **if any check throws, deny**. A quota counter that "allows on error" turns a Blobs outage into unlimited Claude spend.
- A06 is where D-12 (Approve commits straight to `main`) sits. Because there is no PR review step, the deny-list, caps and owner approval are the whole design-level control - treat changes to them as security changes.
- A03 is partly enforced by the console deny-list: the console can never edit `package.json`, lockfiles, `netlify/**`, `scripts/**` or `.github/**`.
- Supabase Auth replaces Netlify Identity (D-07); A07 controls are therefore Supabase settings plus our own rate limit on the console login.
