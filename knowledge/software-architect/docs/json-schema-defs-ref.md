# JSON Schema structuring: $id, $ref, $defs, recursion, bundling
Source: https://json-schema.org/understanding-json-schema/structuring
Retrieved: 2026-12-11

## Identification
- Schemas are identified by **non-relative URIs**. Identifiers are names, not necessarily
  network-addressable; implementations normally load schemas into an internal database rather than
  fetching `https://` or `file://`.
- Base URI: the retrieval URI, or `$id` at the root (a URI-reference without fragment resolved
  against the retrieval URI). Recommendation: use an **absolute** `$id`, so the schema also works
  as an anonymous schema. (Draft 4 spelled it `id`.)
- Subschemas can be addressed with a JSON Pointer fragment (`…/address#/properties/street_address`)
  or with `$anchor` (`#street_address`; must start with a letter, then letters, digits, `-`, `_`, `:`, `.`).

## `$ref`
- Value is a URI-reference resolved against the schema's base URI; the referenced schema is applied
  to the instance.
- In 2020-12 / 2019-09, `$ref` can sit next to other keywords. **In drafts 4–7**, an object with
  `$ref` is a pure reference and sibling keywords are **ignored**.
- Relative `$ref`s in an anonymous schema (no base URI) may be unresolvable; absolute ones work.

## `$defs`
- Standard place for subschemas reused inside the same document:
  `"properties": { "first_name": { "$ref": "#/$defs/name" } }, "$defs": { "name": { "type": "string" } }`.
- Also improves readability: name complex parts and reference them.
- Guidance: limit `$ref` to an external schema or an internal `$defs` entry.

## Recursion
- `{"$ref": "#"}` makes a schema recursive (e.g. a person with `children` of persons) – allowed.
- A `$ref` that only points to another `$ref` in a loop (`alice` → `bob` → `alice`) is disallowed.

## Bundling
- `$id` inside a subschema marks an **embedded schema resource**; a document with several is a
  Compound Schema Document. References must resolve the same bundled or unbundled, so a bundled
  schema is referenced by its `$id`, not `#/$defs/address`.
- Embedded resources may use different `$schema` dialects in 2020-12; in drafts 4–7 a sub-`$id` is
  only a base-URI change. The page advises using bundling tools rather than hand-writing this.

## What this means for LumenAI
- Each crew step schema is **one self-contained document** with internal `#/$defs/...` refs only.
  Claude's structured outputs support `$ref`/`$defs`/`definitions` but **not external `$ref`**
  (`http://…`) and **not recursive schemas** – so no `{"$ref": "#"}`.
- The org chart is a tree, but its schema must not be recursive. Model it flat: `roles[]` with
  `reportsTo: Id | null`, and build the tree in code (with a zod refinement that every `reportsTo`
  exists and there is one root). That is what software-architect example 02 does.
- `z.toJSONSchema` inlines reused schemas by default and can emit `$defs` with `reused: "ref"`;
  inlining is simpler for the wire schema, `$defs` is nicer for a published contract file.
- If contracts are later published as files (e.g. for the Agent Console), give each an absolute
  `$id` such as `https://lumenai.example/schemas/org-designer-1.json` – an identifier only, never
  fetched at runtime.
