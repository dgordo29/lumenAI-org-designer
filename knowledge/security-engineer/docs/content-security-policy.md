# Content Security Policy and HTTP security headers
Source: https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html , https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-18

## CSP basics (CSP cheat sheet)
- Deliver CSP as an HTTP response header; send it on all responses, not only the HTML page.
- `Content-Security-Policy-Report-Only` lets you test a policy without blocking.
- A `<meta http-equiv>` CSP cannot use `frame-ancestors`, `sandbox` or reporting - another reason to prefer the header.
- **Strict CSP** = nonces or hashes plus `'strict-dynamic'`, with `object-src 'none'` and `base-uri 'none'`. Useful when you must allow some inline script.
- The cheat sheet's "basic" policy: `default-src 'self'; frame-ancestors 'self'; form-action 'self';` and a tighter one: `default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'self'; frame-ancestors 'self'; form-action 'self';`
- `frame-ancestors` does not fall back to `default-src` and obsoletes `X-Frame-Options` in supporting browsers.
- `report-to` is the current reporting directive; `report-uri` is deprecated. `prefetch-src` and `plugin-types` were removed from the spec.
- `upgrade-insecure-requests` rewrites http subresource URLs to https.
- Refactor inline event handlers (`onclick=`) into `addEventListener` so `script-src` needs no `'unsafe-inline'`.
- CSP is defense in depth, not a replacement for output encoding and input validation.

## Other headers (HTTP Headers cheat sheet recommendations)
| Header | Recommended value | Note |
|---|---|---|
| `X-Content-Type-Options` | `nosniff` | stops MIME sniffing |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | |
| `X-Frame-Options` | `DENY` | legacy; prefer CSP `frame-ancestors` |
| `X-XSS-Protection` | `0` | the old filter is disabled on purpose |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains; preload` | read carefully first: a long max-age plus a certificate problem locks users out; check hstspreload.org before `preload` |
| `Cross-Origin-Opener-Policy` | `same-origin` | isolates the browsing context group |
| `Cross-Origin-Embedder-Policy` | `require-corp` | blocks cross-origin resources without CORP/CORS - test before enabling |
| `Cross-Origin-Resource-Policy` | `same-site` | |
| `Permissions-Policy` | e.g. `geolocation=(), camera=(), microphone=()` | disable features the site does not use |
| `Cache-Control` | `no-store` for sensitive responses | `no-cache` still stores (revalidates). The Cache API ignores HTTP caching headers, so a service worker must explicitly exclude sensitive responses |
| `Server`, `X-Powered-By` | remove or make generic | |

## What this means for LumenAI
- **Resolved by D-18**: `docs/03-pwa-installability.md` (line ~340), `docs/04-architecture.md` (line ~94) and `docs/06-access-and-cost-control.md` (line ~197) proposed `connect-src 'self'`, which would block sign-in because D-07 makes the browser talk to Supabase Auth directly. The decided policy is `connect-src 'self' https://YOUR-PROJECT-REF.supabase.co wss://YOUR-PROJECT-REF.supabase.co` (`wss:` for Realtime, which the Auth client may open). The placeholder lives in `site/_headers` (the build guide calls it `public/_headers`); the owner replaces it at deploy time. `_headers` doesn't apply to function responses, so each function sets its own headers. Example 02 tests both origins.
- The PWA needs `manifest-src 'self'` and `worker-src 'self'` (both fall back to `default-src`, so with `default-src 'none'` they must be explicit).
- Netlify `[[headers]]` / `_headers` rules **do not apply to function responses** (see `knowledge/netlify-engineer/docs/custom-headers.md`). `/api/*` functions must set their own `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, and `Content-Type: application/json`.
- The service worker must never put `/api/*` responses into the Cache API (the cheat sheet's Cache API warning), because diagnostic results and console data are user-specific.
- Leave COEP off unless needed: it adds breakage risk and LumenAI does not need cross-origin isolation.
- Start with HSTS without `preload`; only add preload once the custom domain is final. Netlify serves HTTPS by default.
- A full line-by-line config is in `examples/02-security-headers.toml`.
