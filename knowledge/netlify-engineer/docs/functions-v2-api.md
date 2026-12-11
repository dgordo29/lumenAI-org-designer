# Netlify Functions v2 API
Source: https://docs.netlify.com/build/functions/overview/ , https://docs.netlify.com/build/functions/api/ , https://docs.netlify.com/build/functions/configuration/
Retrieved: 2026-12-11

## Handler shape
- A function file in `netlify/functions/` default-exports a handler that takes a web-standard `Request` and a Netlify `Context` and returns a `Response` (or a Promise of one):
  `export default async (req, context) => new Response("ok")`.
- Alternative "Fetchable" form: `export default { fetch(req, context) {...} }`.
- `.mts` / `.mjs` files are treated as ES modules. The functions Node runtime follows the build's Node version (with a documented fallback, Node 24 at retrieval).
- Configuration lives in a named `config` export in the same file: `export const config = { path: "/api/x", ... }`.

## Config fields (from the API reference)
| Field | Meaning | LumenAI note |
|---|---|---|
| `path` | URL path(s) the function serves; URLPattern syntax, e.g. `/api/runs/:id`, values in `context.params` | use `/api/...` paths |
| `excludedPath` | paths to exclude from a wildcard `path` | |
| `method` | allowed HTTP method(s) | `"POST"` for mutations |
| `preferStatic` | let a static file win over the function for the same path | |
| `rateLimit` | code-based rate limit rule (see `rate-limiting.md`) | 2 rules max on Free |
| `schedule` | cron expression; makes it a scheduled function. **Mutually exclusive with `path`** | |
| `background` | `true` makes it a background function | |
| `memory`, `vcpu` | compute size | **credit-based Pro/Enterprise only** |
| `region` | deploy region | **Pro/Enterprise only**; default region is `cmh` (Ohio) |

Setting a custom `path` **removes** the default `/.netlify/functions/<name>` URL, so the function is only reachable on the configured path.

## Context object
`context` exposes: `account`, `cookies` (get/set/delete helper), `deploy` (`context`, `id`, `published`), `geo`, `ip`, `params`, `requestId`, `server.region`, `site`, `waitUntil(promise)` and `user`.
- `context.user` is the **Netlify** login of a visitor (available to functions deployed on or after 5 Oct 2026, per the API page) - not Netlify Identity and not Supabase. Ignore it in LumenAI.
- `waitUntil` lets work continue after the response is sent; the docs note billing covers the full duration.
- `context.cookies.set()` adds `Set-Cookie` to the response.

## Minimal v2 example
```js
export default async (req, context) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const body = await req.json();
  return Response.json({ ok: true, id: context.requestId });
};
export const config = { path: "/api/echo", method: "POST" };
```

## What this means for LumenAI
- All LumenAI functions use this shape (doc 04 agrees). Because the handler is just `Request -> Response`, it can be unit-tested in plain Node 22 by importing the default export and calling it with `new Request(...)` - see `examples/01-diagnostic-start.mjs`.
- **Contradiction with docs/04-architecture.md**: its limits table marks memory "1024-4096 MB via memory/vcpu" as configurable and line ~103 lists `memory` and `region` in the config export. The configuration page says memory/vCPU configuration is for credit-based **Pro/Enterprise** and region selection for Pro/Enterprise. On the Free plan (D-13), assume the defaults: 1024 MB, region `cmh`. (Round-two brief, 2026-12-11: memory and region settings are not available on Free; don't put them in function `config`.)
- Use `path` for every HTTP function so the `/.netlify/functions/...` URL is not an extra unthrottled entry point; rate-limit rules also require `path`.
- Use the verified Supabase `sub` (D-07) for identity, never `context.user`, `context.ip` or cookies set by others.
- Functions must set their own security headers; static `[[headers]]` rules do not apply to them (see `custom-headers.md`).
