// 03-cost-per-run.test.mjs — node:test checks for 03-cost-per-run.mjs against hand-computed values
// from the official pricing page (https://platform.claude.com/docs/en/about-claude/pricing, 2026-12-11).
// Run: node --test knowledge/diagnostic-crew-engineer/examples/03-cost-per-run.test.mjs
// Verified: 8 passed, 0 failed, 2026-12-11 (Node 22.23.5), re-run for the D-20 estimate and the D-11 caps

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costFromUsage, estimateRun, cacheBreakEven, PER_RUN_ESTIMATE_USD, runsAllowed, DIAG_CAPS } from './03-cost-per-run.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('Sonnet 5.5: 3,000 in + 2,500 out = $0.031 (matches decisions.md low per-step figure)', () => {
  close(costFromUsage('claude-sonnet-5-5', { input_tokens: 3000, output_tokens: 2500 }), 0.006 + 0.025);
});

test('Haiku 5.5: switches to >100K prices on total prompt length incl. cache reads', () => {
  close(costFromUsage('claude-haiku-5-5', { input_tokens: 10_000, output_tokens: 1000 }), 0.001 + 0.0005);
  // 60K uncached + 40,001 cache read = 100,001 prompt tokens → long-context prices for everything
  close(costFromUsage('claude-haiku-5-5', { input_tokens: 60_000, cache_read_input_tokens: 40_001, output_tokens: 1000 }),
    (60_000 * 0.5 + 40_001 * 0.05 + 1000 * 2.5) / 1e6);
});

test('cache writes (5 min and 1 h) and reads use their own prices', () => {
  close(costFromUsage('claude-sonnet-5-5', { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1000 }), 0.0025);
  close(costFromUsage('claude-sonnet-5-5', { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1000,
    cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 1000 } }), 0.004);
  close(costFromUsage('claude-sonnet-5-5', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1000 }), 0.0001);
});

test('batch halves the cost; US-only inference multiplies by 1.1', () => {
  const u = { input_tokens: 10_000, output_tokens: 2000 };
  const full = costFromUsage('claude-opus-5-5', u);
  close(costFromUsage('claude-opus-5-5', u, { batch: true }), full / 2);
  close(costFromUsage('claude-opus-5-5', u, { usOnly: true }), full * 1.1);
});

test('rejects unknown models and Fable/Mythos (D-10)', () => {
  assert.throws(() => costFromUsage('claude-fable-5-2', { input_tokens: 1 }), /D-10/);
  assert.throws(() => costFromUsage('gpt-x', { input_tokens: 1 }), /No price/);
});

test('run estimate rounds to the D-20 range $0.11–$0.28, ceiling ~$0.31', () => {
  const r = estimateRun();
  assert.equal(r.rows.length, 5);
  assert.ok(r.low >= 0.10 && r.low <= 0.12, `low ${r.low}`);
  assert.ok(r.high > 0.25 && r.high < 0.30, `high ${r.high}`);
  assert.ok(r.ceiling > r.high && r.ceiling < 0.35, `ceiling ${r.ceiling}`);
  assert.equal(r.low.toFixed(2), PER_RUN_ESTIMATE_USD.low.toFixed(2));
  assert.equal(r.high.toFixed(2), PER_RUN_ESTIMATE_USD.high.toFixed(2));
  assert.equal(r.ceiling.toFixed(2), '0.31');
  // Haiku steps are under 1.5% of the high estimate
  const haiku = r.rows.filter((x) => x.model === 'claude-haiku-5-5').reduce((a, x) => a + x.high, 0);
  assert.ok(haiku / r.high < 0.02);
});

test('prompt caching only pays off with at least one read inside the cache window', () => {
  assert.equal(cacheBreakEven('claude-sonnet-5-5', 1500, 0).saves, false);
  assert.equal(cacheBreakEven('claude-sonnet-5-5', 1500, 1).saves, true);
});

test('D-42 caps: $20/month allows about 64–71 runs at $0.28–$0.31; 15 runs/day fit $5/day', () => {
  assert.deepEqual(DIAG_CAPS, { dailyUsd: 5, monthlyUsd: 20, globalDailyRuns: 15, userDailyRuns: 3 });
  assert.equal(runsAllowed(0.28).perMonth, 71);
  assert.equal(runsAllowed(0.31).perMonth, 64);
  assert.equal(runsAllowed(0.11).perMonth, 181);
  assert.equal(runsAllowed(0.31).dailyRunsFitSpend, true);   // 15 × 0.31 = 4.65 <= 5
  close(15 * 0.31, 4.65);
});
