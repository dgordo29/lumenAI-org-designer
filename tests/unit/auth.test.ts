import { describe, expect, it } from 'vitest';
import {
  AuthError, authErrorResponse, checkConsoleSession, lastSignInAt, requireRecentSignIn, requireSuperAdmin, requireUser,
  type GetClaims,
} from '../../netlify/functions/_lib/auth.js';

const NOW = 1_800_000_000;
const UID = '11111111-2222-4333-8444-555555555555';
const TOKEN = 'aaa.bbb.ccc';
const req = (auth?: string) => new Request('https://x.test/api/x', { headers: auth ? { authorization: auth } : {} });
const good = { sub: UID, role: 'authenticated', aud: 'authenticated', exp: NOW + 600, email: 'a@b.co' };
const claims = (over: Record<string, unknown> = {}): GetClaims => async () => ({ data: { claims: { ...good, ...over } }, error: null });
const bearer = `Bearer ${TOKEN}`;

async function code(p: Promise<unknown> | (() => unknown)): Promise<string> {
  try { await (typeof p === 'function' ? p() : p); return 'passed'; } catch (e) { return e instanceof AuthError ? `${e.status}:${e.code}` : `other:${String(e)}`; }
}

describe('requireUser', () => {
  it('accepts a valid token and takes the user id from sub', async () => {
    const u = await requireUser(req(bearer), { getClaims: claims(), nowS: NOW });
    expect(u.userId).toBe(UID);
    expect(u.email).toBe('a@b.co');
  });
  it.each([
    ['no header', undefined], ['not Bearer', 'Basic abc'], ['not a JWT', 'Bearer abc'], ['oversized', `Bearer a.b.${'c'.repeat(9000)}`],
  ])('rejects %s', async (_n, h) => {
    expect(await code(requireUser(req(h), { getClaims: claims(), nowS: NOW }))).toBe('401:unauthenticated');
  });
  it('rejects expired and exp equal to now', async () => {
    expect(await code(requireUser(req(bearer), { getClaims: claims({ exp: NOW - 1 }), nowS: NOW }))).toBe('401:unauthenticated');
    expect(await code(requireUser(req(bearer), { getClaims: claims({ exp: NOW }), nowS: NOW }))).toBe('401:unauthenticated');
  });
  it('rejects a missing or non-numeric exp', async () => {
    expect(await code(requireUser(req(bearer), { getClaims: claims({ exp: undefined }), nowS: NOW }))).toBe('401:unauthenticated');
    expect(await code(requireUser(req(bearer), { getClaims: claims({ exp: '9999999999' }), nowS: NOW }))).toBe('401:unauthenticated');
  });
  it('rejects anon key tokens (role anon, aud anon) and service_role', async () => {
    expect(await code(requireUser(req(bearer), { getClaims: claims({ role: 'anon', aud: 'anon' }), nowS: NOW }))).toBe('401:unauthenticated');
    expect(await code(requireUser(req(bearer), { getClaims: claims({ role: 'service_role' }), nowS: NOW }))).toBe('401:unauthenticated');
  });
  it('rejects anonymous users (is_anonymous true)', async () => {
    expect(await code(requireUser(req(bearer), { getClaims: claims({ is_anonymous: true }), nowS: NOW }))).toBe('401:unauthenticated');
  });
  it('rejects a wrong audience and a non-UUID sub', async () => {
    expect(await code(requireUser(req(bearer), { getClaims: claims({ aud: 'other' }), nowS: NOW }))).toBe('401:unauthenticated');
    expect(await code(requireUser(req(bearer), { getClaims: claims({ sub: "1' or 1=1" }), nowS: NOW }))).toBe('401:unauthenticated');
  });
  it('fails closed when getClaims errors, throws or returns nothing', async () => {
    const errored: GetClaims = async () => ({ data: null, error: { message: 'bad signature' } });
    const thrown: GetClaims = async () => { throw new Error('jwks down'); };
    const empty: GetClaims = async () => ({ data: { claims: undefined }, error: null });
    for (const g of [errored, thrown, empty]) expect(await code(requireUser(req(bearer), { getClaims: g, nowS: NOW }))).toBe('401:unauthenticated');
  });
  it('ignores a user id sent anywhere else (only sub counts)', async () => {
    const r = new Request('https://x.test/?user_id=evil', { headers: { authorization: bearer, 'x-user-id': 'evil' } });
    expect((await requireUser(r, { getClaims: claims(), nowS: NOW })).userId).toBe(UID);
  });
});

