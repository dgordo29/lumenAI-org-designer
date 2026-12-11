# Claude API structured outputs as the crew contract boundary
Source: https://platform.claude.com/docs/en/build-with-claude/structured-outputs
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-23

## What it is
- **JSON outputs:** `output_config.format = { type: "json_schema", schema }` constrains the response
  to the schema via constrained decoding (compiled grammar). The JSON arrives in the text content block.
- **Strict tool use:** `strict: true` on a tool validates tool names/inputs. Can be combined with JSON
  outputs in one request.
- SDK helpers (`client.messages.parse()` with a Pydantic model, or the TS zod helper) send the schema
  as `output_config.format` and return `parsed_output`. The old `output_format` parameter is
  deprecated (needs beta header `structured-outputs-2025-11-13`, else 400).

## SDK schema transformation
Helpers: (1) remove unsupported constraints (`minimum`, `maximum`, `minLength`, `maxLength`, …),
(2) append them to the field's `description`, (3) add `additionalProperties: false` to all objects,
(4) filter string formats to the supported list, (5) validate the response against the **original**
schema if the helper validates. With a raw schema you must do this yourself (Python offers
`transform_schema()`).

## Supported / not supported
- Supported: all basic types; `enum`/`const` (primitives only); `anyOf`, `allOf` (with limits);
  `$ref`, `$defs`, `definitions`; `default`; `required`; `additionalProperties` **must be `false`**;
  formats `date-time`, `time`, `date`, `duration`, `email`, `hostname`, `uri`, `ipv4`, `ipv6`,
  `uuid`; `minItems` of **0 or 1 only**.
- Not supported (→ **400**): recursive schemas; `oneOf` (use `anyOf`); `not`; `anyOf` alongside
  `type`/`properties` in the same object; conflicting `allOf`; external `$ref`; numeric constraints
  (`minimum`, `maximum`, `multipleOf`); string `minLength`/`maxLength`; array constraints beyond
  `minItems` 0/1; `additionalProperties` other than `false`; complex types in enums.
- Regex `pattern`: anchors, `* + ?`, simple `{n,m}`, classes, groups OK; no backreferences,
  lookaround, `\b`; complex patterns can 400.
- Objects with unknown keys: a map/record has no listed keys, so Claude can only return `{}`; use an
  array of `{ key, value }` instead.

## Behaviour to design around
- **Property order:** required properties first (schema order), then optional ones.
- **Refusal:** `stop_reason: "refusal"`, HTTP 200, tokens billed, output may not match the schema.
  Asking for "reasoning"/step-by-step in a property can trigger a `reasoning_extraction` refusal;
  ask for a short explanation instead.
- **Truncation:** `stop_reason: "max_tokens"` → output may be incomplete/invalid.
- **Enum casing is not guaranteed** (e.g. `"Conversation Topic 3"` vs `"topic 3"`): compare
  case-insensitively; avoid values differing only by case.
- **Complexity limits:** ≤ 20 strict tools, ≤ **24 optional parameters**, ≤ **16 union-typed
  parameters** (`anyOf` or type arrays, e.g. nullable) across all strict schemas in a request;
  internal grammar-size limits ("Schema is too complex for compilation"); 180 s compile timeout.
- **Latency/cost:** first use of a schema pays grammar compilation; compiled grammars are cached
  24 h from last use; changing the schema structure (not name/description) invalidates it. A system
  prompt describing the format is injected (more input tokens), and changing `output_config.format`
  invalidates the prompt cache.
- Incompatible with citations and with message prefilling.

## What this means for LumenAI
- The crew boundary is: **zod schema → JSON Schema → `output_config.format`**, then `stop_reason`
  checks, then full zod `safeParse` in code (D-08). Structured outputs guarantee shape, not business
  rules; zod enforces bounds, SOC/id patterns and cross-references the API can't express.
- Wire schemas must avoid every unsupported keyword above. `z.toJSONSchema` emits `minLength`,
  `maximum`, `maxItems`, `minItems > 1` – strip them (example 02) or use the SDK helper. Decided by
  D-23: the wire schema has no min/max keywords; bounds are enforced with zod after parsing.
- Make every property required (nullable where needed) to keep a stable order and stay well under
  the 24-optional / 16-union budgets; example 02 counts both in a test.
- Normalise enum case before validating (`staffedBy: "Agent"` → `"agent"`), as example 02 does.
- Keep schemas stable between deploys and identical across runs so the 24 h grammar cache helps the
  p95 ≤ 30 s target (D-09); measure first-call latency separately in evals.
- Don't add `reasoning` fields; use a short `rationale` string with a length bound enforced in zod.
- No PHI/customer data in schemas: schemas are cached separately from prompts. Our schemas contain
  only field names and enums.
- Matches D-08: no forced `tool_choice`, no prefill; structured outputs via `output_config.format`.
