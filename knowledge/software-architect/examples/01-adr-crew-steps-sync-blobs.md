# ADR-0001: Run the diagnostic crew as five short sync function calls, with state in Blobs and a per-step background fallback

> Example ADR showing what good looks like: one decision, the forces that drove it, the options
> with honest trade-offs, consequences, and the measurable trigger for revisiting it. Every
> platform number links to the official page it came from (retrieved 2026-12-11).
> Not run: this is a design document, not code. Its numbers were checked against
> `docs/decisions.md` (D-01, D-08, D-09, D-11, D-13) and the official pages linked below.

- **Status:** Accepted (example)
- **Date:** 2026-12-11
- **Deciders:** software-architect, with diagnostic-crew-engineer and netlify-engineer reviewing
- **Related decisions:** D-01 (no other servers), D-08 (models), D-09 (timing), D-11 (quota charged once), D-13 (Free plan)

## Context

A diagnostic is five ordered crew steps (Process Archaeologist → Org Designer → Connector
Architect → Approval Officer → Unit Economist). Each step is one Claude Messages call that
returns JSON matching a schema (`output_config.format`), validated again with zod.

Forces:

1. **Hard platform limits.** A synchronous Netlify Function has a **60 s** execution limit that
   cannot be changed; background functions get **15 min**; buffered payloads are 6 MB, background
   request payloads 256 KB ([Functions configuration](https://docs.netlify.com/build/functions/configuration/)).
2. **Owner timing rule (D-09).** Each step targets p95 ≤ 30 s (≤ 15 s on Haiku) with a hard SDK
   timeout of 45 s. A step that can't meet this moves to a background function with polling.
3. **No other servers (D-01), Free plan (D-13).** No queue service or database; Netlify Blobs is
   the only shared state. Background functions are available on credit-based plans, Free included
   ([Background Functions](https://docs.netlify.com/build/functions/background-functions/)).
4. **Read-after-write.** Step *n* must read what step *n−1* just wrote. Blobs is eventually
   consistent by default (updates reach all edges within 60 s); `consistency: "strong"` gives
   read-after-write at the cost of slower reads ([Blobs → Consistency](https://docs.netlify.com/build/data-and-storage/netlify-blobs/#consistency)).
5. **Double submits and retries.** Users double-tap; background functions are retried after 1 min
   and again after 2 min on error ([Background Functions](https://docs.netlify.com/build/functions/background-functions/)).
   A step must be safe to run twice and must never charge quota twice (D-11).

## Decision

1. The **browser orchestrates**: `POST /api/diagnostic/start` (auth, quota charge, write input),
   then `POST /api/diagnostic/step {runId, step}` five times in order. Each step is its own sync
   function invocation with its own 60 s budget.
2. **All run state lives in one Blobs store** opened with `getStore({ name: "runs", consistency: "strong" })`.
   Keys: `runs/{date}/{ulid}/input`, `/step-1` … `/step-5`, `/meta`. The client sends only
   `{runId, step}`; the server loads the input and prior outputs from Blobs, never from the client.
3. **Idempotent writes.** A step output is written with `set(key, value, { onlyIfNew: true })`;
   `modified: false` means another invocation won, so the handler re-reads and returns the stored
   output. A repeated `POST step` for a finished step returns the cached output. Quota is charged
   only in `/start`.
4. **Time budget per step:** Anthropic SDK `timeout: 45_000` ms and `maxRetries: 0` (D-21; SDK retries would
   multiply wall time past 60 s); the client retries the whole step with backoff instead, each attempt a
   new `/api/diagnostic/step` call, up to 2 retries per step, never on a refusal (D-27). The attempt
   count lives in the run's Blobs state; every attempt's usage goes to the spend ledger.
   Models and limits per D-08: Sonnet 5.5 for steps 1, 2, 4; Haiku 5.5 for steps 3 and 5.
5. **Background fallback, per step, by measurement.** If a step's measured p95 on the eval set exceeds
   30 s (15 s for Haiku steps), or any run exceeds 45 s, that step alone switches to
   `export const config = { background: true }`. The caller gets an empty `202`; the function
   runs the same `runStep()` core and writes `step-n` to Blobs; the client polls
   `GET /api/diagnostic/report?runId=` every 2–3 s until `step-n` appears. No other step changes.
6. Every step checks `stop_reason` for `refusal` and `max_tokens` before reading the output, then
   runs the full zod schema (the wire schema sent to the API omits bounds the API doesn't support).

## Options considered

| Option | Fits 60 s? | Pros | Cons | Verdict |
|---|---|---|---|---|
| **A. Five client-orchestrated sync steps + Blobs (chosen)** | Yes, 60 s *per step* | Simple; progress UI per step; retry one step; idempotent by key | Five round trips; each step must finish < 60 s | **Chosen** |
| B. One sync function running all five calls | No: 5 × call latency vs one 60 s budget | One request | Breaks D-09 on any slow step; one failure redoes all steps | Rejected |
| C. One streaming function | No: streaming keeps the 60 s execution limit (20 MB response) | Live tokens | Same time problem as B | Rejected |
| D. Everything in background functions from day one | Yes (15 min) | No time pressure | Polling for every step; 256 KB payload cap; automatic retries mean more idempotency work; slower UX for steps that are fast anyway | Kept as the **per-step fallback** |
| E. External queue / worker service | Yes | Durable jobs | A new server or vendor, against D-01 | Rejected |

## Consequences

- **Good:** each step fits its own budget; a failed or refused step is retried alone; the run is
  resumable for 24 h because state is in Blobs; quota and spend are charged exactly once.
- **Costs:** strong-consistency reads are slower than edge-cached reads (accepted: a handful of
  reads per step). Five Blobs writes and up to five function invocations per run count against
  Free-plan credits (tracked by netlify-engineer).
- **Risks:** a step that drifts past 30 s p95 after a prompt change. Mitigation: the nightly eval
  records p50/p95 per step (diagnostic-crew-engineer); crossing the threshold triggers step 5 of the
  decision, not a redesign.
- **Contract impact:** the background variant returns no body, so the client must already support
  "poll until `step-n` exists". Build that path in v1 even if no step uses it yet.

## Revisit when

- Any step's p95 > 30 s (Haiku: > 15 s) or any run > 45 s on the eval set → apply the per-step fallback.
- Netlify changes the sync limit, or background functions stop being available on the Free plan.
- More than one step needs the fallback → reconsider option D or Netlify Async Workloads as a whole.

## Discrepancies found while writing this ADR

- `docs/04-architecture.md` §3.4 and §5 use an SDK timeout of `50_000` ms and describe Opus 5.5 with
  thinking on every call. D-09 (45 s), D-21 (`maxRetries: 0`, `timeout: 45_000`) and D-08 (Sonnet/Haiku,
  effort `high` per D-20) override it; this ADR follows the decisions.
