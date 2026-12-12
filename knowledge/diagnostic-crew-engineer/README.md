# Knowledge: diagnostic-crew-engineer

Reference notes and worked examples for the owner of `crew/*.md`, `src/crew/`, the crew schemas
and evals. Facts come from official docs retrieved 2026-12-11; docs/decisions.md (D-01..D-48)
overrides everything.

## docs/
- [structured-outputs.md](docs/structured-outputs.md): `output_config.format`, the supported JSON Schema subset, complexity limits (24 optional / 16 union params), enum casing, availability.
- [stop-reasons-refusals-and-fallback.md](docs/stop-reasons-refusals-and-fallback.md): every `stop_reason`, refusal shape and categories, server-side fallback (Sonnet 5.5 only retries `cyber`/`frontier_llm`; Haiku 5.5 has none).
- [effort-and-thinking.md](docs/effort-and-thinking.md): `output_config.effort` levels and defaults, Sonnet 5.5 JSON-reasoning guidance, why every crew step runs at `high` (D-20).
- [models-pricing-and-caching.md](docs/models-pricing-and-caching.md): model IDs and positioning, choosing a model, per-MTok prices, batch, prompt caching (512-token minimum), per-run cost conclusions.
- [prompting-best-practices.md](docs/prompting-best-practices.md): clear instructions, context, examples, XML tags for untrusted input, no reasoning fields, no prefill.
- [errors-timeouts-retries.md](docs/errors-timeouts-retries.md): HTTP error types, SDK retries (2 by default, timeouts included), TypeScript `timeout`/`maxRetries`/`signal`, and our step-level retry policy (D-21, D-27).
- [evals.md](docs/evals.md): success criteria, eval design principles, grading methods, mapped to crew validity/realism/latency/cost.
- [mcp-architecture-and-registry.md](docs/mcp-architecture-and-registry.md): hosts/clients/servers, stdio vs Streamable HTTP, tools/resources/prompts, the MCP Registry — as catalog data only (D-02).

## examples/
- [01-validate-crew-schemas.mjs](examples/01-validate-crew-schemas.mjs): extracts the five output schemas from crew/*.md, compiles them with Ajv (2020-12, strict), lints them against the structured-outputs subset, validates one sample per step, checks each spec for effort `high`, Sonnet adaptive thinking + the think line, the zod bounds list and retry rules (D-20, D-21, D-23); includes a negative test.
- [01-bayside-keys-samples.json](examples/01-bayside-keys-samples.json): hand-written, consistent sample outputs for all five steps for the hypothetical Bayside Keys Property Management (D-15). Not a live model run.
- [02-crew-step-runner.mjs](examples/02-crew-step-runner.mjs) + [02-crew-step-runner.test.mjs](examples/02-crew-step-runner.test.mjs): one bounded crew call — structured outputs, stop_reason checks, text-block parsing, schema + no-money validation, 45 s timeout with `maxRetries: 0`, adaptive thinking for Sonnet steps, the D-21/D-27 retry policy (≤ 2 retries, no retry on refusal), optional server-side fallback, untrusted-text wrapping.
- [03-cost-per-run.mjs](examples/03-cost-per-run.mjs) + [03-cost-per-run.test.mjs](examples/03-cost-per-run.test.mjs): cost from API `usage` at official prices (cache, Haiku >100K tier, batch, US-only), the per-run estimate behind D-20 ($0.11–$0.28) and the D-11 caps (600 × $0.28 = $168).

## How examples were verified (2026-12-11, Node 22.23.5; re-run the same day after D-17..D-29)
Ajv 8.20.0 was installed in a scratch dir outside the repo and passed via `DEPS_DIR` (no
package.json or node_modules in the repo).
- `DEPS_DIR=<scratch> node examples/01-validate-crew-schemas.mjs` → 5/5 schemas compile, **0 structured-outputs subset errors** (no min/max keywords; optional params 0/24 each; union params 4, 2, 1, 1, 0 of 16), 5/5 samples valid, 5/5 specs pass the round-two checks, negative test caught 8 problems. Exit 0.
- 2026-12-12 round three (D-45, D-46): steps 1 and 4 moved to schema v2 (`publishesPublicContent`, `public_content` gate); samples updated. `DEPS_DIR=<scratch> node examples/01-validate-crew-schemas.mjs` (ajv 8) → 5/5 compile, 0 subset errors, 5/5 samples valid, exit 0. Step runner gained a D-45 test (owner-written `$500` is valid input; output must say "the owner-set limit") → **18 passed, 0 failed**. The eval case `tests/evals/businesses/pm-delray-14.json` holds Rosa's 12 mistakes; `node --test tests/*.test.mjs` checks its structure.
- `DEPS_DIR=<scratch> node --test examples/02-crew-step-runner.test.mjs` → 17 passed, 0 failed (incl. 5 retry-policy tests). **Mocked** Anthropic client (documented response shapes); not run against the live API (no key).
- `node --test examples/03-cost-per-run.test.mjs` → 8 passed; `node examples/03-cost-per-run.mjs` → estimate $0.111–$0.283 per run, ceiling $0.314 (D-20: $0.11–$0.28, ~$0.31); cap 600 × $0.28 = $168.

## Findings to carry into crew work
- None of the five crew schemas would be rejected by the API's structured-outputs subset. D-23: the wire schemas carry no min/max keywords; each spec's "Bounds checked in code (zod)" list holds the bounds (1–5 scores, limits, low ≤ expected ≤ high).
- Resolved by D-20: per-run cost is now stated as $0.11–$0.28 (single-attempt ceiling ~$0.31), and the monthly spend cap was derived from it (600 runs × $0.28 = $168). Superseded by D-42 (2026-12-12): dollar caps of $5/day and $20/month; example 03 now reports how many runs those allow. Replace with measured usage after the effort sweep; retries add whole extra calls to spend (D-27).
- Resolved by D-21: 45 s is a hard timeout because the SDK client uses `maxRetries: 0`; our step runner does up to 2 retries per step and never retries a refusal.
- Resolved by D-20: every step runs at `high` (the old `low`/`medium` were below the documented starting points); Sonnet steps 1, 2 and 4 use adaptive thinking and end with "Think the problem through before you answer." Confirm with an effort sweep per step before launch.
- Server-side fallback on Sonnet 5.5 retries only `cyber` and `frontier_llm` refusals.
