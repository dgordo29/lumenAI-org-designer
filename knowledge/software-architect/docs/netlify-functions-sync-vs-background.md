# Netlify Functions: sync vs background limits as architectural constraints
Source: https://docs.netlify.com/build/functions/configuration/ ; https://docs.netlify.com/build/functions/background-functions/
Retrieved: 2026-12-11

## Default limits (Functions configuration page, "Default values")
| Limit | Value | Configurable |
|---|---|---|
| Synchronous execution | **60 s** | No |
| Scheduled execution | **30 s** | No |
| Background execution | **15 min** | No |
| Buffered request/response payload | **6 MB** (binary is base64: about 4.5 MB effective) | No |
| Streamed response payload | **20 MB** | No |
| Background request/response payload | **256 KB** | No |

- Memory defaults to **1024 MB** with proportional compute; it can be raised per function for
  heavy work (useful only when the function's own work is the bottleneck, not waiting on an API).

## Background functions
- Available on **credit-based plans, including Free, Personal and Pro**, and Enterprise.
- Invoked asynchronously: the client immediately gets an empty **`202`**; the function runs until
  done or the 15-minute limit.
- On an invocation error: retry after **1 minute**, and if it fails again, another retry **2 minutes**
  later. So the handler must be idempotent.
- No response body reaches the caller and **no streaming**; send the result to another destination
  (for us: Netlify Blobs) and have the client poll.
- Enable with `export const config: Config = { background: true, path: "/process" }`, or
  `[functions.process] background = true` in `netlify.toml`. The legacy `-background` filename
  suffix still works; new code should prefer `config.background`.
- Same v2 signature as sync functions: `export default async (req: Request, context: Context) => …`.

## What this means for LumenAI
- The 60 s sync limit is the reason for five short step calls (see example 01, ADR-0001). D-09
  sets the internal budget well below it: p95 ≤ 30 s, SDK timeout 45 s, leaving room for auth,
  Blobs I/O and validation.
- **Scheduled functions get only 30 s.** The retention sweep must page through Blobs and stop early,
  and must never call Claude.
- The background fallback is per step and changes the contract: `202` with no body, so the result
  goes to `runs/{date}/{ulid}/step-n` and the client polls `GET /api/diagnostic/report`. Keep the
  step input small (it must fit 256 KB) by passing only `{runId, step}` and loading context from Blobs.
- Automatic retries (1 min, 2 min) + client retries mean the same step can run more than once:
  write outputs with `onlyIfNew`, charge quota only in `/start` (D-11), and add spend to the ledger
  idempotently (keyed by runId+step).
- D-13 Free plan: background functions are listed as available on Free; decisions.md still asks the
  netlify-engineer to confirm in the Netlify UI before relying on it. Every invocation spends credits.
- Edge functions and streaming do not extend the 60 s budget for this workload (docs/04 §3.2).
