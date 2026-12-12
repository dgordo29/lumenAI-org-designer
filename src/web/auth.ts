// Browser auth module (D-41, D-43). Wraps supabase-js. Only the project URL and the publishable key
// reach the browser, fetched from GET /api/config. No secret key anywhere in src/.
// Reference: knowledge/supabase-auth-engineer/examples/03-browser-auth-flows.mjs.
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

export const SIGNIN_PATH = '/signin/';
export const DEFAULT_NEXT = '/diagnose/'; // the real route; /diagnostic is only a 301 (netlify.toml)

// One message for every sign-in failure, so the page can't be used to probe which emails have accounts.
export const MESSAGES = {
  signIn: "That email and password don't match an account, or the email isn't confirmed yet.",
  signUp: 'Check your email to confirm your account, then sign in.',
  signUpFailed: 'Sign-up failed. Check the email and try again.',
  resetSent: 'If an account uses that email, a reset link is on its way.',
  google: 'Google sign-in could not start. Try again.',
  updatePassword: 'Your password could not be changed. Open the link in the email again, or request a new one.',
} as const;

export interface BrowserConfig { supabaseUrl: string; supabasePublishableKey: string }
export type Result = { ok: true; message?: string; next?: string } | { ok: false; message: string };

/** Build/run-time guard: the browser may only hold an https project URL and a publishable key. */
export function assertBrowserConfig(c: BrowserConfig): BrowserConfig {
  let u: URL;
  try { u = new URL(c.supabaseUrl); } catch { throw new Error('Supabase URL is not a URL'); }
  if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') throw new Error('Supabase URL must use https');
  if (typeof c.supabasePublishableKey !== 'string' || !c.supabasePublishableKey.startsWith('sb_publishable_')) {
    throw new Error('Browser key must be a publishable key (sb_publishable_...)');
  }
  return { supabaseUrl: u.origin, supabasePublishableKey: c.supabasePublishableKey };
}

/** Only same-origin absolute paths are allowed as a post-sign-in target (no open redirect). */
export function safeNext(next: string | null | undefined, fallback: string = DEFAULT_NEXT): string {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//') || next.includes('\\') || /[\u0000-\u001f]/.test(next)) return fallback;
  try {
    const u = new URL(next, 'https://x.invalid');
    if (u.origin !== 'https://x.invalid') return fallback;
    // Re-check AFTER normalization: '/.//evil.com', '/a/..//evil.com' and '/%2e//evil.com' all normalize to
    // '//evil.com', a protocol-relative URL that location.assign() would follow off-site (open redirect).
    const out = u.pathname + u.search + u.hash;
    if (!out.startsWith('/') || out.startsWith('//') || out.includes('\\')) return fallback;
    return out;
  } catch { return fallback; }
}

const email = (e: unknown) => String(e ?? '').trim().toLowerCase();
const siteUrl = (origin: string, path: string) => new URL(path, origin).toString();

let clientPromise: Promise<SupabaseClient> | null = null;

/** Fetches /api/config once and builds the singleton client (PKCE, session in the browser, URL detection on). */
export function getClient(): Promise<SupabaseClient> {
  clientPromise ??= (async () => {
    const res = await fetch('/api/config', { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error('Sign-in is not available right now.');
    const cfg = assertBrowserConfig((await res.json()) as BrowserConfig);
    const client = createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
      auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
    });
    // Awaiting getSession() waits for supabase-js to finish initialising, which includes exchanging a ?code= from
    // an OAuth, confirmation or recovery link (PKCE) and removing it from the URL.
    await client.auth.getSession();
    return client;
  })();
  clientPromise.catch(() => { clientPromise = null; }); // allow a retry after a failed config fetch
  return clientPromise;
}

/** Test hook: inject a client or reset the singleton. */
export function _setClientForTests(c: SupabaseClient | null) { clientPromise = c ? Promise.resolve(c) : null; }

