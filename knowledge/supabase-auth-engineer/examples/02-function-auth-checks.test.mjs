// Run: node --test knowledge/supabase-auth-engineer/examples/02-function-auth-checks.test.mjs
// Fakes stand in for supabase.auth.getClaims and the profiles read; no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AuthError, bearerToken, requireUser, requireSuperAdmin, lastSignInAt, requireRecentSignIn,
  checkConsoleSession, assertBrowserConfig, CONSOLE_IDLE_MS, CONSOLE_ABSOLUTE_MS,
} from './02-function-auth-checks.mjs';

const NOW = 1_800_000_000;
const UID = '123e4567-e89b-12d3-a456-426614174000';
const TOKEN = 'aaa.bbb.ccc';
const H = { Authorization: `Bearer ${TOKEN}` };
const claims = (over = {}) => ({ sub: UID, role: 'authenticated', aud: 'authenticated', exp: NOW + 600, is_anonymous: false,
  session_id: 's-1', amr: [{ method: 'password', timestamp: NOW - 60 }], ...over });
const okClaims = (c) => async () => ({ data: { claims: c }, error: null });

const rejects = async (p, status, code) => {
  await assert.rejects(p, (e) => e instanceof AuthError && e.status === status && e.code === code);
};

test('bearerToken: accepts a JWT-shaped bearer token from a plain object or Headers', () => {
  assert.equal(bearerToken(H), TOKEN);
  assert.equal(bearerToken(new Headers(H)), TOKEN);
  assert.equal(bearerToken({ authorization: `Bearer ${TOKEN}` }), TOKEN);
});
test('bearerToken: missing, wrong scheme, or not three parts -> 401', () => {
  for (const h of [{}, { Authorization: TOKEN }, { Authorization: 'Basic abc' }, { Authorization: 'Bearer abc' }, { Authorization: 'Bearer a.b.c d' }]) {
    assert.throws(() => bearerToken(h), (e) => e.status === 401 && e.code === 'unauthenticated');
  }
});

test('requireUser: valid token returns the user id from sub', async () => {
  const u = await requireUser(H, { getClaims: okClaims(claims()), nowS: NOW });
  assert.equal(u.userId, UID);
});
test('requireUser: getClaims error or throw -> 401', async () => {
  await rejects(requireUser(H, { getClaims: async () => ({ data: null, error: new Error('bad sig') }), nowS: NOW }), 401, 'unauthenticated');
  await rejects(requireUser(H, { getClaims: async () => { throw new Error('jwks down'); }, nowS: NOW }), 401, 'unauthenticated');
});
test('requireUser: anonymous Supabase users are rejected', async () => {
  await rejects(requireUser(H, { getClaims: okClaims(claims({ is_anonymous: true })), nowS: NOW }), 401, 'unauthenticated');
});
test('requireUser: anon or service_role tokens are rejected', async () => {
  await rejects(requireUser(H, { getClaims: okClaims(claims({ role: 'anon', aud: 'anon' })), nowS: NOW }), 401, 'unauthenticated');
  await rejects(requireUser(H, { getClaims: okClaims(claims({ role: 'service_role' })), nowS: NOW }), 401, 'unauthenticated');
});
test('requireUser: expired token, or sub that is not a UUID -> 401', async () => {
  await rejects(requireUser(H, { getClaims: okClaims(claims({ exp: NOW })), nowS: NOW }), 401, 'unauthenticated');
  await rejects(requireUser(H, { getClaims: okClaims(claims({ sub: 'admin' })), nowS: NOW }), 401, 'unauthenticated');
});

