// Golden tests for the economics module (D-39). Run: node --test tests/*.test.mjs
// Target: netlify/functions/_lib/economics.ts (D-31). Node 22 strips TypeScript types on import,
// so no build step is needed. The same cases also run against the reference module in
// knowledge/bls-data-engineer/examples/04-economics-reference.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerGolden } from './economics-golden.mjs';
import * as economics from '../netlify/functions/_lib/economics.ts';

registerGolden(test, assert, economics, 'economics.ts');
