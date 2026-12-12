# Verifying Supabase JWTs server-side
Source: https://supabase.com/docs/reference/javascript/auth-getclaims , https://supabase.com/docs/guides/auth/jwts , https://supabase.com/docs/guides/auth/signing-keys
Retrieved: 2026-12-11

## getClaims (supabase-js reference)
- `supabase.auth.getClaims(jwt?, options)` returns the verified claims, header and signature of an access token.
- With **asymmetric signing keys** (ECC/RSA) it verifies locally with WebCrypto against the project JWKS at `https://<project-id>.supabase.co/auth/v1/.well-known/jwks.json`, which is cached. In ephemeral environments (serverless) each new invocation may still need one network request for the JWKS.
- With a **symmetric secret** (legacy HS256), it always calls the Auth server (like `getUser()`) to validate the token.
- If the current session's token is about to expire, it refreshes first.
- The reference says `getSession()` is low-level and that user data from insecure storage (cookies, request headers) must not be trusted without verification; `getUser()` always calls the Auth server and is authentic.

## JWT facts (JWTs guide)
- Claims include `iss` (`https://<project_id>.supabase.co/auth/v1`), `sub` (user id), `exp`, `role`, and the header carries `alg` (HS256, ES256 or RS256) and `kid`.
- The JWKS is empty if the project does not use asymmetric keys.
- Caching: the JWKS endpoint is edge-cached for 10 minutes and client libraries may cache up to another 10 minutes. Supabase describes the overall multi-level cache as cleared roughly every 20 minutes, so key changes take up to ~20 min to reach app backends.
- Manual verification example in the guide uses `jose`: `createRemoteJWKSet(new URL(".../auth/v1/.well-known/jwks.json"))` then `jwtVerify(token, JWKS, { issuer })`.
- For HS256 projects Supabase recommends verifying by calling `GET /auth/v1/user` with the `apikey` header and `Authorization: Bearer <token>`, and strongly advises against verifying with the shared secret yourself.

## Signing keys (signing keys guide)
- Projects either use the legacy JWT secret or the newer signing-keys system. **ES256 is recommended** (RS256 supported; HS256 not recommended; EdDSA listed as coming).
- Key states: standby -> in use -> previously used -> revoked. Changes are reversible except deletion.
- Migration: "Migrate JWT secret" (imports the legacy secret as a key), then "Rotate keys" to make an asymmetric key current.
- After creating a standby key, wait at least 20 minutes (cache) before rotating. Before revoking the legacy secret, wait for the access-token expiry plus 15 minutes.
- Rotate at least yearly; private keys are not extractable from Supabase.
- `getClaims` is intended only for Supabase-issued JWTs.

## Function sketch (not run here; needs a real project)
```js
import { createClient } from "@supabase/supabase-js";
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } });
export async function requireUser(req) {
  const m = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const { data, error } = await supabase.auth.getClaims(m[1]);
  if (error || !data?.claims?.sub) return null;   // fail closed
  return { userId: data.claims.sub };
}
```
(The sketch's regex and options are our choices; check the current supabase-js version before use.)

## What this means for LumenAI
- D-07 is consistent with the docs: use `getClaims(token)` in each function, take the user id from `sub`, env vars `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`.
- **Make sure the Supabase project uses an asymmetric (ES256) key.** If it stays on the legacy HS256 secret, every `getClaims` call becomes a network round-trip to Supabase Auth, adding latency to each function call (and Netlify bills compute by duration).
- Netlify functions are ephemeral, so expect a JWKS fetch on cold starts; create the Supabase client at module scope so warm invocations reuse the cache.
- Revocation lag: because of the ~20 min JWKS caching, revoking a compromised signing key does not take effect instantly in our functions. For an emergency, combine key revocation with the app-level kill switch (stop `/api/diagnostic/start`).
- Do not send the access token in a query string (it lands in logs); use the `Authorization` header.
- The publishable key is public and safe in the browser. Superseded by D-43 (2026-12-12): a server-only `SUPABASE_SECRET_KEY` now exists, used only by `netlify/functions/_lib/runs-ledger.ts` to call the three `service_role`-only run-ledger functions; it never reaches the browser.
