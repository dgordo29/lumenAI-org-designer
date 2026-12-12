// 03-browser-auth-flows.mjs
// Reference browser-side sign-in flows for /signin (D-43): sign up, sign in, sign out, forgot
// password, set a new password, and Continue with Google. NOT app code: the real module will be
// written under site/ by the frontend-engineer from this design. The Supabase client is injected
// so the logic runs under node --test with a fake; in the app it is:
//   import { createClient } from '@supabase/supabase-js';
//   const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY,
//     { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true } });
// Only the project URL and the publishable key ever reach the browser (D-41).
//
// Sources (official docs sources, retrieved 2026-12-12; see ../docs/supabase-auth-flows.md):
// auth/passwords (signUp with emailRedirectTo, resetPasswordForEmail with redirectTo, updateUser,
// "doesn't reveal whether an account exists"), auth/redirect-urls (allow list), supabase-js
// reference index (signInWithOAuth, signOut, exchangeCodeForSession). The Google sign-in guide
// could not be fetched here; see the doc note before relying on its details.
//
// Verified: `node --test knowledge/supabase-auth-engineer/examples/03-browser-auth-flows.test.mjs`
// on Node 22.23.5, 2026-12-12: 10 passed, 0 failed (fake client; no live project).

export const ROUTES = {
  afterSignIn: '/diagnostic',
  confirmed: '/signin?confirmed=1',
  updatePassword: '/signin?mode=update-password',
  oauthReturn: '/signin?mode=callback',
};

// One message for every sign-in failure, so the page never says which part was wrong.
const GENERIC_SIGNIN = "That email and password don't match an account, or the email isn't confirmed yet.";
const RESET_SENT = 'If an account uses that email, a reset link is on its way.';

function url(origin, path) {
  const o = new URL(origin);
  if (o.protocol !== 'https:' && o.hostname !== 'localhost' && o.hostname !== '127.0.0.1') throw new Error('origin must be https');
  return new URL(path, o.origin).toString();
}
const email = (e) => String(e ?? '').trim().toLowerCase();

export async function signUp(supabase, { emailAddress, password, origin }) {
  const { error } = await supabase.auth.signUp({
    email: email(emailAddress), password,
    options: { emailRedirectTo: url(origin, ROUTES.confirmed) },   // must be on the redirect allow list
  });
  // With email confirmation on, a repeat sign-up looks the same as a new one, so show one message.
  // Show the server's text only for a weak password (error code to confirm on a real project);
  // anything else gets one generic message so the page can't be used to probe for accounts.
  if (error) return { ok: false, message: error.code === 'weak_password' ? error.message : 'Sign-up failed. Check the email and try again.' };
  return { ok: true, message: 'Check your email to confirm your account, then sign in.' };
}

export async function signIn(supabase, { emailAddress, password }) {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email(emailAddress), password });
  if (error || !data?.session) return { ok: false, message: GENERIC_SIGNIN };
  return { ok: true, next: ROUTES.afterSignIn };
}

export async function continueWithGoogle(supabase, { origin }) {
  // Supabase redirects to Google, then back to Supabase's /auth/v1/callback, then to redirectTo.
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: url(origin, ROUTES.oauthReturn) } });
  return error ? { ok: false, message: 'Google sign-in could not start. Try again.' } : { ok: true };
}

export async function signOut(supabase) {
  // scope 'local' signs out this device only; the console's Sign out everywhere uses 'global'.
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  return { ok: !error };
}

export async function requestPasswordReset(supabase, { emailAddress, origin }) {
  await supabase.auth.resetPasswordForEmail(email(emailAddress), { redirectTo: url(origin, ROUTES.updatePassword) });
  return { ok: true, message: RESET_SENT };   // same answer whether or not the account exists
}

export async function setNewPassword(supabase, { password }) {
  const { error } = await supabase.auth.updateUser({ password });
  return error ? { ok: false, message: error.message } : { ok: true, next: ROUTES.afterSignIn };
}

/** Bearer header for calls to /api/*: always the current access token, never a stored copy. */
export async function authHeader(supabase) {
  const { data } = await supabase.auth.getSession();
  const t = data?.session?.access_token;
  return t ? { Authorization: `Bearer ${t}` } : {};
}
