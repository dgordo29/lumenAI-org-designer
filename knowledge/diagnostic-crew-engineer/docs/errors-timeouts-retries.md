# API errors, timeouts and retries
Source: https://platform.claude.com/docs/en/api/errors ,
https://platform.claude.com/docs/en/cli-sdks-libraries/sdks/typescript
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-21, D-27

## HTTP errors (error.type)
| Status | type | Notes |
|---|---|---|
| 400 | `invalid_request_error` | bad request; also returned when an org/workspace **spend limit you set** is reached |
| 401 | `authentication_error` | bad/revoked key. A 401 "CORS requests are not allowed…" means a browser sent it |
| 402 | `billing_error` | |
| 403 | `permission_error` | |
| 404 | `not_found_error` | |
| 409 | `conflict_error` | |
| 413 | `request_too_large` | Messages API max request 128 MB |
| 429 | `rate_limit_error` | rate limit or tier spend cap (spend-cap 429 has no `retry-after`) |
| 500 | `api_error` | don't retry if `x-should-retry: false` |
| 504 (or 500) | `timeout_error` | server time limit; use streaming for long requests |
| 529 | `overloaded_error` | temporary |
- Errors inside an SSE stream arrive after a 200 and are not retried by the SDK.
- Every response has a `request-id` header (`_request_id` on SDK responses). Log it.

## SDK retries
- Default: **2 retries (3 attempts)** for connection errors, timeouts, 408, 409, 429, ≥ 500,
  unless `x-should-retry` says otherwise. Waits per `retry-after`, else backoff 0.5–8 s.
- TypeScript: `new Anthropic({ maxRetries: 0 })` or per request `{ maxRetries: 0 }`.

## SDK timeouts (TypeScript)
- Default request timeout: **10 minutes**. Configure on the client (`timeout: 20 * 1000`, ms) or
  per request as the second argument: `client.messages.create(body, { timeout: 5 * 1000 })`.
- On timeout: `APIConnectionTimeoutError`. **Timed-out requests are retried twice by default.**
- Abort with the `signal` request option (an `AbortSignal`) → `APIUserAbortError`.
- A started stream fails after 5 minutes with no data (`streamIdleTimeout`).
- The SDK refuses non-streaming requests expected to take over ~10 minutes; streaming or an
  explicit `timeout` disables that check.

## Long requests
- Avoid a large `max_tokens` without streaming or batches: idle connections can be dropped.
- The SDK sets TCP keep-alive.

## What this means for LumenAI
- Resolved by D-21: the SDK client is created with **`maxRetries: 0`** and **`timeout: 45_000`**,
  so one attempt can never run past 45 s (with the default two retries a 45 s timeout could run
  ~135 s, far past Netlify's 60 s sync limit). Doc 04's `timeout: 50_000` is superseded. The step
  runner in `examples/02-crew-step-runner.mjs` passes `{ timeout: 45_000, maxRetries: 0, signal }`
  and adds a `Promise.race` deadline.
- Our step runner retries instead (D-21, D-27): each attempt is its own `/api/diagnostic/step`
  call, the attempt count lives in the run's Blobs state, and a step gets **up to 2 retries**
  (3 attempts) on timeout, network error, HTTP 429/500/529, `stop_reason: "max_tokens"` and output
  that fails validation. Never on a `refusal`. Retries are free for the user (the run counted
  once at `/start`), but every attempt's usage counts toward the daily and monthly spend caps.
  A run that still fails because of our error is refunded to the user; global run counters never are.
- A 400 because the Anthropic Console spend limit was hit is the D-11 backstop working: show a
  friendly "live diagnostics are paused" message, not a generic error.
- The API key lives only in Netlify Function env vars; a CORS 401 means someone called the API
  from a browser — that must never happen.
- Crew outputs are small (`max_tokens` 4–8K), so non-streaming calls are fine; if a step moves to
  a background function (D-09), consider streaming with `finalMessage()`.
- Log `request-id`, model, stop_reason, usage and latency per step — never the description.