export async function signUp(input: { email: string; password: string }, origin = location.origin): Promise<Result> {
  try {
    const sb = await getClient();
    const { error } = await sb.auth.signUp({
      email: email(input.email), password: input.password,
      options: { emailRedirectTo: siteUrl(origin, `${SIGNIN_PATH}?confirmed=1`) },
    });
    // With email confirmation on, a repeat sign-up looks like a new one. Show the server text only for a weak password.
    if (error) return { ok: false, message: error.code === 'weak_password' ? error.message : MESSAGES.signUpFailed };
    return { ok: true, message: MESSAGES.signUp };
  } catch { return { ok: false, message: MESSAGES.signUpFailed }; }
}

export async function signInWithPassword(input: { email: string; password: string }, next?: string | null): Promise<Result> {
  try {
    const sb = await getClient();
    const { data, error } = await sb.auth.signInWithPassword({ email: email(input.email), password: input.password });
    if (error || !data?.session) return { ok: false, message: MESSAGES.signIn };
    return { ok: true, next: safeNext(next) };
  } catch { return { ok: false, message: MESSAGES.signIn }; }
}

export async function continueWithGoogle(next?: string | null, origin = location.origin): Promise<Result> {
  try {
    const sb = await getClient();
    const redirectTo = siteUrl(origin, `${SIGNIN_PATH}?next=${encodeURIComponent(safeNext(next))}`);
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
    return error ? { ok: false, message: MESSAGES.google } : { ok: true };
  } catch { return { ok: false, message: MESSAGES.google }; }
}

export async function signOut(): Promise<Result> {
  try {
    const sb = await getClient();
    const { error } = await sb.auth.signOut({ scope: 'local' });
    return error ? { ok: false, message: 'Sign-out failed. Try again.' } : { ok: true };
  } catch { return { ok: false, message: 'Sign-out failed. Try again.' }; }
}

/** Forgot password. Same answer whether or not the account exists. */
export async function requestPasswordReset(emailAddress: string, origin = location.origin): Promise<Result> {
  try {
    const sb = await getClient();
    await sb.auth.resetPasswordForEmail(email(emailAddress), { redirectTo: siteUrl(origin, `${SIGNIN_PATH}?mode=reset`) });
  } catch { /* same answer */ }
  return { ok: true, message: MESSAGES.resetSent };
}

/** Set a new password after the recovery link (needs the recovery session that the code exchange created). */
export async function setNewPassword(password: string, next?: string | null): Promise<Result> {
  try {
    const sb = await getClient();
    const { error } = await sb.auth.updateUser({ password });
    if (error) return { ok: false, message: error.code === 'weak_password' ? error.message : MESSAGES.updatePassword };
    return { ok: true, next: safeNext(next) };
  } catch { return { ok: false, message: MESSAGES.updatePassword }; }
}

export type AuthEvent = 'INITIAL_SESSION' | 'SIGNED_IN' | 'SIGNED_OUT' | 'TOKEN_REFRESHED' | 'USER_UPDATED' | 'PASSWORD_RECOVERY';

/** Subscribes to session changes; returns an unsubscribe function. */
export async function onAuthChange(cb: (event: AuthEvent | string, session: Session | null) => void): Promise<() => void> {
  const sb = await getClient();
  // Callback must not await supabase calls (supabase-js deadlock note): defer.
  const { data } = sb.auth.onAuthStateChange((event, session) => { setTimeout(() => cb(event, session), 0); });
  return () => data.subscription.unsubscribe();
}

export async function getSession(): Promise<Session | null> {
  try { return (await (await getClient()).auth.getSession()).data.session ?? null; } catch { return null; }
}

/** Current access token or null. supabase-js refreshes it when it is close to expiry. */
export async function getAccessToken(): Promise<string | null> {
  return (await getSession())?.access_token ?? null;
}

/** fetch() for /api/*: adds the Bearer token. A 401 triggers one session refresh and one retry. */
export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const run = async (token: string | null) => {
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return fetch(input, { ...init, headers });
  };
  const res = await run(await getAccessToken());
  if (res.status !== 401) return res;
  try {
    const { data } = await (await getClient()).auth.refreshSession();
    return data.session ? run(data.session.access_token) : res;
  } catch { return res; }
}

/** Where to send someone who needs to sign in, keeping their place. */
export function signInUrl(next: string = location.pathname + location.search): string {
  return `${SIGNIN_PATH}?next=${encodeURIComponent(safeNext(next))}`;
}
