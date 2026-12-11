// Golden + property tests for 03-economics.ts, using only node:test and node:assert.
// Run: node --test 03-economics.test.ts   (Node 22 strips the types; no build step, no deps)
// Verified: node --test 03-economics.test.ts -> 7 passed, 0 failed (Node 22.23.5, 2026-12-11).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  agentMonthlyCost, derivedWage, costComparison, FIXTURE_PRICING, HOURS_PER_MONTH,
  type AgentAssumptions, type WageRecord,
} from './03-economics.ts';

// docs/04 section 4.3 worked example: bookkeeping assistant on Sonnet.
const bookkeeping: AgentAssumptions = {
  roleId: 'bookkeeping',
  modelTier: 'sonnet',
  tasksPerMonth: { low: 400, high: 800 },
  inputTokensPerTask: { low: 3000, high: 6000 },
  outputTokensPerTask: { low: 1000, high: 2500 },
  reviewEventsPerMonth: { low: 40, high: 80 },
  reviewMinutesPerEvent: 3,
};
// Example wage records (illustrative numbers, not real OEWS values).
const approver: WageRecord = { soc: '11-9141', area: '0045300', medianHourly: 25.0, source: 'bls-api-v1', dataYear: 2025 };
const clerk: WageRecord = { soc: '43-3031', area: '0045300', medianHourly: 23.45, source: 'bls-api-v1', dataYear: 2025 };

test('golden: docs/04 worked example, to the cent', () => {
  const r = agentMonthlyCost(bookkeeping, approver.medianHourly, FIXTURE_PRICING);
  assert.deepEqual(r.breakdown, {
    model: { low: 6.4, high: 29.6 },       // 400*(3000*2+1000*10)/1e6 ; 800*(6000*2+2500*10)/1e6
    review: { low: 50, high: 100 },         // 40|80 events * 3 min * $25/h
    oversight: { low: 25, high: 100 },      // 1|4 h * $25/h
  });
  assert.deepEqual(r.usd, { low: 81.4, high: 229.6 });
  assert.equal(r.label, 'estimate');
});

test('golden: derived wage = hourly x 173.33 and x 2,080, labelled derived', () => {
  const w = derivedWage(clerk);
  assert.equal(w.monthlyUsd, 4064.59);     // 23.45 * 173.33 = 4064.5885 -> half-up
  assert.equal(w.annualUsd, 48776);        // 23.45 * 2080
  assert.equal(w.label, 'derived');
  assert.equal(w.source, 'bls-api-v1');
  assert.equal(derivedWage({ ...clerk, medianHourly: 25 }).monthlyUsd, 4333.25);
  assert.equal(HOURS_PER_MONTH, 173.33);
});

test('assumptions are listed next to every estimate (D-16)', () => {
  const r = agentMonthlyCost(bookkeeping, approver.medianHourly, FIXTURE_PRICING);
  assert.ok(r.assumptions.length >= 5);
  assert.match(r.assumptions[0], /claude-sonnet-5-5/);
  assert.ok(r.assumptions.some((s) => /400–800 tasks per month/.test(s)));
  assert.ok(!r.assumptions.some((s) => /fable/i.test(s)));   // D-10
});

test('comparison row has two labelled figures and no savings/difference field', () => {
  const row = costComparison(bookkeeping, clerk, approver, FIXTURE_PRICING);
  assert.deepEqual(Object.keys(row).sort(), ['agent', 'humanFullTimeRole', 'roleId']);
  assert.ok(!/saving|difference|delta/i.test(JSON.stringify(row)));
  assert.equal(row.agent.label, 'estimate');
  assert.equal(row.humanFullTimeRole.label, 'derived');
});

test('properties: low <= high, zero tasks -> zero model cost, doubling price doubles model cost', () => {
  const r = agentMonthlyCost(bookkeeping, 25, FIXTURE_PRICING);
  for (const part of Object.values(r.breakdown)) assert.ok(part.low <= part.high);
  const zero = agentMonthlyCost({ ...bookkeeping, tasksPerMonth: { low: 0, high: 0 } }, 25, FIXTURE_PRICING);
  assert.deepEqual(zero.breakdown.model, { low: 0, high: 0 });
  const doubled = { ...FIXTURE_PRICING, models: { ...FIXTURE_PRICING.models, sonnet: { modelId: 'claude-sonnet-5-5', inPerM: 4, outPerM: 20 } } };
  assert.deepEqual(agentMonthlyCost(bookkeeping, 25, doubled).breakdown.model, { low: 12.8, high: 59.2 });
});

test('haiku tier uses haiku prices', () => {
  const r = agentMonthlyCost({ ...bookkeeping, modelTier: 'haiku' }, 25, FIXTURE_PRICING);
  assert.deepEqual(r.breakdown.model, { low: 0.32, high: 1.48 }); // 400*(3000*0.1+1000*0.5)/1e6 ; 800*(6000*0.1+2500*0.5)/1e6
  assert.match(r.assumptions[0], /claude-haiku-5-5/);
});

test('bad inputs throw instead of producing a silent number', () => {
  assert.throws(() => agentMonthlyCost({ ...bookkeeping, tasksPerMonth: { low: 900, high: 100 } }, 25, FIXTURE_PRICING), RangeError);
  assert.throws(() => agentMonthlyCost({ ...bookkeeping, inputTokensPerTask: { low: NaN, high: 1 } }, 25, FIXTURE_PRICING), RangeError);
  assert.throws(() => derivedWage({ ...clerk, medianHourly: 0 }), RangeError);
  assert.throws(() => agentMonthlyCost({ ...bookkeeping, modelTier: 'opus' as never }, 25, FIXTURE_PRICING), /no price/);
});
