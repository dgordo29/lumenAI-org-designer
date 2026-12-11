// Example 3: an economics.ts-style module - pure functions, integer cents, labelled outputs.
//
// What it shows and why it's good:
//  - The boundary from docs/04: models supply counts, minutes and token ranges; ONLY this code
//    turns them into dollars. Inputs are plain data, outputs are plain data, no I/O, no Date.now().
//  - Agent cost is always a {low, high} range labelled "estimate" with its assumptions listed (D-16).
//  - The wage comparison is median hourly x 173.33, labelled "derived" with its source (D-03, D-04).
//  - Money is computed in integer cents and rounded once per line item (half-up), so golden
//    tests can pin values to the cent.
//  - There is deliberately no "savings" or "difference" field: the UI shows two labelled
//    numbers side by side and never promises savings (D-16).
//  - Erasable-only TypeScript (types, `satisfies`, `as const`; no enums/namespaces), so Node 22
//    runs it directly with type stripping, and `tsc --strict` accepts it.
//
// Verified: node --test 03-economics.test.ts (Node 22.23.5, built-in type stripping) -> 7 passed;
//           tsc 7.0.2 --noEmit --strict --erasableSyntaxOnly on both files -> 0 errors (2026-12-11).

export const HOURS_PER_MONTH = 173.33; // D-04: 2,080 / 12, rounded as the owner decided
export const HOURS_PER_YEAR = 2080;    // D-04

export type Range = { low: number; high: number };
export type ModelTier = 'sonnet' | 'haiku';

/** Price table shape (a slice of data/pricing.json). Prices are USD per million tokens. */
export type Pricing = {
  version: string;
  models: Record<ModelTier, { modelId: string; inPerM: number; outPerM: number }>;
  oversightHoursPerAgentRole: Range;
};

/** What the Unit Economist step (model) supplies for one role: counts and tokens only. */
export type AgentAssumptions = {
  roleId: string;
  modelTier: ModelTier;
  tasksPerMonth: Range;
  inputTokensPerTask: Range;
  outputTokensPerTask: Range;       // includes thinking tokens, billed as output
  reviewEventsPerMonth: Range;      // from the Approval Officer step
  reviewMinutesPerEvent: number;
};

/** A wage record as stored in data/wages-snapshot.json (median hourly only, D-03). */
export type WageRecord = {
  soc: string;
  area: string;
  medianHourly: number;
  source: 'bls-api-v1' | 'oews-file' | 'paycrunch';
  dataYear: number;
};

export type AgentMonthlyEstimate = {
  label: 'estimate';
  usd: Range;
  breakdown: { model: Range; review: Range; oversight: Range };
  assumptions: string[];
};

export type DerivedWage = {
  label: 'derived';
  monthlyUsd: number;
  annualUsd: number;
  formula: string;
  source: WageRecord['source'];
  soc: string;
  area: string;
  dataYear: number;
};

const toCents = (usd: number): number => Math.round(usd * 100 + Number.EPSILON);
const fromCents = (cents: number): number => cents / 100;
const fmt = (n: number) => n.toLocaleString('en-US');

function assertRange(name: string, r: Range): void {
  if (!Number.isFinite(r.low) || !Number.isFinite(r.high) || r.low < 0 || r.high < r.low)
    throw new RangeError(`${name}: expected 0 <= low <= high, got ${r.low}..${r.high}`);
}

/** Model spend for one end of the range, in cents. */
function modelCents(tasks: number, inTok: number, outTok: number, p: { inPerM: number; outPerM: number }): number {
  return toCents((tasks * (inTok * p.inPerM + outTok * p.outPerM)) / 1_000_000);
}

