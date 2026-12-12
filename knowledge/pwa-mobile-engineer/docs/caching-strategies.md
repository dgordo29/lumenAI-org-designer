# Cache API and caching strategies
Source: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching
https://developer.mozilla.org/en-US/docs/Web/API/Cache
https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-26

## Building blocks
- **Fetch API**: `fetch()`, `Request`, `Response`, available in pages and SWs.
- **fetch event**: fires for explicit `fetch()` calls *and* implicit loads (navigations, scripts, CSS, images) from controlled pages. Calling `event.respondWith()` supplies the response. **If you don't call it, the request goes to the network as if no SW existed.**
- **Cache API** (`caches.open(name)`, `cache.addAll(urls)`, `cache.put(req, res)`, `caches.match(req)`, `caches.keys()`, `caches.delete(name)`): persistent `Request` -> `Response` storage, usable from both page and SW. Matching uses URL and headers like HTTP; `{ ignoreSearch: true }` ignores the query string.
- `Response` bodies are streams and can be read **once**. To cache and return, `cache.put(req, res.clone())` and return the original.
- MDN: caching is "never appropriate" for some requests, such as **POST**.

## When to cache
- `install` (precache): resources the app needs for this version. If `cache.addAll` fails, install fails.
- `fetch`: cache network responses as they arrive.
- On user request (download for later), or periodically (Periodic Background Sync, limited support).
- Note: SW install is not PWA install. The SW installs for every visitor, installed or not.

## Strategies (MDN names)
| Strategy | Algorithm | Good for |
|---|---|---|
| Cache first (with precache) | cache hit -> return; else network, cache if `ok` | Versioned shell assets that don't change within a version |
| Cache first with refresh (stale-while-revalidate) | return cache immediately, fetch in background and update cache | Responsiveness matters, freshness somewhat |
| Network first | network; on success update cache; on failure use cache | Freshness matters but stale beats nothing |
| Network only | never touch the cache | Data where an outdated answer is worse than none |

MDN's cache-first sample still falls back to the network for precached URLs, because the browser or the user can clear caches. The network-first sample catches `fetch()` rejection (a network error), not HTTP 4xx/5xx.

## Eviction and cleanup
- Caches have limited, browser-specific quotas and may be evicted (rare); users can clear them.
- Delete old cache versions in `activate`, when no older SW is still running.

## Safe-caching rules (derived from the above for an authenticated app)
- Only intercept `GET`. Return early (no `respondWith`) for everything else.
- Only cache same-origin `res.ok` responses with `res.type === 'basic'`. Skip opaque cross-origin responses.
- Never cache responses that could hold user data: API and function responses, requests with an `Authorization` header, or responses with `Cache-Control: no-store`/`private`.

## What this means for LumenAI
| Request | Strategy |
|---|---|
| Navigations | Network first with fallback to precached shell, then `offline.html` |
| Precached shell, `sample/report.json`, icons (never the wage snapshot: server-only, D-36) | Cache first from `precache-<VERSION>` |
| Other same-origin static assets | Cache first (or SWR) into `static-<VERSION>` |
| `/api/*`, `/.netlify/functions/*` | **Network only**, never `cache.put`; offline -> synthetic `503 {"error":{"code":"offline","message":"..."}}` JSON (D-44, 2026-12-12) |
| non-GET, `/console*`, Supabase auth (`*.supabase.co`, cross-origin) | Not intercepted |

The task brief describes `/api/` as "network-first, never cache user data". Network-first with no cache write is in practice network-only plus an offline JSON fallback. That is what we implement, matching the agent role ("Never cache `/api/*`"). Approved by the owner as **D-26** (2026-12-11): `/api/*` is network-only, never cached, and offline returns a 503 JSON error.
