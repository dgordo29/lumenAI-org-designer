// Hand-calculated golden cases for the economics module (D-04, D-39). Shared by
// tests/economics.test.mjs (the app module, once it exists) and the bls-data-engineer
// reference example. Every expected value below was worked out by hand; the arithmetic is
// written next to it so a reviewer can re-check it without running anything.
//
// Spec'd signature of netlify/functions/_lib/economics.ts (D-31, D-39). Pure functions, USD,
// every return value rounded to cents (round half away from zero on the cent):
//   export const HOURS_PER_MONTH = 173.33;   // 2,080 / 12 (D-04)
//   export const HOURS_PER_YEAR = 2080;
//   export function monthlyFromHourly(hourly: number): number;            // derived
//   export function annualFromHourly(hourly: number): number;             // derived
//   export function hourlyFromAnnual(annual: number): number;             // derived (D-37)
//   export function modelCostUsd(w: { tasks: number; inTok: number; outTok: number },
//                                price: { inPerM: number; outPerM: number }): number;
//   export function reviewCostUsd(reviewMinutesPerMonth: number, approverHourly: number): number;
//   export function humanTaskMonthlyUsd(tasks: { occurrencesPerMonth: number; minutesPerOccurrence: number }[],
//                                       hourly: number): number;
// Owners: bls-data-engineer (cases) + software-architect (signature); review pair per the roster.

export const SONNET = { inPerM: 2.0, outPerM: 10.0 };   // claude-sonnet-5-5, pricing 2026-12-11
export const HAIKU = { inPerM: 0.1, outPerM: 0.5 };     // claude-haiku-5-5, prompts <= 100K tokens

export const CASES = [
  // D-39 headline: 43-3031 Bookkeeping clerks, Miami 0033100, May 2025, $24.18/hour.
  { name: 'monthly from $24.18/h: 24.18 x 173.33 = 4,191.1194 -> 4,191.12', fn: 'monthlyFromHourly', args: [24.18], expected: 4191.12 },
  { name: 'annual from $24.18/h: 24.18 x 2,080 = 50,294.40', fn: 'annualFromHourly', args: [24.18], expected: 50294.4 },
  { name: 'hourly from published annual $50,300: 50,300 / 2,080 = 24.1827 -> 24.18 (D-37)', fn: 'hourlyFromAnnual', args: [50300], expected: 24.18 },
  { name: 'monthly from $24.00/h: 24 x 173.33 = 4,159.92', fn: 'monthlyFromHourly', args: [24], expected: 4159.92 },
  { name: 'monthly from $0: 0', fn: 'monthlyFromHourly', args: [0], expected: 0 },
  // Model cost (doc 04 §4.3): tasks x (in x P_in + out x P_out) / 1e6
  { name: 'Sonnet low: 400 x (3,000 x 2 + 1,000 x 10) / 1e6 = 6.40', fn: 'modelCostUsd', args: [{ tasks: 400, inTok: 3000, outTok: 1000 }, SONNET], expected: 6.4 },
  { name: 'Sonnet high: 800 x (6,000 x 2 + 2,500 x 10) / 1e6 = 29.60', fn: 'modelCostUsd', args: [{ tasks: 800, inTok: 6000, outTok: 2500 }, SONNET], expected: 29.6 },
  { name: 'Haiku: 1,000 x (2,000 x 0.10 + 500 x 0.50) / 1e6 = 0.45', fn: 'modelCostUsd', args: [{ tasks: 1000, inTok: 2000, outTok: 500 }, HAIKU], expected: 0.45 },
  { name: 'zero tasks cost nothing', fn: 'modelCostUsd', args: [{ tasks: 0, inTok: 5000, outTok: 2000 }, SONNET], expected: 0 },
  // Review time (doc 04 §4.3): 40-80 events x 3 min at $25.00/h
  { name: 'review: 120 min at $25/h = 50.00', fn: 'reviewCostUsd', args: [120, 25], expected: 50 },
  { name: 'review: 240 min at $25/h = 100.00', fn: 'reviewCostUsd', args: [240, 25], expected: 100 },
  // Human task hours: (120 x 15 + 60 x 30) / 60 = 60 h x 24.18 = 1,450.80
  { name: 'human task hours: 60 h x $24.18 = 1,450.80', fn: 'humanTaskMonthlyUsd', args: [[{ occurrencesPerMonth: 120, minutesPerOccurrence: 15 }, { occurrencesPerMonth: 60, minutesPerOccurrence: 30 }], 24.18], expected: 1450.8 },
];

/** Registers every golden case on node:test's `test` against module `mod`. */
export function registerGolden(test, assert, mod, label) {
  test(`${label}: constants are 173.33 and 2,080 (D-04)`, () => {
    assert.equal(mod.HOURS_PER_MONTH, 173.33);
    assert.equal(mod.HOURS_PER_YEAR, 2080);
  });
  for (const c of CASES) test(`${label}: ${c.name}`, () => assert.equal(mod[c.fn](...c.args), c.expected));
  test(`${label}: low <= high and doubling the price doubles model cost`, () => {
    const low = mod.modelCostUsd({ tasks: 400, inTok: 3000, outTok: 1000 }, SONNET);
    const high = mod.modelCostUsd({ tasks: 800, inTok: 6000, outTok: 2500 }, SONNET);
    assert.ok(low <= high);
    assert.equal(mod.modelCostUsd({ tasks: 400, inTok: 3000, outTok: 1000 }, { inPerM: 4, outPerM: 20 }), 2 * low);
  });
}
