// HTTP helpers for every Netlify Function (owner: software-architect; D-31).
// Handlers stay thin: guard (method, Origin, content type) -> readJson(req, Schema) -> _lib -> json(...).
// Function responses don't get site/_headers, so every response here sets its own headers.
import type * as z from 'zod';

/** Default request body cap: reject bodies over 16 KB before parsing (doc 06 input caps). */
export const DEFAULT_MAX_BODY_BYTES = 16 * 1024;

const BASE_HEADERS: Record<string, string> = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

/** An error that maps directly to an API error response. Throw it from _lib code; errorResponse() renders it. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extra: { retryable?: boolean; retryAfterSeconds?: number; resetsAt?: string; reason?: string };
  constructor(status: number, code: string, message: string = code,
    extra: { retryable?: boolean; retryAfterSeconds?: number; resetsAt?: string; reason?: string } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/** JSON success response. */
export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...BASE_HEADERS, ...headers } });
}

/** JSON error response: {"error":{"code","message", ...extra}}. Never put upstream bodies or user text in `message`. */
export function error(status: number, code: string, message: string = code,
  extra: { retryable?: boolean; retryAfterSeconds?: number; resetsAt?: string; reason?: string } = {}): Response {
  const headers: Record<string, string> = {};
  if (extra.retryAfterSeconds !== undefined) headers['retry-after'] = String(extra.retryAfterSeconds);
  return json(status, { error: { code, message, ...extra } }, headers);
}

/**
 * Maps anything thrown to a response, so handlers never throw (D-35).
 * HttpError -> its status; objects shaped like auth.ts AuthError (status + toBody()) -> their body;
 * anything else -> 500 internal, logged without details that could carry user data.
 */
export function errorResponse(err: unknown, log: (line: string) => void = console.error): Response {
  if (err instanceof HttpError) return error(err.status, err.code, err.message, err.extra);
  if (err && typeof err === 'object' && 'status' in err && 'toBody' in err && typeof (err as { toBody: unknown }).toBody === 'function') {
    const e = err as { status: number; toBody: () => unknown };
    return json(e.status, e.toBody());
  }
  log(JSON.stringify({ level: 'error', kind: 'unhandled', name: err instanceof Error ? err.name : typeof err }));
  return error(500, 'internal', 'Something went wrong on our side. Please try again.');
}

/** 405 unless the method is allowed. Returns null when it is. */
export function allowMethods(req: Request, ...methods: string[]): Response | null {
  if (methods.includes(req.method)) return null;
  return error(405, 'method_not_allowed', `Use ${methods.join(' or ')}.`, {});
}

/** Origins allowed for state-changing requests: the request's own origin plus Netlify's site URLs. */
export function allowedOrigins(req: Request, env: Record<string, string | undefined> = process.env): Set<string> {
  const out = new Set<string>();
  const add = (u: string | undefined) => {
    if (!u) return;
    try { out.add(new URL(u).origin); } catch { /* ignore malformed values */ }
  };
  add(req.url);                 // same origin as the function URL (Netlify passes the public URL)
  add(env.URL);                 // Netlify: main site URL
  add(env.DEPLOY_PRIME_URL);    // Netlify: branch/preview URL
  for (const o of (env.ALLOWED_ORIGINS ?? '').split(',')) add(o.trim());
  return out;
}

/**
 * CSRF guard for POST/PUT/PATCH/DELETE: the Origin header must be present and allowed.
 * GET/HEAD/OPTIONS pass. Returns a 403 response, or null when the request may proceed.
 */
export function checkOrigin(req: Request, env: Record<string, string | undefined> = process.env): Response | null {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return null;
  const origin = req.headers.get('origin');
  if (!origin || origin === 'null' || !allowedOrigins(req, env).has(origin)) {
    return error(403, 'bad_origin', 'This request must come from the LumenAI site.');
  }
  return null;
}

/**
 * Reads and validates a JSON body: requires application/json, enforces the byte cap while streaming
 * (Content-Length is checked first but not trusted), then parses with the zod schema.
 * Throws HttpError 413 / 415 / 400; callers catch with errorResponse().
 */
export async function readJson<S extends z.ZodType>(req: Request, schema: S,
  opts: { maxBytes?: number } = {}): Promise<z.output<S>> {
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BODY_BYTES;
  const type = (req.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/json') throw new HttpError(415, 'unsupported_media_type', 'Send JSON (Content-Type: application/json).');
  const declared = Number(req.headers.get('content-length') ?? NaN);
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge(maxBytes);

  const text = await readTextCapped(req, maxBytes);
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new HttpError(400, 'invalid_body', 'The request body is not valid JSON.'); }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first && first.path.length ? ` at ${first.path.join('.')}` : '';
    throw new HttpError(400, 'invalid_body', `The request is not valid${where}.`);
  }
  return parsed.data;
}

/** Parses URL query parameters (single values) with a zod schema. Throws HttpError 400. */
export function readQuery<S extends z.ZodType>(req: Request, schema: S): z.output<S> {
  const params = Object.fromEntries(new URL(req.url).searchParams.entries());
  const parsed = schema.safeParse(params);
  if (!parsed.success) throw new HttpError(400, 'bad_request', 'The query parameters are not valid.');
  return parsed.data;
}

function tooLarge(maxBytes: number): HttpError {
  return new HttpError(413, 'payload_too_large', `The request body is larger than ${Math.round(maxBytes / 1024)} KB.`);
}

async function readTextCapped(req: Request, maxBytes: number): Promise<string> {
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooLarge(maxBytes);
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) { all.set(c, off); off += c.byteLength; }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(all);
  } catch {
    throw new HttpError(400, 'invalid_body', 'The request body is not valid UTF-8.');
  }
}

/** Structured log line. Never pass descriptions, model output, emails, tokens or IPs (doc 04 §5). */
export function logEvent(fields: Record<string, string | number | boolean | null>): void {
  console.log(JSON.stringify({ ts: new Date().toISOString(), ...fields }));
}
