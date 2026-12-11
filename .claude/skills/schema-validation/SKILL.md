---
name: schema-validation
description: "Design and enforce zod / JSON Schema contracts at every boundary: crew outputs, API requests, Blobs records, wage snapshot. Use when defining or changing a data shape."
user-invocable: false
---
# Schema design and validation

- One zod schema per contract in `src/lib/schemas/`. Derive TypeScript types from it (`z.infer`). Generate the JSON Schema the Claude API needs from the same source, or keep `crew/*.md` schemas and zod in lockstep with a test.
- Claude structured outputs: `type: object`, `additionalProperties: false`, every property in `required` (use `null` unions for optional values), enums for closed sets. Put numeric range checks in zod after the call, not in the JSON Schema.
- Crew schemas **contain no currency fields**. A test fails if any schema has a property named like `cost`, `price`, `usd`, `salary` or `wage`.
- IDs link steps: processes `P#`, tasks `T#`, roles `R#`, gates `G#`, assumptions `A#`. Validators check that every referenced ID exists in an earlier step.
- Version every stored shape (`schemaVersion`). A breaking change bumps the version and updates fixtures in the same commit.
- Validate on read as well as write (snapshot files, Blobs records).
