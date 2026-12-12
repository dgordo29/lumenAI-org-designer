// Token, role and recent-sign-in checks for every Netlify Function (D-31, D-40, D-43, D-47).
// Reference logic: knowledge/supabase-auth-engineer/examples/02-function-auth-checks.mjs.
// Everything fails closed: any doubt is a 401 or 403.
import { clientForUser, publicClient } from './supabase-admin.js';

export const RECENT_SIGNIN_MAX_AGE_S = 900; // Approve: sign-in within 15 minutes (D-40)
export const CONSOLE_IDLE_MS = 15 * 60 * 1000;
export const CONSOLE_ABSOLUTE_MS = 8 * 60 * 60 * 1000;
/** amr methods that mean the person just proved who they are. token_refresh never counts. */
export const RECENT_SIGNIN_METHODS: ReadonlySet<string> = new Set(['password', 'oauth', 'otp', 'magiclink', 'recovery']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLOCK_SKEW_S = 60;

export type AuthErrorCode = 'unauthenticated' | 'forbidden' | 'reauth_required' | 'session_expired';

export class AuthError extends Error {
  constructor(readonly status: 401 | 403, readonly code: AuthErrorCode, message: string = code) {
    super(message);
  }
  toBody() { return { error: { code: this.code, message: this.message } }; }
}

/** Maps an AuthError to a JSON Response; returns null for anything else so callers can rethrow. */
export function authErrorResponse(err: unknown): Response | null {
  if (!(err instanceof AuthError)) return null;
  return new Response(JSON.stringify(err.toBody()), {
    status: err.status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export interface AmrEntry { method?: string; timestamp?: number }
export interface Claims {
  sub: string; role: string; aud: string | string[]; exp: number;
  is_anonymous?: boolean; session_id?: string; email?: string; amr?: AmrEntry[]; [k: string]: unknown;
}
export interface AuthedUser { token: string; claims: Claims; userId: string; email: string | null }
export interface AuthedAdmin extends AuthedUser { role: 'super_admin' }

export type GetClaims = (token: string) => Promise<{ data?: { claims?: unknown } | null; error?: unknown }>;
export type ReadOwnRole = (token: string, userId: string) => Promise<string | null>;
export interface AuthDeps { getClaims?: GetClaims; readOwnRole?: ReadOwnRole; nowS?: number }

const defaultGetClaims: GetClaims = (token) => publicClient().auth.getClaims(token) as ReturnType<GetClaims>;

/** Reads profiles.role with the caller's own token, so RLS returns only their row. */
const defaultReadOwnRole: ReadOwnRole = async (token, userId) => {
  const { data, error } = await clientForUser(token).from('profiles').select('role').eq('id', userId).maybeSingle();
  if (error || !data) return null;
  return typeof data.role === 'string' ? data.role : null;
};

export function bearerToken(req: Request): string {
  const raw = req.headers.get('authorization') ?? '';
  const m = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(raw);
  if (!m || m[1]!.length > 8192) throw new AuthError(401, 'unauthenticated', 'Sign in to continue.');
  return m[1]!;
}

/** Verifies the access token and returns the user. The user ID comes from `sub` only. */
export async function requireUser(req: Request, deps: AuthDeps = {}): Promise<AuthedUser> {
  const token = bearerToken(req);
  const getClaims = deps.getClaims ?? defaultGetClaims;
  const nowS = deps.nowS ?? Math.floor(Date.now() / 1000);
  let result: Awaited<ReturnType<GetClaims>>;
  try { result = await getClaims(token); } catch { throw new AuthError(401, 'unauthenticated', 'Sign in to continue.'); }
  const c = result?.data?.claims as Claims | undefined;
  if (result?.error || !c || typeof c !== 'object') throw new AuthError(401, 'unauthenticated', 'Sign in to continue.');
  if (c.role !== 'authenticated' || c.aud !== 'authenticated') throw new AuthError(401, 'unauthenticated', 'Sign in to continue.');
  if (c.is_anonymous === true) throw new AuthError(401, 'unauthenticated', 'Anonymous sessions cannot be used here. Sign in with an account.');
  if (typeof c.sub !== 'string' || !UUID_RE.test(c.sub)) throw new AuthError(401, 'unauthenticated', 'Sign in to continue.');
  if (typeof c.exp !== 'number' || !Number.isFinite(c.exp) || c.exp <= nowS) throw new AuthError(401, 'unauthenticated', 'Your session expired. Sign in again.');
  return { token, claims: c, userId: c.sub, email: typeof c.email === 'string' ? c.email : null };
}

/** Console gate: signed in AND profiles.role = 'super_admin', read from the table on every request. */
export async function requireSuperAdmin(req: Request, deps: AuthDeps = {}): Promise<AuthedAdmin> {
  const user = await requireUser(req, deps);
  let role: string | null = null;
  try { role = await (deps.readOwnRole ?? defaultReadOwnRole)(user.token, user.userId); } catch { role = null; }
  if (role !== 'super_admin') throw new AuthError(403, 'forbidden', 'This page is for the site owner.');
  return { ...user, role: 'super_admin' };
}

/** Role for /api/me: 'user' unless the table says super_admin. Never throws; unreadable means 'user'. */
export async function readRole(user: AuthedUser, deps: AuthDeps = {}): Promise<'user' | 'super_admin'> {
  try {
    const r = await (deps.readOwnRole ?? defaultReadOwnRole)(user.token, user.userId);
    return r === 'super_admin' ? 'super_admin' : 'user';
  } catch { return 'user'; }
}

/** Newest amr timestamp (seconds) from a method that counts as a real sign-in, or null. */
export function lastSignInAt(amr: unknown): number | null {
  if (!Array.isArray(amr)) return null;
  const ts = amr
    .filter((e): e is AmrEntry => !!e && typeof e === 'object' && RECENT_SIGNIN_METHODS.has((e as AmrEntry).method ?? '') && Number.isFinite((e as AmrEntry).timestamp))
    .map((e) => e.timestamp as number);
  return ts.length ? Math.max(...ts) : null;
}

/**
 * Approve gate (D-40): newest real sign-in at most 900 s ago, else 401 reauth_required.
 * Source is the `amr` claim. Supabase tokens carry no `auth_time` claim (not found in the jwt-fields notes),
 * so there is no second source; a missing or unreadable amr fails closed. If a refreshed token turns out
 * to lose its sign-in entry (doc 08 open item 1), switch Approve to `reauthenticate()` and a nonce check.
 * The boundary is inclusive: exactly 900 s old passes, 901 s fails. A timestamp more than 60 s in the future fails.
 */
export function requireRecentSignIn(claims: Pick<Claims, 'amr'> | null | undefined,
  opts: { nowS?: number; maxAgeS?: number } = {}): number {
  const nowS = opts.nowS ?? Math.floor(Date.now() / 1000);
  const maxAgeS = opts.maxAgeS ?? RECENT_SIGNIN_MAX_AGE_S;
  const at = lastSignInAt(claims?.amr);
  if (at === null || at > nowS + CLOCK_SKEW_S || nowS - at > maxAgeS) {
    throw new AuthError(401, 'reauth_required', 'Sign in again to approve this change.');
  }
  return at;
}

/** Console session limits (D-48): 15 minutes idle, 8 hours since sign-in. Caller stores lastSeenMs in Blobs by session_id. */
export function checkConsoleSession(a: { nowMs: number; lastSeenMs?: number | null; signedInAtMs: number | null }): true {
  if (a.signedInAtMs === null || !Number.isFinite(a.signedInAtMs) || a.nowMs - a.signedInAtMs > CONSOLE_ABSOLUTE_MS) {
    throw new AuthError(401, 'session_expired', 'Your console session ended. Sign in again.');
  }
  if (a.lastSeenMs != null && Number.isFinite(a.lastSeenMs) && a.nowMs - a.lastSeenMs > CONSOLE_IDLE_MS) {
    throw new AuthError(401, 'session_expired', 'Your console session timed out. Sign in again.');
  }
  return true;
}
