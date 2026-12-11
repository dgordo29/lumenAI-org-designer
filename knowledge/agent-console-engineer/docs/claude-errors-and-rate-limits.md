# Claude API errors, retries and rate limits
Source: https://platform.claude.com/docs/en/api/errors, https://platform.claude.com/docs/en/api/rate-limits
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-21

## HTTP errors
| Status | `error.type` | Notes |
|---|---|---|
| 400 | `invalid_request_error` | Bad request. Also returned when **your own** org/workspace spend limit is reached (message starts "You have reached your specified API usage limits"). Forced `tool_choice` on Opus/Sonnet 5.5 and prefill on 4.6+ are 400s. |
| 401 | `authentication_error` | Bad/revoked/expired key. A 401 starting "CORS requests are not allowed for this Organization" means a browser `Origin` was sent, not a key problem. |
| 402 | `billing_error` | Payment issue. |
| 403 | `permission_error` | Key lacks access. |
| 404 | `not_found_error` | |
| 409 | `conflict_error` | Concurrent modification. |
| 413 | `request_too_large` | Messages API max request size 128 MB (rejected by Cloudflare before the API). |
| 429 | `rate_limit_error` | Rate limit, **or** tier monthly spend cap (`error.details.error_code: "enforced_spend_limit_reached"`, no `retry-after`, keeps failing until access resumes). |
| 500 | `api_error` | Don't retry if `x-should-retry: false`. |
| 504 | `timeout_error` | Use streaming for long requests. |
| 529 | `overloaded_error` | Temporary overload. |

Error body: `{"type":"error","error":{"type":"...","message":"...","details"?:{"error_code":"..."}},"request_id":"req_..."}`. New `type` values and codes can appear; fall back to HTTP status. Every response has a `request-id` header.

**Mid-stream errors** arrive as an SSE `error` event after HTTP 200 (see streaming note); the SDK throws and does not retry them.

## Retries (SDK behavior)
- Default: up to **2 retries** (3 attempts). `maxRetries: 0` disables.
- Follows `x-should-retry` if present; otherwise retries connection errors, timeouts, 408, 409, 429 and ≥500.
- Waits `retry-after` seconds if present, else exponential backoff 0.5–8 s.
- Without the SDK: honor `x-should-retry` and `retry-after`, use backoff and a retry cap.

## Rate limits
- Organization-level, by **usage tier**, measured as RPM, ITPM (input tokens/min) and OTPM (output tokens/min) per model, using a token bucket (continuous refill; short bursts can trip limits).
- Start tier, Opus 5.5 / Sonnet 5.5 / Haiku 5.5: **4,000 RPM, 2,000,000 ITPM, 400,000 OTPM** each. Build tier: 10,000 / 5,000,000 / 1,000,000.
- ITPM counts uncached input plus cache writes; **cache reads don't count**. `max_tokens` doesn't count toward OTPM.
- New orgs may start in a lower Evaluation tier.
- Response headers: `retry-after`, `anthropic-ratelimit-requests-{limit,remaining,reset}`, `anthropic-ratelimit-tokens-*`, `anthropic-ratelimit-input-tokens-*`, `anthropic-ratelimit-output-tokens-*` (reset values are RFC 3339).

## Spend limits
- Tier monthly caps: Start $500, Build $1,000, Scale $200,000. At the cap, requests get 429 `enforced_spend_limit_reached` until 00:00 UTC on the 1st of next month.
- You can set your own lower org/workspace limit in the Console; hitting it returns **400** `invalid_request_error`.

## What this means for LumenAI
- Map errors to generic client messages and log `request_id` server-side only (doc 05 §5.4). Never echo the upstream body.
- Treat `enforced_spend_limit_reached` and the 400 "specified API usage limits" as **non-retryable**: show "Console temporarily unavailable" and stop. These are the Anthropic-side backstop listed under D-11; app-level quotas in Blobs remain the primary control.
- Rate limits are far above console traffic (one admin), so the real constraint is Netlify's 60 s; the SDK client runs with `maxRetries: 0` (D-21), so the SDK adds no hidden retries (see typescript-sdk note).
- Prompt caching the agent system prompt + `propose_change` schema both lowers cost and keeps ITPM low.
