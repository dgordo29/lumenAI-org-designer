// Tests for netlify/functions/_lib/http.ts (owner: software-architect).
import { describe, expect, it } from 'vitest';
import * as z from 'zod';
import { checkOrigin, errorResponse, HttpError, readJson, DEFAULT_MAX_BODY_BYTES } from '../../netlify/functions/_lib/http.ts';

const Body = z.strictObject({ a: z.number() });
const post = (body: BodyInit | null, headers: Record<string, string> = {}) =>
  new Request('https://lumenai.example/api/x', { method: 'POST', body, headers: { 'content-type': 'application/json', ...headers } });
const status = async (p: Promise<unknown>) => { try { await p; return 200; } catch (e) { return (e as HttpError).status; } };

describe('readJson', () => {
  it('parses a valid body', async () => {
    await expect(readJson(post('{"a":1}'), Body)).resolves.toEqual({ a: 1 });
  });
  it('415 without application/json, 400 on bad JSON or schema', async () => {
    expect(await status(readJson(post('{"a":1}', { 'content-type': 'text/plain' }), Body))).toBe(415);
    expect(await status(readJson(post('{oops'), Body))).toBe(400);
    expect(await status(readJson(post('{"a":"1"}'), Body))).toBe(400);
  });
  it('413 over the 16 KB default even when Content-Length is absent (streamed count)', async () => {
    const big = JSON.stringify({ a: 1, pad: 'x'.repeat(DEFAULT_MAX_BODY_BYTES) });
    const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(big)); c.close(); } });
    const req = new Request('https://lumenai.example/api/x', { method: 'POST', body: stream, headers: { 'content-type': 'application/json' }, duplex: 'half' } as RequestInit);
    expect(await status(readJson(req, z.object({ a: z.number() })))).toBe(413);
    expect(await status(readJson(post('{"a":1}'), Body, { maxBytes: 4 }))).toBe(413);
  });
});

describe('checkOrigin', () => {
  const env = { URL: 'https://lumenai.example' };
  it('allows same-origin and configured origins, refuses missing or foreign ones on POST', () => {
    expect(checkOrigin(post('{}', { origin: 'https://lumenai.example' }), env)).toBeNull();
    expect(checkOrigin(post('{}', { origin: 'https://preview.example' }), { ...env, ALLOWED_ORIGINS: 'https://preview.example' })).toBeNull();
    expect(checkOrigin(post('{}', { origin: 'https://evil.example' }), env)?.status).toBe(403);
    expect(checkOrigin(post('{}'), env)?.status).toBe(403);
    expect(checkOrigin(post('{}', { origin: 'null' }), env)?.status).toBe(403);
  });
  it('GET passes without Origin', () => {
    expect(checkOrigin(new Request('https://lumenai.example/api/x'), env)).toBeNull();
  });
});

describe('errorResponse', () => {
  it('renders HttpError with extras and a Retry-After header', async () => {
    const res = errorResponse(new HttpError(503, 'upstream_unavailable', 'Try again.', { retryable: true, retryAfterSeconds: 5 }));
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('5');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: { code: 'upstream_unavailable', message: 'Try again.', retryable: true, retryAfterSeconds: 5 } });
  });
  it('renders auth.ts-style errors (status + toBody) and hides unknown errors', async () => {
    const authLike = { status: 401, toBody: () => ({ error: { code: 'unauthenticated', message: 'Sign in to continue.' } }) };
    expect((await errorResponse(authLike).json()).error.code).toBe('unauthenticated');
    const lines: string[] = [];
    const res = errorResponse(new Error('secret details from upstream'), (l) => lines.push(l));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('secret details');
    expect(lines.join('')).not.toContain('secret details');
  });
});
