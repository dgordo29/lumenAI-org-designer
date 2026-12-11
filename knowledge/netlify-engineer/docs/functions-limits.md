# Netlify Functions limits and defaults
Source: https://docs.netlify.com/build/functions/configuration/ , https://docs.netlify.com/build/functions/api/
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-21

## Defaults and limits (configuration page)
| Item | Value |
|---|---|
| Synchronous function timeout | 60 seconds |
| Scheduled function timeout | 30 seconds |
| Background function timeout | 15 minutes |
| Memory | 1024 MB default (configurable 1024-4096 MB only on credit-based Pro/Enterprise) |
| vCPU | configurable 0.5-2 only on credit-based Pro/Enterprise |
| Buffered request/response payload | 6 MB (binary data effectively about 4.5 MB after encoding) |
| Streamed response | up to 20 MB |
| Background function request payload | 256 KB |
| Streaming duration | bounded by the 60 s sync limit |
| Default region | `cmh` (US East, Ohio); region selection Pro/Enterprise |

Other notes from the configuration page:
- The Node.js runtime for functions follows the Node version used in the build (fallback Node 24 at retrieval).
- `AWS_LAMBDA_JS_RUNTIME` can override the runtime but must be set in the Netlify UI (not `netlify.toml`).
- Streaming is not available to background or scheduled functions.

## Billing link
Functions consume **compute credits by GB-hours** (memory x duration). At 1024 MB, one second of runtime is 1/3600 GB-hour; 10 credits per GB-hour means about 0.0028 credits per second (derived estimate). See `free-plan-credits.md`.

## Budget for a diagnostic step (estimate)
| Step | Expected time | Fits 60 s? |
|---|---|---|
| verify JWT (`getClaims`, cached JWKS) | < 0.3 s warm | yes |
| quota check in Blobs (3 conditional writes) | < 1 s | yes |
| one Claude call (claude-sonnet-5-5, bounded `max_tokens`) | 10-40 s typical (assumption) | usually; SDK client `timeout: 45_000`, `maxRetries: 0` (D-21) |
| full multi-step crew in one call | can exceed 60 s | no - split into steps (doc 04 / D-09 pattern) |

## What this means for LumenAI
- Keep each sync function to one bounded Claude call with an explicit client timeout below 60 s, and leave headroom for Blobs writes after it. D-21 fixes it: `timeout: 45_000` and `maxRetries: 0`, so one attempt never runs past 45 s; the step runner retries (up to 2 per step, each a new `/api/diagnostic/step` call, D-27).
- Request bodies should be capped by our code at a few KB (`input-validation` in security-engineer notes); the 6 MB platform limit is not a useful guard.
- Scheduled functions get only 30 s: the monthly rollup must be pure bookkeeping (read/write a few Blobs keys), never a Claude call.
- Background functions (15 min) are the D-09 fallback for long crews; payload is limited to 256 KB, so pass a `runId` and keep state in Blobs.
- Streaming (20 MB, 60 s) is available on Free and can show progress, but it does not extend the 60 s limit.
- Doc 04 lists memory as configurable; on Free it is fixed at 1024 MB (see `functions-v2-api.md`).
