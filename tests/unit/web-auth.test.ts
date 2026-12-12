import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  _setClientForTests, assertBrowserConfig, authFetch, continueWithGoogle, MESSAGES, requestPasswordReset, safeNext, signInUrl,
  setNewPassword, signInWithPassword, signOut, signUp,
} from '../../src/web/auth.js';

const ORIGIN = 'https://lumen.example';
function fakeClient(over: Record<string, unknown> = {}) {
  const calls: Array<[string, unknown[]]> = [];
  const rec = (name: string, ret: unknown) => async (...a: unknown[]) => { calls.push([name, a]); return ret; };
  const auth = {
    signUp: rec('signUp', { error: null }), signInWithPassword: rec('signInWithPassword', { data: { session: { access_token: 'a.b.c' } }, error: null }),
    signInWithOAuth: rec('signInWithOAuth', { error: null }), signOut: rec('signOut', { error: null }),
    resetPasswordForEmail: rec('resetPasswordForEmail', { error: null }), updateUser: rec('updateUser', { error: null }),
    getSession: rec('getSession', { data: { session: { access_token: 'a.b.c' } } }),
    refreshSession: rec('refreshSession', { data: { session: { access_token: 'n.e.w' } } }), ...over,
  };
  _setClientForTests({ auth } as never);
  return calls;
}
afterEach(() => { _setClientForTests(null); vi.unstubAllGlobals(); });

describe('config guard', () => {
  it('accepts a publishable key and https URL', () => {
    expect(assertBrowserConfig({ supabaseUrl: 'https://abc.supabase.co/', supabasePublishableKey: 'sb_publishable_x' }).supabaseUrl).toBe('https://abc.supabase.co');
  });
  it('refuses secret keys, legacy JWT keys, http and junk', () => {
    for (const k of ['sb_secret_x', 'eyJhbGciOi.x.y', '', undefined]) expect(() => assertBrowserConfig({ supabaseUrl: 'https://a.supabase.co', supabasePublishableKey: k as never })).toThrow();
    expect(() => assertBrowserConfig({ supabaseUrl: 'http://a.supabase.co', supabasePublishableKey: 'sb_publishable_x' })).toThrow();
    expect(() => assertBrowserConfig({ supabaseUrl: 'nope', supabasePublishableKey: 'sb_publishable_x' })).toThrow();
  });
});

describe('safeNext', () => {
  it('keeps same-origin paths and rejects everything else', () => {
    expect(safeNext('/console/?a=1#x')).toBe('/console/?a=1#x');
    for (const n of ['//evil.com', 'https://evil.com', '/\\evil.com', 'javascript:alert(1)', '', null, undefined, '/a\nb']) expect(safeNext(n)).toBe('/diagnose/');
  });
  it('rejects paths that only become protocol-relative after normalization (Rook W3-02)', () => {
    for (const n of ['/.//evil.com', '/a/..//evil.com', '/%2e//evil.com', '/%2E%2E//evil.com', '/./\\evil.com']) expect(safeNext(n)).toBe('/diagnose/');
  });
  it('keeps a nested query when next is encoded (reauth redirect)', () => {
    const target = '/console/?proposal=0b8f7c1e-1111-4222-8333-944455556666&reauth=1';
    const url = signInUrl(target);
    expect(url).toBe(`/signin/?next=${encodeURIComponent(target)}`);
    expect(safeNext(new URLSearchParams(url.split('?')[1]).get('next'))).toBe(target);
    // Unencoded, the browser splits it: reauth=1 is lost from next, but the result is still same-site.
    expect(safeNext(new URLSearchParams('next=/console/?proposal=abc&reauth=1').get('next'))).toBe('/console/?proposal=abc');
  });
});

