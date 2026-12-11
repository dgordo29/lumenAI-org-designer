---
name: system-architecture
description: "Architecture rules for LumenAI Org Designer: the static PWA plus Netlify Functions design, module boundaries, contracts and the diagnostic pipeline. Use when designing or reviewing anything that crosses a module or function boundary."
user-invocable: false
---
# System architecture

Source docs: `docs/04-architecture.md`, `docs/decisions.md`.

- **Fixed (D-01):** static front end + Netlify Functions + build-time wage snapshot. No other servers. Managed services allowed: Supabase Auth, Claude API, GitHub API.
- Layout: `site/` (static PWA), `netlify/functions/` (thin handlers), `src/lib/` (shared pure logic: economics, schemas, allow-list, auth, store), `crew/` (crew specs), `data/` (wages snapshot, pricing, connector catalog), `scripts/` (build-time), `tests/`, `docs/`.
- Diagnostic pipeline: `POST /api/diagnostic/start` → `runId`; then `POST /api/diagnostic/step {runId, step}` for steps 1–5. Each step loads earlier outputs from Blobs (never from the client), makes one Claude call, validates it with zod, and stores the result write-once (idempotent retries).
- Function time budget: 60 s limit. SDK `timeout: 45_000`, `maxRetries: 0` (D-21), target p95 ≤ 30 s. Our step runner retries a failed step as a new `/step` call, up to 2 retries per step, recording attempts in the run's Blobs state. A step that can't meet that moves to a background function (D-09).
- Money math only in `src/lib/economics.ts` (pure, tested). Models return numbers of tasks, tokens and minutes, never dollars.
- Every boundary has a schema: request bodies, Claude outputs, Blobs records, snapshot files.
- Record any design change that touches a decision in `docs/decisions.md` (with owner approval) and in `docs/04-architecture.md`.
