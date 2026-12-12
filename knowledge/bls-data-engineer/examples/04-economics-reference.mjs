// Reference implementation of the economics math (D-04, D-37, D-39). NOT app code: it doesn't
// ship. The app module is netlify/functions/_lib/economics.ts (D-31); copy these rules there.
// Verified: `node --test knowledge/bls-data-engineer/examples/04-economics-reference.test.mjs`
// on Node 22.23.5, 2026-12-12: 16 passed, 0 failed (the shared golden cases in
// tests/economics-golden.mjs).
//
// Rounding: compute in full precision, round once at the end to cents, half away from zero.
// Number.EPSILON nudge keeps cases like 1.005 from rounding down because of binary floats.

export const HOURS_PER_MONTH = 173.33; // 2,080 / 12, labeled "derived" in the UI (D-04)
export const HOURS_PER_YEAR = 2080;

export function round2(x) {
  if (!Number.isFinite(x)) throw new TypeError(`not a finite number: ${x}`);
  const s = Math.sign(x);
  return (s * Math.round((Math.abs(x) + Number.EPSILON) * 100)) / 100 || 0;
}

function nonNegative(x, name) {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < 0) throw new RangeError(`${name} must be a finite number >= 0`);
  return x;
}

export const monthlyFromHourly = (h) => round2(nonNegative(h, 'hourly') * HOURS_PER_MONTH);
export const annualFromHourly = (h) => round2(nonNegative(h, 'hourly') * HOURS_PER_YEAR);
/** D-37: an occupation published only as an annual median gets hourly = annual / 2,080, labeled derived. */
export const hourlyFromAnnual = (a) => round2(nonNegative(a, 'annual') / HOURS_PER_YEAR);

export function modelCostUsd({ tasks, inTok, outTok }, { inPerM, outPerM }) {
  nonNegative(tasks, 'tasks'); nonNegative(inTok, 'inTok'); nonNegative(outTok, 'outTok');
  return round2((tasks * (inTok * inPerM + outTok * outPerM)) / 1e6);
}

export const reviewCostUsd = (minutes, approverHourly) =>
  round2((nonNegative(minutes, 'minutes') / 60) * nonNegative(approverHourly, 'approverHourly'));

export function humanTaskMonthlyUsd(tasks, hourly) {
  const minutes = tasks.reduce((sum, t) =>
    sum + nonNegative(t.occurrencesPerMonth, 'occurrencesPerMonth') * nonNegative(t.minutesPerOccurrence, 'minutesPerOccurrence'), 0);
  return round2((minutes / 60) * nonNegative(hourly, 'hourly'));
}
