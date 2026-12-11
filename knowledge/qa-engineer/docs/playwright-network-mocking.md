# Playwright network mocking: page.route, route.fulfill, routeFromHAR
Source: https://playwright.dev/docs/mock ; https://playwright.dev/docs/api/class-browsercontext (route)
Retrieved: 2026-12-11

## Mock a request
```js
await page.route('*/**/api/v1/fruits', async route => {
  await route.fulfill({ json: [{ name: 'Strawberry', id: 21 }] });
});
await page.goto('/');               // register routes BEFORE navigating
```
- Any HTTP/HTTPS request the page makes (fetch, XHR) can be tracked, modified or mocked.
- With `route.fulfill()` the real API is never called (visible in the trace).
- `route.fulfill({ status, headers, contentType, body | json | path })`; `route.abort()`;
  `route.continue({ headers, postData })`.
- `route.request()` gives `method()`, `postDataJSON()`, `headers()` – assert what the page sent.
- Once a route is registered, every matching request **stalls** until it is continued, fulfilled
  or aborted (BrowserContext.route docs).
- `context.route()` applies to every page in the context. It **does not intercept requests a
  service worker handles**; the docs recommend disabling service workers when mocking.

## Modify a real response
```js
await page.route('*/**/api/v1/fruits', async route => {
  const response = await route.fetch();
  const json = await response.json();
  json.push({ name: 'Loquat', id: 100 });
  await route.fulfill({ response, json });
});
```

## HAR record and replay
- `page.routeFromHAR(path, { url, update })` / `context.routeFromHAR(...)`.
  `update: true` records (creates/updates the HAR from real traffic); `update: false` replays.
- Replay matches URL and method strictly; for POST it also matches the **payload** strictly.
  Several matches → the one with most matching headers wins. Redirects are followed.
- Unmatched requests are aborted (when `url` filter matches) – a missing recording fails loudly.
- `.zip` HAR stores payloads as separate entries; you can unzip, edit payloads, and point at the
  extracted `.har`. Recorded payloads live in hashed `.txt` files you can edit and commit.
- CLI recording: `npx playwright open --save-har=example.har --save-har-glob="**/api/**" <url>`.
- Alternative: `recordHar` option on `browser.newContext()`.

## WebSockets
`page.routeWebSocket(url, ws => { ws.onMessage(...); ws.send(...) })`, or `ws.connectToServer()`
to sit in the middle. (Not used by LumenAI.)

## What this means for LumenAI
- Every E2E spec that touches `/api/diagnostic/*` (or the example's `/api/diagnose`) mocks it with
  `page.route` from committed fixtures in `test/fixtures/`. Use the same recorded crew outputs as
  the Vitest replay tests, so UI and server tests agree on shape.
- Prefer hand-curated JSON fixtures over HAR for crew responses: HAR replay matches POST bodies
  strictly, and our bodies carry run IDs, so HAR would need editing anyway. HAR is fine for static
  GETs (e.g. `/data/wages-snapshot.json`) if ever needed.
- Mock the failure paths, not just success: 429 quota exhausted (D-11 copy, "Resets at midnight
  Eastern"), 422 refusal, 503 overloaded with `retryAfter`, 409 prior step missing.
- Keep `serviceWorkers: 'block'` in projects that mock, otherwise the PWA service worker can answer
  first and the route never fires.
- Never fulfill with data from real customer descriptions; fixtures are hypothetical (D-15 style).
