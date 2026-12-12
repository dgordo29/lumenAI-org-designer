# Zod 4: schemas, parse/safeParse, inferred types, z.toJSONSchema
Source: https://zod.dev/basics ; https://zod.dev/json-schema
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-23

Current release per zod.dev on the retrieval date: **Zod 4.6** (installed in scratch: zod 4.6.7).
Import style in the docs: `import * as z from "zod"`.

## Parsing
- `schema.parse(x)` returns a strongly typed **deep clone** or throws `z.ZodError`
  (`error.issues[]` with `code`, `path`, `message`, e.g. `invalid_type`).
- `schema.safeParse(x)` returns a discriminated union: `{ success: true, data }` or
  `{ success: false, error }` – no try/catch.
- Async refinements/transforms need `parseAsync` / `safeParseAsync`.
- New: `schema.validate(x)` / `z.validate(schema, x)` returns a boolean, builds no error, stops at
  the first failure, acts as a type guard; up to 16× faster than `.safeParse().success` on invalid
  input. `safeParse` reports **every** issue, so bound large untrusted inputs with `.max()` or a
  request body limit.
- Types: `type T = z.infer<typeof Schema>`; with transforms use `z.input<>` / `z.output<>`.

## `z.toJSONSchema(schema, params?)` (native since zod 4.0)
- Default target **draft-2020-12**; also `"draft-07"`, `"draft-04"`, `"openapi-3.0"`.
- `io: "output"` (default) describes the output type; `io: "input"` the input type
  (for pipes, defaults, coercion).
- **Objects:** plain `z.object()` emits `additionalProperties: false` in output mode (zod strips
  unknown keys); not set in input mode. `z.strictObject()` always sets it; `z.looseObject()` never.
- `nullable` → `type: [T, "null"]`, or `anyOf` when the inner schema can't be a bare type.
  `optional` emits the inner schema (the key just isn't in `required`).
- Unrepresentable (throw by default): `bigint`, `int64`, `symbol`, `undefined`, `void`, `date`,
  `map`, `set`, `transform`, `nan`, `custom`, `multipleOf(0)`. `unrepresentable: "any"` turns them
  into `{}`; a function can substitute per case.
- `cycles: "ref"` (default) breaks cycles with `$ref`; `"throw"` errors. `reused: "inline"`
  (default) or `"ref"` (extract to `$defs`).
- `metadata` registry: `.meta({ title, description, examples, id })` fields are copied into the
  output and **override** generated keywords. `override(ctx)` mutates `ctx.jsonSchema` directly.
- String formats map to `format` (`email`, `date-time`, `date`, `uuid`, `uri`, …) or `pattern`.
  `z.int()` → `integer`.
- `z.fromJSONSchema()` exists but is **experimental**.

## What this means for LumenAI
- Round three (D-31): schemas live in `netlify/functions/_lib/schemas/`, and the crew wire schemas in `crew/*.md` are the source of truth for crew outputs (doc 04 §3); a test keeps the zod schemas in lockstep with them.
- zod is the **single source of truth** for every other contract: types via
  `z.infer`, the JSON Schema via `z.toJSONSchema`, runtime validation via `safeParse`. Never
  hand-write a parallel JSON Schema.
- docs/07 §2.2 says `zodToJsonSchema(schema)`; with zod 4 the native `z.toJSONSchema` replaces the
  third-party `zod-to-json-schema` package (D-23 confirms: native `z.toJSONSchema`, bounds stripped
  from the wire schema). Update that test when it is written.
- Use `z.strictObject()` for crew outputs so a stray money field fails with `unrecognized_keys`
  instead of being silently stripped (example 02 checks this).
- Refinements (`superRefine` for cross-references) don't appear in JSON Schema – they run only in
  code, which is fine: the model gets the shape, code enforces the rules.
- `z.toJSONSchema` output still contains `minLength`, `maximum`, `maxItems`, … which Claude's
  structured outputs reject (400). Either let the Anthropic SDK helper transform the schema, or
  derive a wire schema by stripping them (example 02), and always re-run the full zod schema.
- Use `safeParse` at boundaries (requests, Blobs reads, crew outputs) and map failures to typed
  errors; use `.validate()` for cheap yes/no checks on large untrusted input.
