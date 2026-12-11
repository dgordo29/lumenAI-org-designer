# Structured outputs (JSON outputs with output_config.format)
Source: https://platform.claude.com/docs/en/build-with-claude/structured-outputs
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-23

## What it is
- Constrained decoding: the response text is JSON that matches a JSON Schema you send. No parse
  errors, required fields present, types correct ("Always valid", "No retries needed for schema
  violations") — except in the cases listed under "When the output can still be wrong".
- Two related features share the same schema subset and limits:
  - JSON outputs: `output_config.format` (this note).
  - Strict tool use: `strict: true` on a tool. The crew uses no tools, so only JSON outputs apply.
- No beta header needed. The old `output_format` parameter is deprecated (only works with the
  `structured-outputs-2025-11-13` beta header; otherwise 400).

## Request shape
```json
"output_config": {
  "effort": "low",
  "format": { "type": "json_schema", "schema": { "type": "object", "properties": {…},
              "required": […], "additionalProperties": false } }
}
```
- The JSON comes back in the response's `text` content block. Read only `text` blocks.
- SDK helpers (`messages.parse`, Pydantic / zod helpers, `transform_schema()`) can transform a
  richer schema: they strip unsupported constraints, append them to the field `description`
  (e.g. `{minimum: 100}`), add `additionalProperties: false`, filter formats, and then validate the
  response against the ORIGINAL schema in your code.

## Supported JSON Schema subset
- Types: object, array, string, integer, number, boolean, null.
- `enum` and `const` with strings, numbers, booleans or nulls only.
- `anyOf`, `allOf` (with exceptions below); `$ref`, `$defs`, `definitions` (internal only).
- `default`; `required`; `additionalProperties` — **must be `false` for objects**.
- String `format`: date-time, time, date, duration, email, hostname, uri, ipv4, ipv6, uuid.
- Array `minItems`: only 0 or 1.
- `pattern`: simple regex. Supported: anchors, `* + ?`, simple `{n,m}`, `[] . \d \w \s`, groups.
  Not supported: backreferences, lookahead/lookbehind, `\b \B`, large `{n,m}` ranges.

## Not supported (400 error with details)
- Recursive schemas; external `$ref`; `oneOf` (use `anyOf`); `not`.
- `anyOf` in the same schema object as `type` or `properties` (annotations are fine).
- `allOf` with conflicting schemas, or with 2+ schemas where one directly holds `$ref`/`anyOf`/`allOf`.
- Complex values inside `enum`.
- Numeric constraints (`minimum`, `maximum`, `multipleOf`), string `minLength`/`maxLength`,
  array constraints beyond `minItems` 0/1, `additionalProperties` other than `false`.
- Objects with arbitrary keys: an object with empty `properties` can only come back as `{}`.
  Use an array of `{key, value}` items instead.

## Complexity limits (per request, across all strict schemas)
| Limit | Value |
|---|---|
| Strict tools | 20 |
| Optional parameters (not in `required`) | 24 |
| Parameters with union types (`anyOf` or type arrays like `["string","null"]`) | 16 |
Beyond these, "Schema is too complex for compilation" (400) and a 180 s compilation timeout.
Tips: make fields required, flatten nesting, split requests.

## Performance and cost
- First use of a schema compiles a grammar (extra latency); compiled grammars are cached 24 h
  from last use. Changing schema structure invalidates it; changing only `name`/`description` does not.
- The API injects an extra system prompt describing the format: slightly more input tokens.
- Changing `output_config.format` invalidates the prompt cache for that conversation.
- Property order follows the schema, but required properties come first, then optional ones.

## When the output can still be wrong
- `stop_reason: "refusal"` (HTTP 200, billed): output may not match the schema.
- `stop_reason: "max_tokens"`: output may be cut off; retry with a higher `max_tokens`.
- Enum casing: string `enum`/`const` values may differ in capitalization (typically the first
  letter after a space). Compare case-insensitively; avoid enum values differing only in case.
- A field asking for the model's thinking/step-by-step reasoning can trigger a
  `reasoning_extraction` refusal. Ask for a short explanation instead.

## Compatibility and availability
- Works with batch (50% discount), token counting, streaming, strict tools in the same request.
- Incompatible with citations (400) and with message prefilling.
- Availability: "All models" on the Claude API (Messages API), Bedrock, Google Cloud, Foundry,
  Claude Platform on AWS. Not supported in Managed Agents.
- Data: prompts/outputs eligible for ZDR; the schema itself is cached up to 24 h, so never put
  personal data in property names, enums, consts or patterns.

## What this means for LumenAI
- All five crew schemas (crew/*.md) were checked by `examples/01-validate-crew-schemas.mjs`:
  every object has `additionalProperties: false`, all properties are required (0/24 optional),
  union-type params are 4, 2, 1, 1, 0 (limit 16), step 5's `$ref`/`$defs` is internal and
  non-recursive, no unsupported keywords. **None would be rejected by the API.**
- Because bounds (readiness 1–5, minutes ≤ 480, ≤ 40 tasks, low ≤ expected ≤ high) can't be
  expressed in the API subset, the crew specs enforce them in code after the call. Resolved by
  D-23: the schema sent to the API carries no `minimum`/`maximum`/`exclusive*`/`multipleOf`/
  `minLength`/`maxLength`/`maxItems` or `minItems` above 1; each crew spec has a "Bounds checked in
  code (zod)" list. If the wire schema is generated from zod, use zod 4's native `z.toJSONSchema`
  and strip the bounds; zod checks them after parsing.
- Never use forced `tool_choice` to get JSON (400 on Opus 5.5 and Sonnet 5.5, not on Haiku 5.5;
  see D-08); structured outputs is the supported path.
- Enum values in the crew schemas are single lowercase tokens (`agent`, `read_write`,
  `money_movement`), so the casing caveat is low risk; still lower-case before comparing in zod.
- Keep `verdictReason`, `assumptions`, `mitigation` as short explanations. Don't add fields named
  `reasoning`/`thinking`, which invite `reasoning_extraction` refusals.
- Don't put any business data into schemas (they're cached separately); schemas are static.