describe('flows', () => {
  it('signUp sends the confirmation redirect and always the same message', async () => {
    const calls = fakeClient();
    expect(await signUp({ email: ' A@B.co ', password: 'pw' }, ORIGIN)).toEqual({ ok: true, message: MESSAGES.signUp });
    expect(calls[0]).toEqual(['signUp', [{ email: 'a@b.co', password: 'pw', options: { emailRedirectTo: `${ORIGIN}/signin/?confirmed=1` } }]]);
  });
  it('signUp shows the server text only for weak_password', async () => {
    fakeClient({ signUp: async () => ({ error: { code: 'weak_password', message: 'Password too short' } }) });
    expect(await signUp({ email: 'a@b.co', password: 'x' }, ORIGIN)).toEqual({ ok: false, message: 'Password too short' });
    fakeClient({ signUp: async () => ({ error: { code: 'user_already_exists', message: 'User already registered' } }) });
    expect(await signUp({ email: 'a@b.co', password: 'x' }, ORIGIN)).toEqual({ ok: false, message: MESSAGES.signUpFailed });
  });
  it('signIn: one generic failure message; success returns a safe next', async () => {
    fakeClient({ signInWithPassword: async () => ({ data: { session: null }, error: { message: 'Invalid login credentials' } }) });
    expect(await signInWithPassword({ email: 'a@b.co', password: 'x' })).toEqual({ ok: false, message: MESSAGES.signIn });
    fakeClient({ signInWithPassword: async () => ({ data: { session: null }, error: { message: 'Email not confirmed' } }) });
    expect(await signInWithPassword({ email: 'a@b.co', password: 'x' })).toEqual({ ok: false, message: MESSAGES.signIn });
    fakeClient();
    expect(await signInWithPassword({ email: 'a@b.co', password: 'x' }, '/console/')).toEqual({ ok: true, next: '/console/' });
    expect(await signInWithPassword({ email: 'a@b.co', password: 'x' }, '//evil.com')).toEqual({ ok: true, next: '/diagnose/' });
  });
  it('Google uses signInWithOAuth with provider google and a same-origin redirect', async () => {
    const calls = fakeClient();
    expect((await continueWithGoogle('/console/', ORIGIN)).ok).toBe(true);
    expect(calls[0]).toEqual(['signInWithOAuth', [{ provider: 'google', options: { redirectTo: `${ORIGIN}/signin/?next=%2Fconsole%2F` } }]]);
    fakeClient({ signInWithOAuth: async () => ({ error: { message: 'x' } }) });
    expect(await continueWithGoogle(null, ORIGIN)).toEqual({ ok: false, message: MESSAGES.google });
  });
  it('signOut is local scope', async () => {
    const calls = fakeClient();
    expect((await signOut()).ok).toBe(true);
    expect(calls[0]).toEqual(['signOut', [{ scope: 'local' }]]);
  });
  it('reset gives the same answer whether the call succeeds, errors or throws; redirects to mode=reset', async () => {
    const calls = fakeClient();
    const a = await requestPasswordReset('a@b.co', ORIGIN);
    expect(calls[0]).toEqual(['resetPasswordForEmail', ['a@b.co', { redirectTo: `${ORIGIN}/signin/?mode=reset` }]]);
    fakeClient({ resetPasswordForEmail: async () => { throw new Error('x'); } });
    expect(await requestPasswordReset('a@b.co', ORIGIN)).toEqual(a);
    expect(a).toEqual({ ok: true, message: MESSAGES.resetSent });
  });
  it('setNewPassword calls updateUser and reports failure', async () => {
    const calls = fakeClient();
    expect(await setNewPassword('newpass123')).toEqual({ ok: true, next: '/diagnose/' });
    expect(calls[0]).toEqual(['updateUser', [{ password: 'newpass123' }]]);
    fakeClient({ updateUser: async () => ({ error: { message: 'no session' } }) });
    expect(await setNewPassword('x')).toEqual({ ok: false, message: MESSAGES.updatePassword });
  });
});

describe('authFetch', () => {
  it('adds the Bearer token', async () => {
    fakeClient();
    const f = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', f);
    await authFetch('/api/me');
    expect(new Headers((f.mock.calls[0] as unknown as [string, RequestInit])[1].headers).get('authorization')).toBe('Bearer a.b.c');
  });
  it('sends no header when signed out', async () => {
    fakeClient({ getSession: async () => ({ data: { session: null } }) });
    const f = vi.fn(async () => new Response('{}', { status: 401 }));
    vi.stubGlobal('fetch', f);
    const r = await authFetch('/api/me');
    expect(r.status).toBe(401);
    expect(new Headers((f.mock.calls[0] as unknown as [string, RequestInit])[1].headers).has('authorization')).toBe(false);
  });
  it('retries once with a refreshed token after a 401', async () => {
    fakeClient();
    const f = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 401 })).mockResolvedValueOnce(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', f);
    expect((await authFetch('/api/me')).status).toBe(200);
    expect(new Headers((f.mock.calls[1] as unknown as [string, RequestInit])[1].headers).get('authorization')).toBe('Bearer n.e.w');
  });
});
