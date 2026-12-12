// Runs the shared D-39 golden cases against the reference module, plus input guards.
// Run: node --test knowledge/bls-data-engineer/examples/04-economics-reference.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerGolden } from '../../../tests/economics-golden.mjs';
import * as ref from './04-economics-reference.mjs';

registerGolden(test, assert, ref, 'reference');

test('reference: negative and non-finite inputs are refused', () => {
  assert.throws(() => ref.monthlyFromHourly(-1), RangeError);
  assert.throws(() => ref.annualFromHourly(Number.NaN), RangeError);
  assert.throws(() => ref.modelCostUsd({ tasks: 1, inTok: -5, outTok: 0 }, { inPerM: 1, outPerM: 1 }), RangeError);
});

test('reference: round2 rounds half away from zero on the cent', () => {
  assert.equal(ref.round2(1.005), 1.01);
  assert.equal(ref.round2(4191.1194), 4191.12);
  assert.equal(ref.round2(-0.004), 0);
});