describe('requireSuperAdmin', () => {
  const role = (r: string | null) => async () => r;
  it('passes for super_admin and reads the role with the caller token and id', async () => {
    let seen: [string, string] | null = null;
    const a = await requireSuperAdmin(req(bearer), { getClaims: claims(), nowS: NOW, readOwnRole: async (t, id) => { seen = [t, id]; return 'super_admin'; } });
    expect(a.role).toBe('super_admin');
    expect(seen).toEqual([TOKEN, UID]);
  });
  it('403 for user, missing row and unknown role', async () => {
    for (const r of ['user', null, 'admin', '']) {
      expect(await code(requireSuperAdmin(req(bearer), { getClaims: claims(), nowS: NOW, readOwnRole: role(r) }))).toBe('403:forbidden');
    }
  });
  it('403 when the role lookup throws', async () => {
    const boom = async () => { throw new Error('db down'); };
    expect(await code(requireSuperAdmin(req(bearer), { getClaims: claims(), nowS: NOW, readOwnRole: boom }))).toBe('403:forbidden');
  });
  it('ignores role claims in the token, user_metadata and app_metadata', async () => {
    const c = claims({ user_role: 'super_admin', app_metadata: { role: 'super_admin' }, user_metadata: { role: 'super_admin' } });
    expect(await code(requireSuperAdmin(req(bearer), { getClaims: c, nowS: NOW, readOwnRole: role('user') }))).toBe('403:forbidden');
  });
  it('is 401 (not 403) when not signed in', async () => {
    expect(await code(requireSuperAdmin(req(), { getClaims: claims(), nowS: NOW, readOwnRole: role('super_admin') }))).toBe('401:unauthenticated');
  });
  it('re-reads the role on every request (revocation is immediate)', async () => {
    let r: string | null = 'super_admin';
    const deps = { getClaims: claims(), nowS: NOW, readOwnRole: async () => r };
    expect(await code(requireSuperAdmin(req(bearer), deps))).toBe('passed');
    r = 'user';
    expect(await code(requireSuperAdmin(req(bearer), deps))).toBe('403:forbidden');
  });
});

describe('requireRecentSignIn (900 s)', () => {
  const at = (method: string, ago: number) => ({ amr: [{ method, timestamp: NOW - ago }] });
  it('passes at 0 s, 899 s and exactly 900 s', () => {
    for (const ago of [0, 899, 900]) expect(requireRecentSignIn(at('password', ago), { nowS: NOW })).toBe(NOW - ago);
  });
  it('fails at 901 s with reauth_required', async () => {
    expect(await code(() => requireRecentSignIn(at('password', 901), { nowS: NOW }))).toBe('401:reauth_required');
  });
  it('accepts oauth, otp, magiclink, recovery', () => {
    for (const m of ['oauth', 'otp', 'magiclink', 'recovery']) expect(() => requireRecentSignIn(at(m, 10), { nowS: NOW })).not.toThrow();
  });
  it('never counts token_refresh, totp, anonymous or unknown methods', async () => {
    for (const m of ['token_refresh', 'totp', 'anonymous', 'sso/saml', 'x']) expect(await code(() => requireRecentSignIn(at(m, 5), { nowS: NOW }))).toBe('401:reauth_required');
  });
  it('uses the newest real sign-in; a fresh token_refresh does not rescue an old password entry', async () => {
    const old = { amr: [{ method: 'password', timestamp: NOW - 2000 }, { method: 'token_refresh', timestamp: NOW - 1 }] };
    expect(await code(() => requireRecentSignIn(old, { nowS: NOW }))).toBe('401:reauth_required');
    const both = { amr: [{ method: 'password', timestamp: NOW - 2000 }, { method: 'oauth', timestamp: NOW - 30 }] };
    expect(requireRecentSignIn(both, { nowS: NOW })).toBe(NOW - 30);
  });
  it('fails closed on missing, malformed or far-future amr', async () => {
    for (const c of [undefined, null, {}, { amr: 'password' }, { amr: [null, 1, {}] }, { amr: [{ method: 'password' }] }, { amr: [{ method: 'password', timestamp: 'now' }] }, at('password', -120)]) {
      expect(await code(() => requireRecentSignIn(c as never, { nowS: NOW }))).toBe('401:reauth_required');
    }
  });
  it('tolerates 60 s of clock skew', () => {
    expect(() => requireRecentSignIn(at('password', -60), { nowS: NOW })).not.toThrow();
  });
  it('lastSignInAt returns the newest counting timestamp', () => {
    expect(lastSignInAt([{ method: 'password', timestamp: 5 }, { method: 'oauth', timestamp: 9 }, { method: 'token_refresh', timestamp: 99 }])).toBe(9);
  });
});

describe('checkConsoleSession (15 min idle, 8 h absolute)', () => {
  const ms = NOW * 1000;
  it('passes inside both limits and on first use (no last seen)', () => {
    expect(checkConsoleSession({ nowMs: ms, lastSeenMs: ms - 899_000, signedInAtMs: ms - 3_600_000 })).toBe(true);
    expect(checkConsoleSession({ nowMs: ms, lastSeenMs: null, signedInAtMs: ms - 1000 })).toBe(true);
  });
  it('fails after 15 min idle, after 8 h, and with no sign-in time', async () => {
    expect(await code(() => checkConsoleSession({ nowMs: ms, lastSeenMs: ms - 901_000, signedInAtMs: ms - 1000 }))).toBe('401:session_expired');
    expect(await code(() => checkConsoleSession({ nowMs: ms, lastSeenMs: ms, signedInAtMs: ms - 8 * 3600_000 - 1 }))).toBe('401:session_expired');
    expect(await code(() => checkConsoleSession({ nowMs: ms, signedInAtMs: null }))).toBe('401:session_expired');
  });
});

describe('error mapping', () => {
  it('maps AuthError to a JSON response with the app error shape', async () => {
    const r = authErrorResponse(new AuthError(403, 'forbidden', 'nope'))!;
    expect(r.status).toBe(403);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual({ error: { code: 'forbidden', message: 'nope' } });
    expect(authErrorResponse(new Error('x'))).toBeNull();
  });
});
