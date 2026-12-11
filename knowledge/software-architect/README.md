# Knowledge: software-architect

Reference notes from json-schema.org, zod.dev, typescriptlang.org, docs.netlify.com and platform.claude.com (retrieved 2026-12-11), plus checked examples, for whoever owns LumenAI's module boundaries, contracts and the diagnostic pipeline. `docs/decisions.md` (D-01 to D-29) overrides anything here.

## docs/
- [docs/json-schema-core-keywords.md](docs/json-schema-core-keywords.md): `type`, `properties`, `required`, `additionalProperties`, `enum`/`const`, `pattern`, and array keywords.
- [docs/json-schema-defs-ref.md](docs/json-schema-defs-ref.md): `$defs`, `$ref`, `$id`, and how to structure reusable schemas.
- [docs/zod-schemas-and-json-schema.md](docs/zod-schemas-and-json-schema.md): zod 4 schemas, `strictObject`, `safeParse` error shape, and native `z.toJSONSchema` (targets and options).
- [docs/typescript-strict-unions-satisfies.md](docs/typescript-strict-unions-satisfies.md): `strict` and its sub-flags (the docs now list strict as default true), discriminated unions with `never` exhaustiveness checks, `satisfies`.
- [docs/netlify-functions-sync-vs-background.md](docs/netlify-functions-sync-vs-background.md): sync 60 s vs background 15 min (returns 202, retried at 1 and 2 min, 256 KB payload), scheduled 30 s, 6 MB buffered response.
- [docs/netlify-blobs-consistency.md](docs/netlify-blobs-consistency.md): eventual (up to 60 s) vs strong consistency, `onlyIfNew`/`onlyIfMatch` conditional writes with `modified`/`etag`, key limits, store scoping.
- [docs/claude-structured-outputs-contract.md](docs/claude-structured-outputs-contract.md): `output_config.format` JSON Schema subset. Not supported: string/number bounds, `maxItems`, `minItems` > 1, `oneOf`, `not`, recursion, external `$ref`. Also: `additionalProperties: false` required, the optional-parameter and union limits, refusal/`max_tokens` handling, the grammar cache.

## examples/
- [examples/01-adr-crew-steps-sync-blobs.md](examples/01-adr-crew-steps-sync-blobs.md): ADR. Each crew step runs as one of five short sync function calls, with run state in a strong-consistency Blobs store. It has a per-step background-function fallback consistent with D-08/D-09, an options table, consequences and revisit triggers.
- [examples/02-crew-step-schema.mjs](examples/02-crew-step-schema.mjs): a zod schema is the single source of truth for the org-designer step. It produces JSON Schema and a wire schema stripped of keywords the API rejects. It validates a sample and rejects money fields, dangling `reportsTo` and an open schema.
- [examples/03-economics.ts](examples/03-economics.ts) + [03-economics.test.ts](examples/03-economics.test.ts): pure functions. They compute the agent monthly cost range (model + review + oversight), labeled `estimate`, and the human wage (median hourly × 173.33 / × 2080), labeled `derived`. Money is rounded in integer cents and there is no savings field.

## How examples were verified (2026-12-11, Node v22.23.5)
- 01: **Not run**. It is a design document. Its numbers were checked against the Netlify and Claude notes above and against D-08/D-09.
- 02: `node --test 02-crew-step-schema.mjs`, run from scratch with zod 4.6.7 installed there (no deps in the repo). Result: **7 passed, 0 failed**.
- 03: `node --test examples/03-economics.test.ts`, run in place with no deps (Node 22 strips TS types natively). Result: **7 passed, 0 failed**. Also `tsc --noEmit --strict --erasableSyntaxOnly` (TypeScript 7.0.2, in scratch): **0 errors**. The pricing in the fixture is a placeholder copied from the doc 04 draft and labeled unverified. The real numbers belong in pricing.json.

## Contradictions with repo docs (reported to the orchestrator)
- Resolved by D-21: docs/04 used an SDK timeout of 50_000 ms and Opus with thinking. The SDK client is created with `maxRetries: 0` and `timeout: 45_000`; our step runner retries (up to 2 per step, D-27). D-08 (Sonnet/Haiku) still wins over Opus.
- Resolved by D-23: the docs/04 zod schemas carry min/max/length bounds. Schemas sent to the API carry no min/max keywords; the bounds are enforced with zod after parsing (example 02 strips them from the wire schema).
- Resolved by D-23: docs/07 uses the `zod-to-json-schema` package. Use zod 4's native `z.toJSONSchema` and strip bounds.
- docs/07 §2.1 uses annual/12 and "Savings %", which contradicts D-04 and D-16. Decisions win: monthly = hourly × 173.33, and no "Savings %" anywhere (example 03 follows this).
