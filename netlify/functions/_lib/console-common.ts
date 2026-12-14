// Shared request plumbing for /api/console/* (D-40, D-48): kill switch, Origin and content-type
// checks, capped JSON bodies, the super_admin gate, the 15-minute idle / 8-hour session limits
// and the append-only audit log. Handlers stay thin: parse -> authorize -> _lib -> respond.
import { createHash, randomUUID } from 'node:crypto';
import {
  AuthError, authErrorResponse, checkConsoleSession, lastSignInAt, requireSuperAdmin,
  type AuthDeps, type AuthedAdmin,
} from './auth.ts';
import type { KV } from './console-store.ts';

export const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
} as const;

export function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } });
}

export function errorResponse(status: number, code: string, message: string, extra: Record<string, unknown> = {}): Response {
  return json(status, { error: { code, message, ...extra } });
}

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
  toResponse(): Response { return errorResponse(this.status, this.code, this.message, this.extra); }
}

/** CONSOLE_ENABLED kill switch (D-40): anything but exactly "true" means every console route is a 404. */
export function consoleEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.CONSOLE_ENABLED === 'true';
}

export const notFound = () => errorResponse(404, 'not_found', 'Not found.');

/**
 * State-changing requests: Origin must be this site (the request's own origin or Netlify's URL
 * env var) and the body must be JSON. The bearer token in a header is the real CSRF control.
 */
export function checkOriginAndJson(req: Request, env: Record<string, string | undefined> = process.env): void {
  const origin = req.headers.get('origin');
  const allowed = new Set<string>([new URL(req.url).origin]);
  for (const k of ['URL', 'DEPLOY_PRIME_URL'] as const) {
    const v = env[k];
    if (v) { try { allowed.add(new URL(v).origin); } catch { /* ignore malformed */ } }
  }
  if (!origin || !allowed.has(origin)) throw new HttpError(403, 'bad_origin', 'This request must come from the site itself.');
  const ct = (req.headers.get('content-type') ?? '').toLowerCase();
  if (!/^application\/json(\s*;|$)/.test(ct)) throw new HttpError(415, 'unsupported_media_type', 'Send JSON.');
}

/** Reads a JSON body with a byte cap (counted on the raw bytes, before parsing). */
export async function readJsonBody(req: Request, maxBytes: number): Promise<unknown> {
  const declared = Number(req.headers.get('content-length') ?? NaN);
  if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError(413, 'too_large', 'The request is too large.');
  const reader = req.body?.getReader();
  if (!reader) throw new HttpError(400, 'bad_request', 'Missing body.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); throw new HttpError(413, 'too_large', 'The request is too large.'); }
    chunks.push(value);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new HttpError(400, 'bad_json', 'The body is not valid JSON.');
  }
}

export interface ConsoleContext {
  kv: KV;                         // store "console"
  authDeps?: AuthDeps;            // injected in tests
  now?: () => Date;
  env?: Record<string, string | undefined>;
}

export interface ConsoleCaller { admin: AuthedAdmin; sessionKey: string; sessionTag: string }

const SESSION_ID_RE = /^[0-9a-f-]{8,64}$/i;

/**
 * Every console request: super_admin from profiles (D-40), then the idle (15 min) and absolute
 * (8 h) limits. Last-seen time is kept in Blobs at console/sessions/{session_id}.
 * Returns the admin plus a short, non-reversible session tag for audit and commit messages.
 */
export async function requireConsoleAdmin(req: Request, ctx: ConsoleContext): Promise<ConsoleCaller> {
  const admin = await requireSuperAdmin(req, ctx.authDeps ?? {});
  const nowMs = (ctx.now?.() ?? new Date()).getTime();
  const sid = typeof admin.claims.session_id === 'string' && SESSION_ID_RE.test(admin.claims.session_id) ? admin.claims.session_id : null;
  if (!sid) throw new AuthError(401, 'session_expired', 'Sign in again to use the console.');
  const sessionKey = `sessions/${sid}`;
  const signedIn = lastSignInAt(admin.claims.amr);
  const prev = await ctx.kv.get<{ lastSeen?: number }>(sessionKey);
  checkConsoleSession({ nowMs, lastSeenMs: prev?.value.lastSeen ?? null, signedInAtMs: signedIn === null ? null : signedIn * 1000 });
  await ctx.kv.set(sessionKey, { lastSeen: nowMs, userId: admin.userId });
  const sessionTag = createHash('sha256').update(sid).digest('hex').slice(0, 16);
  return { admin, sessionKey, sessionTag };
}

export type AuditEvent =
  | 'role_denied' | 'reauth_required' | 'proposal_created' | 'proposal_rejected_by_policy'
  | 'proposal_rejected' | 'approve_started' | 'committed' | 'approve_failed' | 'stale' | 'spend_cap_refused' | 'chat_error' | 'chat_timeout';

/** Append-only audit record: a new key per event (onlyIfNew), never updated. No tokens, no message text. */
export async function audit(kv: KV, now: Date, event: AuditEvent, fields: Record<string, unknown>): Promise<void> {
  const iso = now.toISOString();
  const key = `audit/${iso.replace(/:/g, '-')}-${randomUUID()}`;
  try {
    await kv.set(key, { event, at: iso, ...fields }, { onlyIfNew: true });
  } catch (e) {
    console.error(JSON.stringify({ event: 'audit_write_failed', auditEvent: event, err: (e as Error)?.name }));
  }
}

/** Wraps a console handler: kill switch first, then maps known errors to JSON and audits auth denials. */
export async function guarded(req: Request, ctx: ConsoleContext, fn: () => Promise<Response>): Promise<Response> {
  if (!consoleEnabled(ctx.env ?? process.env)) return notFound();
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AuthError) {
      if (err.status === 403 || err.code === 'reauth_required') {
        await audit(ctx.kv, ctx.now?.() ?? new Date(), err.status === 403 ? 'role_denied' : 'reauth_required', { path: new URL(req.url).pathname });
      }
      return authErrorResponse(err)!;
    }
    if (err instanceof HttpError) return err.toResponse();
    console.error(JSON.stringify({ event: 'console_error', path: new URL(req.url).pathname, err: (err as Error)?.name, msg: (err as Error)?.message?.slice(0, 200) }));
    return errorResponse(500, 'internal', 'Something went wrong.');
  }
}
