# JSON Schema core keywords: type, object, required, additionalProperties, format
Source: https://json-schema.org/understanding-json-schema/reference/type ; https://json-schema.org/understanding-json-schema/reference/object
Retrieved: 2026-12-11

## `type`
- Basic types: `string`, `number`, `integer`, `object`, `array`, `boolean`, `null`.
- Single string (`{"type": "number"}`: `42` and `42.0` valid, `"42"` invalid) or an array of types
  (`{"type": ["number", "string"]}` = any of them).
- Type-specific keywords:

| Type | Keywords |
|---|---|
| array | `items`, `minItems`, `maxItems`, `uniqueItems` (+ `additionalItems` in older drafts) |
| number/integer | `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf` |
| object | `properties`, `required`, `additionalProperties`, `patternProperties`, `minProperties`, `maxProperties`, `dependencies` |
| string | `minLength`, `maxLength`, `pattern`, `format` |

## `format`
- By default **an annotation only**; it does not affect validation unless the validator is
  configured to assert formats. Implementations may check only some formats, or partially.
- Built-ins include `date-time`, `date`, `time`, `duration`, `email`, `hostname`, `ipv4`, `ipv6`,
  `uuid`, `uri`, `uri-reference`, `json-pointer`, `regex`. Unknown formats are ignored.

## Objects
- `properties`: map of name → schema. Properties not listed are **ignored by this keyword**, so by
  default extra properties are allowed and missing ones are fine (even `{}` validates).
- `required`: array of unique names that must be present. A property set to `null` is present but
  fails `{"type": "string"}` – `null` is not "missing".
- `patternProperties`: regex → schema; regexes are **not anchored**, so use `^…$`.
- `additionalProperties`: schema applied to properties matched by neither `properties` nor
  `patternProperties`. `false` forbids extras; a schema (e.g. `{"type": "string"}`) constrains them.
- **Pitfall:** `additionalProperties` only sees properties declared in the *same subschema*. A
  closed schema inside `allOf` can't be extended: the outer `properties` count as "additional".
- `unevaluatedProperties` (draft 2019-09+) also recognises properties evaluated by subschemas
  (`allOf`, `if/then`), so it can close an extended schema.
- `propertyNames` (draft 6+) validates names regardless of values; `minProperties`/`maxProperties`
  bound the count.

## What this means for LumenAI
- Every crew output object is **closed** (`additionalProperties: false`) and lists **all** properties
  in `required`. Closed objects are what stops a model adding `monthlyCostUsd` (models never produce
  money; `economics.ts` does). Claude's structured outputs also require `additionalProperties: false`.
- Express "optional" as **required + nullable** (`"type": ["string", "null"]`) rather than leaving a
  key out of `required`: missing vs `null` mean different things in JSON Schema, and Claude's
  structured outputs move optional properties after required ones and cap optional parameters at 24.
- Avoid `allOf` composition of closed objects (the extension pitfall above); compose in zod and
  emit one flat schema per step.
- Don't rely on `format` for safety: it may not be asserted. Use `pattern` for SOC codes
  (`^\d{2}-\d{4}$`) and ids, and re-validate with zod in code.
- Blobs records (`runs/*/meta`, quota counters) and `wages-snapshot.json` get schemas too, but they
  never go to Claude, so they may use any keyword (bounds, `minItems > 1`, etc.).
