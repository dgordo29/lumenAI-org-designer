# Rate limiting (code-based rules)
Source: https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/
Retrieved: 2026-12-11

## Facts
- All plans can define **code-based** rules for functions, edge functions and redirects. UI-based rules are Enterprise (high-performance edge) only.
- Rule count per project: **Free / Starter / Personal: 2**, Pro / Enterprise: 5, Enterprise with HP Edge: 100.
- Aggregation on Free and Pro: **per domain and IP** only (each client IP gets its own budget). "Per domain" (a shared budget across all clients) is Enterprise HP Edge only.
- Targeting is by path only for code-based rules.
- For functions the rule lives in the exported `config` object, and the function **must have a `path`** in that config. Function rate limits **cannot be defined in `netlify.toml`**.
- Rule fields: `windowLimit` (requests allowed), `windowSize` (seconds; the docs' comment says maximum 180), `aggregateBy` (`["ip", "domain"]`), optional `action: "rewrite"` with `to: "/page.html"` instead of the default 429 response.
- Redirect rules go in `netlify.toml` as `[redirects.rate_limit]` with snake_case keys (`window_limit`, `window_size`, `aggregate_by`).
- **Enforcement is not instant**: counting happens off the request path, so after a client crosses the threshold it can take up to **10 seconds** before Netlify blocks it; requests in that gap still reach the function.
- Rules are validated during the deploy's **post-processing** stage and shown in the deploy log. **An invalid rule does not fail the deploy** - check the log after every change.
- Rate limiting runs after DDoS protection, firewall traffic rules and WAF rules; only requests that pass those are counted.
- The docs explicitly suggest rate-limiting functions that call AI models to protect against excessive inference cost.

## Example (Free-plan compatible)
```js
export const config = {
  path: "/api/diagnostic/start",
  method: "POST",
  rateLimit: { windowLimit: 5, windowSize: 180, aggregateBy: ["ip", "domain"] },
};
```
5 starts per IP per 3 minutes is a suggested LumenAI value (the per-user quota of 3/day does the real limiting); it mainly stops floods from one IP before they reach JWT verification and Blobs.

## What this means for LumenAI
- D-13 uses exactly the two Free rules: `/api/diagnostic/start` and, since D-40 dropped the console password and `/api/console/login`, `/api/console/chat`, both per IP. That matches the docs.
- **Mismatch inside the repo docs**: `docs/06-access-and-cost-control.md` section 3.4 places the second rule on `/api/diagnostic/step`. D-13 (decisions win) puts it on `/api/console/login`. `/api/diagnostic/step` therefore needs a Blobs-based guard (e.g. one active step per run, steps only for the run owner).
- A shared global cap ("15 per day across all users", D-42) cannot be done with Netlify rate limiting on Free (per-domain aggregation is Enterprise). It must stay a Blobs counter (D-11), which is what the decisions already say.
- Because enforcement lags up to 10 s and IPs rotate, the rate limit is a flood brake, not a budget control. The budget control is the quota code, which must fail closed.
- Keep `path` on these functions (required for the rule) - this also removes the unthrottled `/.netlify/functions/<name>` URL.
- Add a check to the deploy checklist: open the deploy log post-processing section and confirm both rules are listed.
- The rewrite action could send over-limit browsers to a friendly static page, but the PWA calls these endpoints with `fetch`, so a plain 429 is easier to handle in the UI.
