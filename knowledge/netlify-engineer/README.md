# netlify-engineer knowledge

Reference notes and runnable examples for the netlify-engineer agent (`.claude/agents/netlify-engineer.md`). All notes come from docs.netlify.com pages fetched on 2026-12-11 and end with "What this means for LumenAI". `docs/decisions.md` wins over anything here; contradictions found are stated in the notes.

## docs/
- `docs/functions-v2-api.md` - v2 handler (`Request`/`Context` -> `Response`), `config` fields, custom `path`, Context object; memory/region config is Pro+ (contradicts doc 04).
- `docs/functions-limits.md` - 60 s sync / 30 s scheduled / 15 min background, 1024 MB, 6 MB / 20 MB / 256 KB payloads, streaming; time budget for a diagnostic step.
- `docs/background-and-scheduled-functions.md` - background functions (Free included, 202, retries) and scheduled functions (UTC cron, 30 s, published deploys only); Eastern-midnight mismatch with D-11.
- `docs/environment-variables.md` - UI vs `netlify.toml` (toml vars invisible to functions), scopes are Pro+, redeploy to apply, AI Gateway auto-vars risk.
- `docs/netlify-blobs.md` - `getStore`, strong vs eventual (60 s) consistency, `onlyIfNew`/`onlyIfMatch` + ETags, regions, limits, atomic counter pattern.
- `docs/custom-headers.md` - `_headers` vs `[[headers]]`, multi-value collapsing, ignored headers; headers do not apply to function responses.
- `docs/rate-limiting.md` - code-based rules (2 per project on Free, per IP+domain only, `path` required, not in toml for functions), 10 s enforcement lag, deploy-log validation.
- `docs/free-plan-credits.md` - 300 credits hard cap, all projects paused at zero, 15 credits per production deploy, compute/bandwidth/request rates, rough LumenAI budget (estimate).

## examples/
- `examples/01-diagnostic-start.mjs` + `.test.mjs` - v2 sync function for `POST /api/diagnostic/start` with `config.path`, `method` and a Free-plan `rateLimit`; fail-closed checks; tested by importing the default export and calling it with `Request`.
- `examples/02-daily-quota.mjs` + `.test.mjs` - D-11 quota (user -> global daily -> monthly, rollback) on Blobs conditional writes with retries, Eastern-date keys; tested with an in-memory fake implementing the documented ETag semantics.
- `examples/03-monthly-rollup.mjs` + `.test.mjs` - scheduled function (`15 5 1 * *` UTC = just after Eastern midnight on the 1st) with the `netlify.toml` alternative; idempotent rollup and key pruning.

## How examples were verified
- 01: `node --test 01-diagnostic-start.test.mjs` -> 9 passed, 0 failed (Node v22.23.5), 2026-12-11. 405/413/401/400 paths via the real default export; 200/429/503 via `createHandler` with fake Supabase/quota/run deps. Not run: real `getClaims` and Blobs (no Supabase project, Netlify site or credentials here); rate-limit enforcement only exists on Netlify.
- 02: `node --test 02-daily-quota.test.mjs` -> 8 passed, 0 failed, 2026-12-11 (also 15 repeated runs, 0 failures, for the 10-way concurrency test). Fake store models documented behavior; the real `@netlify/blobs` store was not run.
- 03: `NODE_PATH=<scratch>/node_modules node --test 03-monthly-rollup.test.mjs` -> 5 passed, 0 failed, 2026-12-11 (toml snippet parsed with smol-toml from the scratch dir, never added to the repo). Not run on a published Netlify deploy ("Run now" / `netlify functions:invoke` would be the real check).
