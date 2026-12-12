// 02-function-auth-checks.mjs
// Reference logic for the checks every Netlify Function runs on every request (D-40, D-43).
// NOT app code: the real module is netlify/functions/_lib/auth.ts (D-31). Dependencies are
// injected so this file runs with no npm packages; the comments show the supabase-js calls.
//
// Sources (official docs, read from the supabase/supabase repo docs sources on 2026-12-12; see
// ../docs/): JWT claims and amr methods (auth/jwt-fields), getClaims and JWKS
// (auth/jwts, auth/signing-keys), API keys (getting-started/api-keys), anonymous users
// (auth/auth-anonymous), sessions (auth/sessions).
//
// Verified: `node --test knowledge/supabase-auth-engineer/examples/02-function-auth-checks.test.mjs`
// on Node 22.23.5, 2026-12-12: 18 passed, 0 failed (fake getClaims and profile reader; no live
// Supabase project).

export const RECENT_SIGNIN_MAX_AGE_S = 900;        // Approve: sign-in within 15 minutes (D-40)
export const CONSOLE_IDLE_MS = 15 * 60 * 1000;     // console idle timeout (D-48)
export const CONSOLE_ABSOLUTE_MS = 8 * 60 * 60 * 1000;
// amr methods that mean "the person just proved who they are". token_refresh never counts.
export const RECENT_SIGNIN_METHODS = new Set(['password', 'oauth', 'otp', 'magiclink', 'recovery']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class AuthError extends Error {
  constructor(status, code, message = code) { super(message); this.status = status; this.code = code; }
  /** JSON body in the app's error shape: {"error":{"code","message"}} */
  toBody() { return { error: { code: this.code, message: this.message } }; }
}

/** Reads "Authorization: Bearer <token>". Headers may be a Headers object or a plain object. */
export function bearerToken(headers) {
  const raw = typeof headers?.get === 'function'
    ? headers.get('authorization')
    : Object.entries(headers ?? {}).find(([k]) => k.toLowerCase() === 'authorization')?.[1];
  const m = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(raw ?? '');
  if (!m || m[1].length > 8192) throw new AuthError(401, 'unauthenticated', 'Sign in to continue.');
  return m[1];
}

/**
 * Verifies the access token and returns its claims.
 * getClaims(token) is supabase.auth.getClaims(token) from a server client built with the
 * publishable key: with asymmetric signing keys it checks the signature against the project's
 * JWKS (/auth/v1/.well-known/jwks.json) locally; with the legacy shared secret it asks the Auth
 * server. Either way, the result is untrusted until the checks below pass.
 *   const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY,
 *     { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
 *   const { data, error } = await supabase.auth.getClaims(token);   // data.claims
 */
export async function requireUser(headers, { getClaims, nowS = Math.floor(Date.now() / 1000) }) {
  const token = bearerToken(headers);
  let result;
  try { result = await getClaims(token); } catch { throw new AuthError(401, 'unauthenticated', 'Sign in to continue.'); }
  const c = result?.data?.claims;
  if (result?.error || !c) throw new AuthError(401, 'unauthenticated', 'Sign in to continue.');
  if (c.role !== 'authenticated' || c.aud !== 'authenticated') throw new AuthError(401, 'unauthenticated', 'Sign in to continue.');
  if (c.is_anonymous === true) throw new AuthError(401, 'unauthenticated', 'Anonymous sessions cannot run diagnostics.');
  if (typeof c.sub !== 'string' || !UUID_RE.test(c.sub)) throw new AuthError(401, 'unauthenticated', 'Sign in to continue.');
  if (typeof c.exp !== 'number' || c.exp <= nowS) throw new AuthError(401, 'unauthenticated', 'Your session expired. Sign in again.');
  return { token, claims: c, userId: c.sub };   // the user id comes from sub only, never the body
}

/**
 * Console gate: signed in AND profiles.role = 'super_admin', read from the table on every
 * request (so removing the role works at once). readOwnRole(token, userId) runs with the
 * caller's own token, so row level security returns only the caller's row:
 *   const db = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY,
 *     { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
 *   const { data } = await db.from('profiles').select('role').eq('id', userId).single();
 */
export async function requireSuperAdmin(headers, { getClaims, readOwnRole, nowS }) {
  const user = await requireUser(headers, { getClaims, nowS });
  let role = null;
  try { role = await readOwnRole(user.token, user.userId); } catch { role = null; }
  if (role !== 'super_admin') throw new AuthError(403, 'forbidden', 'This page is for the site owner.');
  return { ...user, role };
}

/** Newest amr timestamp (seconds) from a method that counts as a real sign-in, or null. */
export function lastSignInAt(amr) {
  if (!Array.isArray(amr)) return null;
  const ts = amr.filter((e) => RECENT_SIGNIN_METHODS.has(e?.method) && Number.isFinite(e?.timestamp)).map((e) => e.timestamp);
  return ts.length ? Math.max(...ts) : null;
}

/** Approve gate (D-40): newest real sign-in at most 900 s ago, else 401 reauth_required. */
export function requireRecentSignIn(claims, { nowS = Math.floor(Date.now() / 1000), maxAgeS = RECENT_SIGNIN_MAX_AGE_S } = {}) {
  const at = lastSignInAt(claims?.amr);
  if (at === null || at > nowS + 60 || nowS - at > maxAgeS) {
    throw new AuthError(401, 'reauth_required', 'Sign in again to approve this change.');
  }
  return at;
}

/**
 * Console session limits (D-48): 15 minutes idle, 8 hours absolute. lastSeenMs is read from
 * Blobs by session_id (claims.session_id); signedInAtMs is lastSignInAt(amr) * 1000. The caller
 * writes the new lastSeenMs after this passes. Supabase's own time-box and inactivity settings
 * need a Pro plan (auth/sessions), which is why the app keeps this in Blobs.
 */
export function checkConsoleSession({ nowMs, lastSeenMs, signedInAtMs }) {
  if (!Number.isFinite(signedInAtMs) || nowMs - signedInAtMs > CONSOLE_ABSOLUTE_MS) {
    throw new AuthError(401, 'session_expired', 'Your console session ended. Sign in again.');
  }
  if (Number.isFinite(lastSeenMs) && nowMs - lastSeenMs > CONSOLE_IDLE_MS) {
    throw new AuthError(401, 'session_expired', 'Your console session timed out. Sign in again.');
  }
  return true;
}

/**
 * Build-time guard for the browser config: only the project URL and a publishable key may
 * reach site/. Secret keys (sb_secret_...) and legacy JWT keys (eyJ...) are refused.
 */
export function assertBrowserConfig({ url, key }) {
  let u;
  try { u = new URL(url); } catch { throw new Error('SUPABASE_URL is not a URL'); }
  if (u.protocol !== 'https:') throw new Error('SUPABASE_URL must use https');
  if (typeof key !== 'string' || !key.startsWith('sb_publishable_')) {
    throw new Error('browser key must be a publishable key (sb_publishable_...); never a secret or legacy key');
  }
  return true;
}