/** Monthly agent cost range for one role. Low uses every low input, high every high input. */
export function agentMonthlyCost(a: AgentAssumptions, approverHourly: number, pricing: Pricing): AgentMonthlyEstimate {
  for (const [k, r] of [['tasksPerMonth', a.tasksPerMonth], ['inputTokensPerTask', a.inputTokensPerTask],
    ['outputTokensPerTask', a.outputTokensPerTask], ['reviewEventsPerMonth', a.reviewEventsPerMonth]] as const)
    assertRange(k, r);
  const price = pricing.models[a.modelTier];
  if (!price) throw new Error(`no price for model tier "${a.modelTier}" in pricing ${pricing.version}`);

  const model = {
    low: modelCents(a.tasksPerMonth.low, a.inputTokensPerTask.low, a.outputTokensPerTask.low, price),
    high: modelCents(a.tasksPerMonth.high, a.inputTokensPerTask.high, a.outputTokensPerTask.high, price),
  };
  const review = {
    low: toCents(a.reviewEventsPerMonth.low * (a.reviewMinutesPerEvent / 60) * approverHourly),
    high: toCents(a.reviewEventsPerMonth.high * (a.reviewMinutesPerEvent / 60) * approverHourly),
  };
  const oversight = {
    low: toCents(pricing.oversightHoursPerAgentRole.low * approverHourly),
    high: toCents(pricing.oversightHoursPerAgentRole.high * approverHourly),
  };
  const c = (r: Range): Range => ({ low: fromCents(r.low), high: fromCents(r.high) });

  return {
    label: 'estimate',
    usd: c({ low: model.low + review.low + oversight.low, high: model.high + review.high + oversight.high }),
    breakdown: { model: c(model), review: c(review), oversight: c(oversight) },
    assumptions: [
      `Model: ${price.modelId} at $${price.inPerM}/M input and $${price.outPerM}/M output tokens (pricing ${pricing.version})`,
      `${fmt(a.tasksPerMonth.low)}–${fmt(a.tasksPerMonth.high)} tasks per month`,
      `${fmt(a.inputTokensPerTask.low)}–${fmt(a.inputTokensPerTask.high)} input and ${fmt(a.outputTokensPerTask.low)}–${fmt(a.outputTokensPerTask.high)} output tokens per task`,
      `${a.reviewEventsPerMonth.low}–${a.reviewEventsPerMonth.high} human reviews per month at ${a.reviewMinutesPerEvent} min each`,
      `${pricing.oversightHoursPerAgentRole.low}–${pricing.oversightHoursPerAgentRole.high} h/month of human oversight`,
      `Reviewer time valued at $${approverHourly.toFixed(2)}/h`,
    ],
  };
}

/** Full-time monthly and annual wage from the BLS median hourly figure (D-04). */
export function derivedWage(w: WageRecord): DerivedWage {
  if (!(w.medianHourly > 0)) throw new RangeError(`medianHourly must be > 0 for ${w.soc}/${w.area}`);
  return {
    label: 'derived',
    monthlyUsd: fromCents(toCents(w.medianHourly * HOURS_PER_MONTH)),
    annualUsd: fromCents(toCents(w.medianHourly * HOURS_PER_YEAR)),
    formula: `median hourly $${w.medianHourly.toFixed(2)} × ${HOURS_PER_MONTH} h/month`,
    source: w.source,
    soc: w.soc,
    area: w.area,
    dataYear: w.dataYear,
  };
}

/** One row of the cost view: two labelled figures side by side, no subtraction, no "savings". */
export function costComparison(a: AgentAssumptions, roleWage: WageRecord, approverWage: WageRecord, pricing: Pricing) {
  return {
    roleId: a.roleId,
    agent: agentMonthlyCost(a, approverWage.medianHourly, pricing),
    humanFullTimeRole: derivedWage(roleWage),
  } as const;
}

// Test-only pricing fixture: values copied from the docs/04 section 4.2 draft pricing.json.
// They are NOT verified list prices; the real data/pricing.json must cite its source.
export const FIXTURE_PRICING = {
  version: 'fixture-2026-12-11',
  models: {
    sonnet: { modelId: 'claude-sonnet-5-5', inPerM: 2.0, outPerM: 10.0 },
    haiku: { modelId: 'claude-haiku-5-5', inPerM: 0.1, outPerM: 0.5 },
  },
  oversightHoursPerAgentRole: { low: 1, high: 4 },
} satisfies Pricing;
