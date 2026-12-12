# Sessions, cookies and JWT handling
Source: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html , https://cheatsheetseries.owasp.org/cheatsheets/JSON_Web_Token_for_Java_Cheat_Sheet.html
Retrieved: 2026-12-11

(The JWT cheat sheet URL now serves as the general "JSON Web Token Cheat Sheet"; its content is language-neutral.)

## Session identifiers and cookies (Session Management cheat sheet)
- Session IDs need at least 64 bits of entropy from a CSPRNG and must carry no meaning.
- Cookie attributes: `Secure`, `HttpOnly`, `SameSite` (Strict for sensitive apps; still use CSRF defenses as defense in depth), `Path=/`, and **no `Domain` attribute** so the cookie stays host-only.
- The `__Host-` prefix is recommended: the browser only accepts it with `Secure`, `Path=/` and no `Domain`. Example from the page: `Set-Cookie: __Host-SessionID=<value>; Secure; HttpOnly; SameSite=Strict; Path=/`.
- Renew the session ID on any privilege change, especially login.
- Timeouts must be enforced **server-side**: idle timeout (the page suggests 2-5 minutes for high-value apps, 15-30 minutes for low-risk ones) and an absolute timeout (it suggests 4-8 hours for an office-day session).
- The page cites NIST SP 800-63B-4: at AAL2, reauthenticate at least every 24 hours and after at most 1 hour of inactivity.
- On logout, invalidate the session on the server, not just by deleting the cookie.

## JWT pitfalls (JWT cheat sheet)
- Validate standard claims: `exp`, `nbf`, `iss`, `aud`, and use `sub` as the identity.
- Reject `alg: none` and pin the expected algorithm(s); otherwise an attacker can choose the algorithm (key/algorithm confusion, e.g. RS256 public key used as an HS256 secret).
- Do not trust key material referenced from the token header (`jwk`, `jku`, `x5u`, `x5c`). Get keys out of band from a JWKS URL you configured, and treat `kid` as a lookup key only (validate it; never use it in a file path or query).
- Watch for issuer/audience confusion (a token from another service accepted by yours) and token-type confusion (e.g. an ID token or refresh token used as an access token).
- JWTs are hard to revoke before `exp`; keep them short-lived or maintain a deny-list for logout/compromise.
- A signed JWT is readable by anyone; never put secrets in claims.

## Two auth systems in LumenAI
| | Public users | Console owner |
|---|---|---|
| Mechanism | Supabase Auth JWT (D-07) | own session cookie set by `/api/console/login` |
| Verification | `getClaims()` server-side on every function call | server-side lookup of session record in Blobs |
| Identity | `sub` claim | single owner |
| Rate limit | `/api/diagnostic/start` rule | `/api/console/login` rule (D-13) |

## What this means for LumenAI
- The console cookie in `docs/05-agent-console.md` (`HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`, 30-min idle) matches the cheat sheet: 8 h absolute is at the top of the 4-8 h range; 30 min idle is at the low-risk end, while the cheat sheet suggests 2-5 min for high-value apps. Because console Approve commits straight to `main` (D-12), consider a shorter idle timeout (e.g. 10-15 min) or re-entering the password on Approve. Recommend adding the `__Host-` prefix (`__Host-lumen_console=...`).
- Store a random session id (32 bytes from `crypto.randomBytes`) in the cookie and keep `{ createdAt, lastSeenAt }` in Blobs; check both timeouts on every request; delete the record on logout.
- Because the cookie is `SameSite=Strict` and all console mutations are `POST` with JSON bodies, also check the `Origin` header equals the site URL as cheap CSRF defense in depth.
- For Supabase JWTs, never hand-roll verification with the legacy shared secret; use `getClaims()` (or `jose` with the project JWKS), which pins issuer and keys. See `supabase-jwt-verification.md`.
- Never accept a user id from the request body or query string - only `claims.sub`.

## Update 2026-12-12 (D-40, D-48)
The console's own session cookie and `/api/console/login` are gone. Console requests carry the Supabase access token like every other function call; the server additionally requires `profiles.role = 'super_admin'`, a sign-in (`amr` timestamp) within 15 minutes for Approve, a 15-minute idle timeout (last-seen time in Blobs per `session_id`) and an 8-hour absolute limit. Because the token travels in an `Authorization` header (never an ambient cookie), CSRF is reduced to the `Origin` check plus `Content-Type: application/json`, which stay mandatory. The second Free-plan rate-limit rule moves to `/api/console/chat`. The table above is kept for history.