test('requireSuperAdmin: role read from profiles with the caller token', async () => {
  const seen = [];
  const u = await requireSuperAdmin(H, { getClaims: okClaims(claims()), nowS: NOW,
    readOwnRole: async (token, id) => { seen.push([token, id]); return 'super_admin'; } });
  assert.equal(u.role, 'super_admin');
  assert.deepEqual(seen, [[TOKEN, UID]]);
});
test('requireSuperAdmin: role user, missing row or read error -> 403', async () => {
  for (const readOwnRole of [async () => 'user', async () => null, async () => { throw new Error('db'); }]) {
    await rejects(requireSuperAdmin(H, { getClaims: okClaims(claims()), nowS: NOW, readOwnRole }), 403, 'forbidden');
  }
});
test('requireSuperAdmin: a role claim inside the token is ignored', async () => {
  await rejects(requireSuperAdmin(H, { getClaims: okClaims(claims({ user_role: 'super_admin', app_metadata: { role: 'super_admin' } })), nowS: NOW,
    readOwnRole: async () => 'user' }), 403, 'forbidden');
});
test('requireSuperAdmin: still needs a valid user first', async () => {
  await rejects(requireSuperAdmin({}, { getClaims: okClaims(claims()), nowS: NOW, readOwnRole: async () => 'super_admin' }), 401, 'unauthenticated');
});

test('lastSignInAt: newest real sign-in, token_refresh ignored', () => {
  assert.equal(lastSignInAt([{ method: 'password', timestamp: 100 }, { method: 'token_refresh', timestamp: 900 }, { method: 'oauth', timestamp: 300 }]), 300);
  assert.equal(lastSignInAt([{ method: 'token_refresh', timestamp: 900 }]), null);
  assert.equal(lastSignInAt(undefined), null);
});
test('requireRecentSignIn: password or Google sign-in within 900 s passes', () => {
  assert.equal(requireRecentSignIn(claims(), { nowS: NOW }), NOW - 60);
  assert.ok(requireRecentSignIn(claims({ amr: [{ method: 'oauth', timestamp: NOW - 900 }] }), { nowS: NOW }));
});
test('requireRecentSignIn: 901 s old, refresh-only, or missing amr -> 401 reauth_required', () => {
  for (const amr of [[{ method: 'password', timestamp: NOW - 901 }], [{ method: 'token_refresh', timestamp: NOW }], undefined, [{ method: 'anonymous', timestamp: NOW }]]) {
    assert.throws(() => requireRecentSignIn(claims({ amr }), { nowS: NOW }), (e) => e.status === 401 && e.code === 'reauth_required');
  }
});
test('requireRecentSignIn: a timestamp far in the future is refused', () => {
  assert.throws(() => requireRecentSignIn(claims({ amr: [{ method: 'password', timestamp: NOW + 3600 }] }), { nowS: NOW }), /Sign in again/);
});

test('checkConsoleSession: 15 minutes idle and 8 hours absolute', () => {
  const t = NOW * 1000;
  assert.ok(checkConsoleSession({ nowMs: t, lastSeenMs: t - CONSOLE_IDLE_MS, signedInAtMs: t - 1000 }));
  assert.throws(() => checkConsoleSession({ nowMs: t, lastSeenMs: t - CONSOLE_IDLE_MS - 1, signedInAtMs: t - 1000 }), (e) => e.code === 'session_expired');
  assert.throws(() => checkConsoleSession({ nowMs: t, lastSeenMs: t, signedInAtMs: t - CONSOLE_ABSOLUTE_MS - 1 }), (e) => e.code === 'session_expired');
  assert.ok(checkConsoleSession({ nowMs: t, lastSeenMs: undefined, signedInAtMs: t - 1000 }), 'first request of a session');
});

test('AuthError body uses the app error shape', () => {
  assert.deepEqual(new AuthError(401, 'reauth_required', 'x').toBody(), { error: { code: 'reauth_required', message: 'x' } });
});

test('assertBrowserConfig: only https URL plus a publishable key', () => {
  assert.ok(assertBrowserConfig({ url: 'https://abcd.supabase.co', key: 'sb_publishable_xyz' }));
  assert.throws(() => assertBrowserConfig({ url: 'https://abcd.supabase.co', key: 'sb_secret_xyz' }), /publishable/);
  assert.throws(() => assertBrowserConfig({ url: 'https://abcd.supabase.co', key: 'eyJhbGciOi.legacy' }), /publishable/);
  assert.throws(() => assertBrowserConfig({ url: 'http://abcd.supabase.co', key: 'sb_publishable_xyz' }), /https/);
  assert.throws(() => assertBrowserConfig({ url: 'not a url', key: 'sb_publishable_xyz' }), /not a URL/);
});
