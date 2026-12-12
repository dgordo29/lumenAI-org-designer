# Sign-up, sign-in, password reset, Google, redirects and sessions

**Sources** (official Supabase docs, read from the docs sources in the supabase/supabase repo because supabase.com does not resolve from this build environment). **Retrieved:** 2026-12-12.
- Password-based auth: https://supabase.com/docs/guides/auth/passwords (`apps/docs/content/guides/auth/passwords.mdx`)
- Redirect URLs: https://supabase.com/docs/guides/auth/redirect-urls (`.../auth/redirect-urls.mdx`)
- User sessions: https://supabase.com/docs/guides/auth/sessions (`.../auth/sessions.mdx`)
- Server-side client: https://supabase.com/docs/guides/auth/server-side/creating-a-client (`.../auth/server-side/creating-a-client.mdx`)
- supabase-js reference index: `apps/docs/spec/supabase_js_v2.yml` (method list only; the per-method pages were not fetched)
- **Not fetched:** "Login with Google", https://supabase.com/docs/guides/auth/social-login/auth-google. Its docs source path wasn't found in the repo and supabase.com is blocked here. The Google notes below come from web-search summaries of that page and are marked **unverified**: read the page before configuring Google.

## Email and password
- Sign up: `supabase.auth.signUp({ email, password, options: { emailRedirectTo } })`. The redirect "must be configured as a Redirect URL". Without one, the user goes to the Site URL.
- Sign in: `signInWithPassword({ email, password })`. Sign out: `signOut()`.
- Forgot password: `resetPasswordForEmail(email, { redirectTo })` → the user lands on a change-password page and the app calls `updateUser({ password })`. "To prevent user enumeration, `resetPasswordForEmail()` doesn't reveal whether an account exists"; the UI must say the same thing either way.
- PKCE variant: the email template links to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=...`, and the app exchanges the token before showing the form. We use supabase-js in the browser with `flowType: 'pkce'` and `detectSessionInUrl: true` (the supabase-js default flow type wasn't checked here, so set it explicitly).

## Google (unverified, see above)
- Call `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })` (owner requirement, D-43).
- In Google Cloud: create an OAuth client (web application); Authorized JavaScript origins = the site origin; Authorized redirect URI = **`https://<project-ref>.supabase.co/auth/v1/callback`** (Supabase's callback, not the app's page). Then enable Google in Supabase Auth > Providers with the client ID and secret. The Google client secret lives only in the Supabase dashboard, never in Netlify or the repo.

## Redirect URLs
- Allowed redirect URLs are set in Auth > URL Configuration; the Site URL is the fallback when no allowed URL matches.
- Wildcards: `*` (no `.` or `/`), `**` (anything), `?`. The docs recommend "the exact redirect URL path for your site URL in production".
- For Netlify the docs suggest adding `http://localhost:3000/**` and `https://**--<site>.netlify.app/**` for previews. **LumenAI choice:** production exact URLs plus localhost for development only. Deploy previews get no production secrets (doc 07), so they don't need sign-in redirects.

## Sessions
- Access token (JWT) plus a single-use refresh token; access tokens are "usually between 5 minutes and 1 hour"; supabase-js refreshes them automatically (`autoRefreshToken` defaults to true).
- Time-boxed sessions, inactivity timeouts and single-session-per-user are **Pro plan and up**, enforced only when the session is next refreshed. So the console's 15-minute idle and 8-hour limits are enforced by our functions in Blobs (D-48; example 02).
- Server-side clients: `persistSession: false`, `autoRefreshToken: false`, `detectSessionInUrl: false` (from the supabase-js reference example for server use).
