# TypeScript: strict mode, discriminated unions, exhaustiveness, satisfies
Source: https://www.typescriptlang.org/tsconfig/#strict ; https://www.typescriptlang.org/tsconfig/#noUncheckedIndexedAccess ; https://www.typescriptlang.org/tsconfig/#exactOptionalPropertyTypes ; https://www.typescriptlang.org/docs/handbook/2/narrowing.html ; https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-9.html
Retrieved: 2026-12-11

## `strict`
- Turns on the whole strict family: `alwaysStrict`, `strictNullChecks`, `strictBindCallApply`,
  `strictBuiltinIteratorReturn`, `strictFunctionTypes`, `strictPropertyInitialization`,
  `noImplicitAny`, `noImplicitThis`, `useUnknownInCatchVariables`. Individual checks can be turned off.
- Future TypeScript versions may add checks under this flag, so upgrades can surface new errors.
- The reference page now lists `strict` as **Recommended, Default: `true`** (on the retrieval date;
  `tsc` in scratch was 7.0.2). Still set it explicitly in `tsconfig.json`.
- Not in the strict family, worth adding:
  - `noUncheckedIndexedAccess`: index-signature reads become `T | undefined`.
  - `exactOptionalPropertyTypes`: `prop?: "a" | "b"` no longer accepts an explicit `undefined`
    (absent ≠ `undefined`, matching JSON Schema's present-vs-missing distinction).

## Discriminated unions
- When every member of a union has a common property with **literal** types (the discriminant,
  e.g. `kind: "circle" | "square"`), checking it (`if`, `switch`) narrows to the matching member.
- Prefer separate member types with required fields over one interface with optional fields:
  optional fields force `!` assertions; the union makes the type checker do the work.
- The handbook calls them good for messages over the network and state-machine events.

## Exhaustiveness with `never`
```ts
default: { const _exhaustive: never = shape; return _exhaustive; }
```
Adding a new union member makes this line a compile error until the new case is handled.

## `satisfies` (TS 4.9+)
- `expr satisfies T` checks that `expr` matches `T` **without changing its inferred type**.
- Catches typos and missing/extra keys (`satisfies Record<Colors, unknown>` flags an unlisted key)
  while keeping literal property types (`palette.green.toUpperCase()` still works).
- Contrast: an annotation (`const x: T = …`) widens to `T` and loses the specific types.

## What this means for LumenAI
- `tsconfig.json` for functions, `netlify/functions/_lib` (D-31) and scripts: `strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`. Wage lookups (`snapshot[soc][area]`) then return `| undefined`,
  forcing the national/OEWS-file/PayCrunch fallback path (D-06) to be handled, never assumed.
- Model step results and errors as discriminated unions, e.g.
  `{ status: "ok", output } | { status: "refused", category } | { status: "incomplete" } | { status: "timeout" }`,
  and the run state as `{ step: 1..5, phase: "pending" | "running" | "done" | "failed" }`; switch
  exhaustively with `never` so a new state can't be forgotten in the UI or the handler.
- zod's `safeParse` result is itself a discriminated union on `success`.
- Use `satisfies` for config tables that must be complete but keep literal types: the crew step
  table (model, effort, `max_tokens`, timeout per step, D-08/D-09), `pricing.json` loaders, and the
  path allow-list – e.g. `const STEPS = {...} satisfies Record<StepId, StepConfig>`.
- Node 22 runs erasable-only TS directly (type stripping), so prefer `as const` unions over `enum`
  and avoid namespaces/parameter properties in `netlify/functions/_lib` (example 03 runs this way; `tsc
  --erasableSyntaxOnly --strict` passes).
