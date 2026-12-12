---
name: system-architecture
description: "Architecture rules for LumenAI Org Designer: the static PWA plus Netlify Functions design, module boundaries, contracts and the diagnostic pipeline. Use when designing or reviewing anything that crosses a module or function boundary."
user-invocable: false
---
# System architecture

Source docs: `docs/04-architecture.md`, `docs/decisions.md`.

- **Fixed (D-01):** static front end + Netlify Functions + build-time wage snapshot. No other servers. Managed services allowed: Supabase (Auth plus the `profiles` and `diagnostic_runs` tables, D-43), Claude API, GitHub API.
- Layout (D-31): `site/` (static PWA), `src/` (browser-only code with no security role), `netlify/functions/` (thin handlers), **`netlify/functions/_lib/` (all enforcing code: auth and roles, run ledger, spend ledgers, Claude client, path guard `policy.ts`, `schemas/`, `economics.ts`, `wages.ts`, `crew-steps.ts` pins)**, `crew/` (crew specs, read as text), `data/` (wage snapshot, pricing, connector catalog; server-only), `scripts/` (build-time), `tests/`, `docs/`. The console can't edit `netlify/**`, and `scripts/check-function-imports.mjs` fails the build if a function bundle includes code from `site/`, `src/`, `docs/`, `.claude/` or `crew/`.
- Diagnostic pipeline: `POST /api/diagnostic/start` → `runId`; then `POST /api/diagnostic/step {runId, step}` for steps 1–5. Each step loads earlier outputs from Blobs (never from the client), makes one Claude call, validates it with zod, and stores the result write-once (idempotent retries).
- Function time budget: 60 s limit. SDK `timeout: 45_000`, `maxRetries: 0` (D-21), target p95 ≤ 30 s. Our step runner retries a failed step as a new `/step` call, up to 2 retries per step; the handler claims each attempt in Blobs before calling Claude and never throws (D-35), so background auto-retries add no calls. A step that can't meet that moves to a background function (D-09).
- Money math only in `netlify/functions/_lib/economics.ts` (pure, golden-tested, D-39). The wage snapshot is loaded only by functions (D-36). Models return numbers of tasks, tokens and minutes, never dollars.
- Every boundary has a schema: request bodies, Claude outputs, Blobs records, snapshot files.
- Record any design change that touches a decision in `docs/decisions.md` (with owner approval) and in `docs/04-architecture.md`.
