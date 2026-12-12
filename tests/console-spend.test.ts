// Console spend ledger unit tests (D-27, D-42).
import { describe, expect, test } from 'vitest';
import { MemoryKV } from '../netlify/functions/_lib/console-store.ts';
import {
  CONSOLE_PRICES, consoleCaps, isConsoleModel, costUsd, reserveConsoleSpend, settleConsoleSpend, spendKeys, worstCaseUsd,
} from '../netlify/functions/_lib/console-spend.ts';
import { readFileSync } from 'node:fs';

const NOW = new Date('2026-12-12T15:00:00Z');

describe('console spend', () => {
  test('Eastern dates: 23:30 ET on Dec 31 is still December in New York', () => {
    expect(spendKeys(new Date('2027-01-01T04:30:00Z'))).toEqual({ day: 'console/2026-12-31', month: 'console/month-2026-12' });
    expect(spendKeys(new Date('2027-01-01T05:30:00Z'))).toEqual({ day: 'console/2027-01-01', month: 'console/month-2027-01' });
  });

  test('cost estimates per model, cache tokens included; unknown model priced as Opus', () => {
    expect(costUsd('claude-opus-5-5', { input_tokens: 1_000_000, output_tokens: 0 })).toBeCloseTo(4);
    expect(costUsd('claude-sonnet-5-5', { input_tokens: 0, output_tokens: 1_000_000 })).toBeCloseTo(10);
    expect(costUsd('claude-sonnet-5-5', { cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 1_000_000 })).toBeCloseTo(2.6);
    expect(costUsd('mystery', { input_tokens: 1_000_000 })).toBeGreaterThanOrEqual(4);
    expect(worstCaseUsd('claude-opus-5-5', 30_000, 8_000)).toBeCloseTo(10_000 * 5 / 1e6 + 8_000 * 20 / 1e6);
    expect(Object.keys(CONSOLE_PRICES).some((k) => /fable|mythos/.test(k))).toBe(false);
  });

  test('defaults $3/day and $10/month; bad env values fall back to defaults', () => {
    expect(consoleCaps({})).toEqual({ dayUsd: 3, monthUsd: 10 });
    expect(consoleCaps({ CONSOLE_DAILY_SPEND_CAP_USD: 'abc', CONSOLE_MONTHLY_SPEND_CAP_USD: '-1' })).toEqual({ dayUsd: 3, monthUsd: 10 });
    expect(consoleCaps({ CONSOLE_DAILY_SPEND_CAP_USD: '1.5', CONSOLE_MONTHLY_SPEND_CAP_USD: '5' })).toEqual({ dayUsd: 1.5, monthUsd: 5 });
  });

  test('concurrent reservations never pass the cap', async () => {
    const kv = new MemoryKV();
    const caps = { dayUsd: 1, monthUsd: 10 };
    const results = await Promise.all(Array.from({ length: 10 }, () => reserveConsoleSpend(kv, 0.3, caps, NOW)));
    const ok = results.filter((r) => r.ok).length;
    const day = (await kv.get<{ usd: number }>(spendKeys(NOW).day))!.value.usd;
    expect(day).toBeLessThanOrEqual(1);
    expect(day).toBeCloseTo(ok * 0.3, 6);
    expect(ok).toBeLessThanOrEqual(3);
  });

  test('settle replaces the reservation with the actual cost, never below zero', async () => {
    const kv = new MemoryKV();
    const r = await reserveConsoleSpend(kv, 0.5, { dayUsd: 3, monthUsd: 10 }, NOW);
    if (!r.ok) throw new Error('reserve failed');
    await settleConsoleSpend(kv, r.keys, 0.5, 0.02);
    expect((await kv.get<{ usd: number }>(r.keys.day))!.value.usd).toBeCloseTo(0.02, 6);
    expect((await kv.get<{ usd: number }>(r.keys.month))!.value.usd).toBeCloseTo(0.02, 6);
  });

  test('prices come from data/pricing.json; the console never prices Fable or Mythos (D-10, D-33)', () => {
    const pricing = JSON.parse(readFileSync(new URL('../data/pricing.json', import.meta.url), 'utf8'));
    for (const [id, p] of Object.entries(CONSOLE_PRICES)) {
      const m = pricing.models[id];
      expect(p).toEqual({ input: m.inPerM, output: m.outPerM, cacheRead: m.cacheReadPerM, cacheWrite: m.cacheWrite5mPerM });
    }
    expect(isConsoleModel('claude-opus-5-5')).toBe(true);
    expect(isConsoleModel('claude-fable-5-2')).toBe(false);
    expect(isConsoleModel('claude-opus-4-8')).toBe(false);
  });
});
