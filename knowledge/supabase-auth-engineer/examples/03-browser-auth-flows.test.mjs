// Run: node --test knowledge/supabase-auth-engineer/examples/03-browser-auth-flows.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as flows from './03-browser-auth-flows.mjs';

const ORIGIN = 'https://lumen.example';
function fakeClient(results = {}) {
  const calls = [];
  const rec = (name) => async (...args) => { calls.push([name, ...args]); return results[name] ?? { data: {}, error: null }; };
  return { calls, auth: Object.fromEntries(['signUp', 'signInWithPassword', 'signInWithOAuth', 'signOut', 'resetPasswordForEmail', 'updateUser', 'getSession'].map((n) => [n, rec(n)])) };
}

test('signUp sends a normalized email and an allow-listed confirmation redirect', async () => {
  const c = fakeClient();
  const r = await flows.signUp(c, { emailAddress: '  Owner@Example.COM ', password: 'long-enough-pass', origin: ORIGIN });
  assert.equal(r.ok, true);
  assert.deepEqual(c.calls[0][1], { email: 'owner@example.com', password: 'long-enough-pass', options: { emailRedirectTo: 'https://lumen.example/signin?confirmed=1' } });
});

test('signUp: only a weak-password error shows the server text', async () => {
  const weak = await flows.signUp(fakeClient({ signUp: { data: {}, error: { code: 'weak_password', message: 'Password is too weak' } } }), { emailAddress: 'a@b.co', password: 'x', origin: ORIGIN });
  const other = await flows.signUp(fakeClient({ signUp: { data: {}, error: { code: 'user_already_exists', message: 'User already registered' } } }), { emailAddress: 'a@b.co', password: 'long-enough-pass', origin: ORIGIN });
  assert.equal(weak.message, 'Password is too weak');
  assert.doesNotMatch(other.message, /already/);
});

test('signIn: success goes to /diagnostic; any failure shows one generic message', async () => {
  assert.deepEqual(await flows.signIn(fakeClient({ signInWithPassword: { data: { session: { access_token: 'x' } }, error: null } }), { emailAddress: 'a@b.co', password: 'p' }), { ok: true, next: '/diagnostic' });
  const bad1 = await flows.signIn(fakeClient({ signInWithPassword: { data: {}, error: { status: 400, message: 'Invalid login credentials' } } }), { emailAddress: 'a@b.co', password: 'p' });
  const bad2 = await flows.signIn(fakeClient({ signInWithPassword: { data: {}, error: { status: 400, message: 'Email not confirmed' } } }), { emailAddress: 'a@b.co', password: 'p' });
  assert.equal(bad1.message, bad2.message, 'no hint about which part was wrong');
});

test('continueWithGoogle calls signInWithOAuth with provider google and a same-origin redirect', async () => {
  const c = fakeClient();
  await flows.continueWithGoogle(c, { origin: ORIGIN });
  assert.deepEqual(c.calls[0][1], { provider: 'google', options: { redirectTo: 'https://lumen.example/signin?mode=callback' } });
});

test('requestPasswordReset answers the same whether or not the account exists', async () => {
  const exists = await flows.requestPasswordReset(fakeClient(), { emailAddress: 'a@b.co', origin: ORIGIN });
  const missing = await flows.requestPasswordReset(fakeClient({ resetPasswordForEmail: { data: {}, error: null } }), { emailAddress: 'nobody@b.co', origin: ORIGIN });
  assert.deepEqual(exists, missing);
});

test('requestPasswordReset redirects to the update-password mode of /signin', async () => {
  const c = fakeClient();
  await flows.requestPasswordReset(c, { emailAddress: 'a@b.co', origin: ORIGIN });
  assert.deepEqual(c.calls[0].slice(1), ['a@b.co', { redirectTo: 'https://lumen.example/signin?mode=update-password' }]);
});

test('setNewPassword uses updateUser({ password })', async () => {
  const c = fakeClient();
  assert.equal((await flows.setNewPassword(c, { password: 'new-long-pass' })).ok, true);
  assert.deepEqual(c.calls[0][1], { password: 'new-long-pass' });
});

test('signOut signs out this device only (scope local)', async () => {
  const c = fakeClient();
  await flows.signOut(c);
  assert.deepEqual(c.calls[0][1], { scope: 'local' });
});

test('redirects refuse a non-https origin except localhost', async () => {
  await assert.rejects(flows.continueWithGoogle(fakeClient(), { origin: 'http://evil.example' }), /https/);
  await flows.continueWithGoogle(fakeClient(), { origin: 'http://localhost:8888' });
});

test('authHeader returns the current access token or nothing', async () => {
  assert.deepEqual(await flows.authHeader(fakeClient({ getSession: { data: { session: { access_token: 't1' } } } })), { Authorization: 'Bearer t1' });
  assert.deepEqual(await flows.authHeader(fakeClient({ getSession: { data: { session: null } } })), {});
});
