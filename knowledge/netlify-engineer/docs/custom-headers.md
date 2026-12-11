# Custom headers (_headers and netlify.toml)
Source: https://docs.netlify.com/manage/routing/headers/
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-18

## Two ways to set headers
1. A plain-text `_headers` file in the **publish directory**:
   ```
   /*
     X-Content-Type-Options: nosniff
   /sw.js
     Cache-Control: no-cache
   ```
2. `[[headers]]` tables in `netlify.toml`:
   ```toml
   [[headers]]
     for = "/*"
     [headers.values]
       X-Content-Type-Options = "nosniff"
   ```
- Both use path patterns with wildcards (`*`) and placeholders (`:name`).
- Wildcards (`*`) can appear anywhere in a segment; placeholders (`:name`) only at the start of a segment; not both in one segment.
- Multi-value headers: in `_headers` repeat the field name; in `netlify.toml` use a multi-line string. Either way Netlify collapses the lines into one header. The docs' example `'''max-age=0,\n no-cache,...'''` becomes `cache-control: max-age=0,no-cache,no-store,must-revalidate` - the separators you write (`,` there, `;` for CSP) are kept, line breaks and indentation are not, so every CSP directive must end with `;`.
- Header rules are global for all builds and deploy contexts. The documented workaround is to copy a context-specific file to `_headers` in that context's build command.
- Ignored (Netlify sets them itself): `Accept-Ranges`, `Age`, `Allow`, `Alt-Svc`, `Connection`, `Content-Encoding`, `Content-Length`, `Content-Range`, `Date`, `Location` (use redirects), `Server`, `Set-Cookie` (may be overridden by Netlify cookie handling), `Trailer`, `Transfer-Encoding`, `Upgrade`.
- Basic-auth password headers are a Pro/Enterprise feature.

## The important limit
**Custom headers apply only to files Netlify serves from its own backing store.** For proxied content or any URL handled by a function or edge function, "custom headers won't be applied"; the function must return the headers itself.

## Function-side header helper (pattern)
```js
const API_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
export const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...API_HEADERS, ...extra } });
```

## What this means for LumenAI
- Pick **one** place for static headers. D-12's deny-list blocks both `netlify.toml` and `_headers` from console edits, so either is safe from the console; using `netlify.toml` keeps headers next to the functions config. If `site/_headers` is used, remember the console path guard must deny `_headers` anywhere, because `site/**` is otherwise allowed (handled in `knowledge/security-engineer/examples/01-path-guard.mjs`).
- The CSP and security headers from `knowledge/security-engineer/examples/02-security-headers.toml` cover static files only. Every `/api/*` function returns through a helper like the one above so API responses get `no-store` and `nosniff`.
- `Set-Cookie` for the console session must be set by the function (`context.cookies.set` or a header on the Response), never via `_headers`.
- Headers are global across contexts, so to trial a stricter CSP either ship it as `Content-Security-Policy-Report-Only` first, or use the copy-`_headers`-per-context workaround (which needs a build command; LumenAI's build is minimal, so Report-Only is simpler).
- Resolved by D-18: docs 03/04/06 showed `connect-src 'self'`, which would block Supabase Auth. The CSP is `connect-src 'self' https://YOUR-PROJECT-REF.supabase.co wss://YOUR-PROJECT-REF.supabase.co`, placed in `site/_headers` (the publish dir; the build guide's `public/_headers`). The owner replaces `YOUR-PROJECT-REF` at deploy time. `_headers` doesn't apply to function responses, so each function still sets its own headers (see security-engineer `content-security-policy.md`).
