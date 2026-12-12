---
name: netlify-functions
description: "Netlify Functions facts and patterns for this app: v2 API, time limits, streaming, background and scheduled functions, config. Use when writing or configuring any function."
user-invocable: false
---
# Netlify Functions

Verified in Dec 2026; source `docs/04-architecture.md`.

| Type | Limit |
|---|---|
| Synchronous | 60 s, not configurable; 6 MB buffered payload |
| Streaming | 60 s, 20 MB |
| Background | 15 min, returns 202 at once, 256 KB input; set `config.background: true` (or the `-background` filename suffix); retries after 1 and 2 min on error |
| Scheduled | 30 s, UTC cron in `config.schedule`, published deploys only |

- v2 handler: `export default async (req, context) => new Response(...)`; `export const config = { path: "/api/..." , rateLimit: {...} }`.
- Rate limiting: code-based `config.rateLimit` only (not `netlify.toml`), window ≤ 180 s, can lag ~10 s. **Free plan: 2 rules per project (D-13)**; they go on `/api/diagnostic/start` and `/api/console/chat` (D-40).
- Background functions are retried by Netlify after 1 and 2 minutes on error: claim each step's attempt with a conditional Blobs write **before** calling Claude, and catch every error instead of throwing (D-35).
- Env vars set in `netlify.toml` are **not** visible to functions; set them in the UI or CLI. Scopes are a paid feature, so everything is visible to builds and functions on Free.
- Memory 1024 MB and region `cmh` by default; neither can be changed on the Free plan. Edge Functions (50 ms CPU) are not for Claude calls.
- Crew steps: the SDK client uses `maxRetries: 0` and `timeout: 45_000` (D-21); a retry is a new `/api/diagnostic/step` request from our step runner, never a retry inside the function.
- Local: `netlify dev` serves functions and a Blobs sandbox.
