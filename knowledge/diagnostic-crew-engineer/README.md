# Knowledge: diagnostic-crew-engineer

Reference notes and worked examples for the owner of `crew/*.md`, `src/crew/`, the crew schemas
and evals. Facts come from official docs retrieved 2026-12-11; docs/decisions.md (D-01..D-16)
overrides everything.

## docs/
- [structured-outputs.md](docs/structured-outputs.md): `output_config.format`, the supported JSON Schema subset, complexity limits (24 optional / 16 union params), enum casing, availability.
- [stop-reasons-refusals-and-fallback.md](docs/stop-reasons-refusals-and-fallback.md): every `stop_reason`, refusal shape and categories, server-side fallback (Sonnet 5.5 only retries `cyber`/`frontier_llm`; Haiku 5.5 has none).
- [effort-and-thinking.md](docs/effort-and-thinking.md): `output_config.effort` levels and defaults, Sonnet 5.5 JSON-reasoning guidance, Haiku 5.5 at `low`.
- [models-pricing-and-caching.md](docs/models-pricing-and-caching.md): model IDs and positioning, choosing a model, per-MTok prices, batch, prompt caching (512-token minimum), per-run cost conclusions.
- [prompting-best-practices.md](docs/prompting-best-practices.md): clear instructions, context, examples, XML tags for untrusted input, no reasoning fields, no prefill.
- [errors-timeouts-retries.md](docs/errors-timeouts-retries.md): HTTP error types, SDK retries (2 by default, timeouts included), TypeScript `timeout`/`maxRetries`/`signal`.
- [evals.md](docs/evals.md): success criteria, eval design principles, grading methods, mapped to crew validity/realism/latency/cost.
- [mcp-architecture-and-registry.md](docs/mcp-architecture-and-registry.md): hosts/clients/servers, stdio vs Streamable HTTP, tools/resources/prompts, the MCP Registry — as catalog data only (D-02).

## examples/
- [01-validate-crew-schemas.mjs](examples/01-validate-crew-schemas.mjs): extracts the five output schemas from crew/*.md, compiles them with Ajv (2020-12, strict), lints them against the structured-outputs subset, validates one sample per step; includes a negative test.
- [01-bayside-keys-samples.json](examples/01-bayside-keys-samples.json): hand-written, consistent sample outputs for all five steps for the hypothetical Bayside Keys Property Management (D-15). Not a live model run.
- [02-crew-step-runner.mjs](examples/02-crew-step-runner.mjs) + [02-crew-step-runner.test.mjs](examples/02-crew-step-runner.test.mjs): one bounded crew call — structured outputs, stop_reason checks, text-block parsing, schema + no-money validation, 45 s timeout with `maxRetries: 0`, optional server-side fallback, untrusted-text wrapping.
- [03-cost-per-run.mjs](examples/03-cost-per-run.mjs) + [03-cost-per-run.test.mjs](examples/03-cost-per-run.test.mjs): cost from API `usage` at official prices (cache, Haiku >100K tier, batch, US-only), and a per-run estimate vs decisions.md.

## How examples were verified (2026-12-11, Node 22.23.5)
Ajv 8.20.0 was installed in a scratch dir outside the repo and passed via `DEPS_DIR` (no
package.json or node_modules in the repo).
- `DEPS_DIR=<scratch> node examples/01-validate-crew-schemas.mjs` → 5/5 schemas compile, **0 structured-outputs subset errors** (optional params 0/24 each; union params 4, 2, 1, 1, 0 of 16), 5/5 samples valid, negative test caught 8 problems. Exit 0.
- `DEPS_DIR=<scratch> node --test examples/02-crew-step-runner.test.mjs` → 12 passed, 0 failed. **Mocked** Anthropic client (documented response shapes); not run against the live API (no key).
- `node --test examples/03-cost-per-run.test.mjs` → 7 passed; `node examples/03-cost-per-run.mjs` → estimate $0.111–$0.283 per run, ceiling $0.314.

## Findings to carry into crew work
- None of the five crew schemas would be rejected by the API's structured-outputs subset. Their bounds (1–5 scores, limits, low ≤ expected ≤ high) must stay in code checks, because the subset doesn't support `minimum`/`maximum`/`maxItems`.
- Per-run cost: decisions.md's $0.10–$0.25 matches at the low end; with 12K–16K input on steps 2 and 4 the high end is ~$0.28 and a single-attempt ceiling ~$0.31 (estimates). Size the spend breaker from the ceiling, then from measured usage.
- 45 s is a hard timeout only with `maxRetries: 0` (the SDK retries timeouts twice by default).
- D-08 efforts (`low`/`medium`) are below the documented starting points (Sonnet 5.5 `high`, Haiku 5.5 `medium`); confirm with an effort sweep. Consider "Think the problem through before you answer." for steps 2 and 4.
- Server-side fallback on Sonnet 5.5 retries only `cyber` and `frontier_llm` refusals.
