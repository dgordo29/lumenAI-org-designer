// Golden tests for the economics module (D-39). Run: node --test tests/
// Target: netlify/functions/_lib/economics.ts (D-31). The app isn't built yet, so these tests
// are SKIPPED until that file exists; Node 22 strips TypeScript types on import, so no build
// step is needed once it lands. The same cases run today against the reference module in
// knowledge/bls-data-engineer/examples/04-economics-reference.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CASES, registerGolden } from './economics-golden.mjs';

const target = new URL('../netlify/functions/_lib/economics.ts', import.meta.url);

if (existsSync(fileURLToPath(target))) {
  registerGolden(test, assert, await import(target.href), 'economics.ts');
} else {
  test(`economics.ts golden tests (${CASES.length} cases) — pending until netlify/functions/_lib/economics.ts exists`, { skip: 'app not built yet (D-39)' }, () => {});
}
