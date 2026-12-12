# Access tokens, claims and `getClaims`

**Sources** (official Supabase docs, read from the docs sources in the supabase/supabase repo because supabase.com does not resolve from this build environment). **Retrieved:** 2026-12-12.
- JWT claims reference: https://supabase.com/docs/guides/auth/jwt-fields (source `apps/docs/content/guides/auth/jwt-fields.mdx`)
- JSON Web Tokens: https://supabase.com/docs/guides/auth/jwts (`.../auth/jwts.mdx`)
- JWT signing keys: https://supabase.com/docs/guides/auth/signing-keys (`.../auth/signing-keys.mdx`)
- Custom access token hook: https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook (`.../auth/auth-hooks/custom-access-token-hook.mdx`)
- Anonymous sign-ins: https://supabase.com/docs/guides/auth/auth-anonymous (`.../auth/auth-anonymous.mdx`)

## Claims we rely on
| Claim | Meaning (docs) | Our check |
|---|---|---|
| `sub` | the user ID (UUID) | the only source of the user ID |
| `role` | `anon`, `authenticated` or `service_role` | must be `authenticated` |
| `aud` | `authenticated` for user tokens, `anon` for anonymous | must be `authenticated` |
| `exp` | expiry, Unix seconds | must be in the future |
| `is_anonymous` | true for anonymous users | must not be `true` |
| `session_id` | unique session ID | key for the console idle timer in Blobs |
| `amr` | list of `{ method, timestamp }` | recent sign-in for Approve |
| `aal` | `aal1` single factor, `aal2` MFA | not required (no MFA decision yet) |

`amr.method` values listed in the docs: `oauth`, `password`, `otp`, `totp`, `recovery`, `invite`, `sso/saml`, `magiclink`, `email/signup`, `email_change`, `token_refresh`, `anonymous`. D-40 counts only `password`, `oauth`, `otp`, `magiclink` and `recovery` as a real sign-in; `token_refresh` never counts. **Not verified on a live project:** that a refreshed token keeps the original sign-in entry and timestamp in `amr`. Test this on the real project before launch (doc 08 open items).

## Verifying tokens
- `supabase.auth.getClaims()` verifies a Supabase-issued JWT. With **asymmetric** signing keys (ES256 or RS256) the public keys are published at `https://<project>.supabase.co/auth/v1/.well-known/jwks.json` and verification is local and fast; with the legacy shared secret, validation is done by the Auth server ("Auth server is in the hot path"). The JWKS endpoint returns no keys if asymmetric keys aren't in use.
- **Recommendation:** switch the project to an asymmetric signing key (ES256) before launch, so each function request doesn't wait on the Auth server.
- A locally verified token stays valid until `exp` even after sign-out. Access tokens are "usually between 5 minutes and 1 hour" (sessions doc). Role removal still takes effect at once because the role is read from `profiles` per request, not from the token (D-43).

## Roles: table read vs access-token hook
- The custom access token hook can add claims before a token is issued; required claims after the hook: `iss`, `aud`, `exp`, `iat`, `sub`, `role`, `aal`, `session_id`, `email`, `phone`, `is_anonymous`.
- **Option not taken:** putting `super_admin` in a hook claim. A claim lives until the token expires, so removing the role wouldn't bite until then, and the hook is one more privileged function. D-43 reads `profiles.role` with the caller's token on every console request instead: one small query, immediate revocation.
- Never read a role from `user_metadata`: users can edit their own user metadata (managing-user-data doc). `app_metadata` is server-set, but we don't use it for roles either.

## Anonymous users
- Anonymous sign-ins create real users with `is_anonymous: true` and the `authenticated` Postgres role, so RLS alone doesn't tell them apart. Keep anonymous sign-ins **off** in the dashboard and reject `is_anonymous === true` in code anyway (example 02).
