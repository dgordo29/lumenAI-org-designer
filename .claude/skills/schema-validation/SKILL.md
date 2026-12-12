---
name: schema-validation
description: "Design and enforce zod / JSON Schema contracts at every boundary: crew outputs, API requests, Blobs records, wage snapshot. Use when defining or changing a data shape."
user-invocable: false
---
# Schema design and validation

- One zod schema per contract in `netlify/functions/_lib/schemas/` (D-31; out of console reach). Derive TypeScript types from it (`z.infer`). Generate the JSON Schema the Claude API needs from the same source with zod 4's native `z.toJSONSchema()` (not `zod-to-json-schema`), or keep `crew/*.md` schemas and zod in lockstep with a test.
- Claude structured outputs: `type: object`, `additionalProperties: false`, every property in `required` (use `null` unions for optional values), enums for closed sets. **No bounds in the wire schema (D-23):** strip `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`, `minLength`, `maxLength`, `maxItems` and any `minItems` above 1 from the generated JSON Schema; zod enforces them after parsing. Each `crew/*.md` lists its "Bounds checked in code". A test fails if a wire schema contains any of these keywords.
- The currency-pattern check runs on crew **output** text only. Dollar amounts the owner writes in the business description are valid input and must not be rejected (D-45); outputs call them "the owner-set limit".
- Crew schemas **contain no currency fields**. A test fails if any schema has a property named like `cost`, `price`, `usd`, `salary` or `wage`.
- IDs link steps: processes `P#`, tasks `T#`, roles `R#`, gates `G#`, assumptions `A#`. Validators check that every referenced ID exists in an earlier step.
- Version every stored shape (`schemaVersion`). A breaking change bumps the version and updates fixtures in the same commit.
- Validate on read as well as write (snapshot files, Blobs records).
