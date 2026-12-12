// Unit economics (D-04, D-16, D-31, D-37, D-39). Pure functions in USD; no I/O, no imports, so
// Node 22 can run this file directly (type stripping) and Vitest/tsc/esbuild can bundle it.
// The model never does money math: the crew's step 5 gives counts, tokens and minutes; this
// file turns them into ESTIMATES with assumptions. Owner: bls-data-engineer; math review:
// software-architect. Golden cases: tests/economics-golden.mjs (D-39).
//
// Rounding: each derived figure is computed in full precision and rounded once to cents, half away
// from zero. In an agent estimate each part (model, review, platform) is rounded, and the total is the
// sum of the rounded parts, so the parts shown always add up to the total shown.

export const HOURS_PER_MONTH = 173.33; // 2,080 / 12; every figure built on it is labeled "derived" (D-04)
export const HOURS_PER_YEAR = 2080;

export interface Triple { low: number; expected: number; high: number }
/** longContext: a higher per-task price when one task's input exceeds the threshold (Haiku 5.5, 100,000 tokens). */
export interface LongContextPrice { thresholdInputTokens: number; inPerM: number; outPerM: number }
export interface ModelPrice { inPerM: number; outPerM: number; longContext?: LongContextPrice }
export type PricingModels = Record<string, ModelPrice>;
export type FallbackLevel = 'metro' | 'florida-statewide' | 'national' | 'none';
export type WageStatus = 'published' | 'pending' | 'suppressed';

/** Provenance-carrying wage, as returned by wages.ts. Derived figures are labeled derived (D-04). */
export interface WageResult {
  soc: string;
  requestedAreaCode: string;
  areaCode: string | null;          // area actually used (null when nothing is available)
  areaName: string | null;
  fallbackLevel: FallbackLevel;     // metro -> florida-statewide -> national; 'none' when no value
  status: WageStatus;
  hourlyMedian: number | null;      // BLS median hourly, or annual / 2,080 when annual-only (D-37)
  monthlyDerived: number | null;    // hourly x 173.33
  annualDerived: number | null;     // hourly x 2,080
  derived: true;
  hourlyDerivedFromAnnual: boolean; // true for annual-only cells (D-37)
  seriesId: string | null;
  dataYear: string | null;
  period: string | null;            // e.g. "May 2025"
  source: string | null;            // bls-api-v1 | oews-xlsx | paycrunch-state
  lowerFidelity: boolean;           // true for third-party fallback copies
  topCoded: boolean;
  note: string | null;              // plain-words fallback / pending reason for the UI
}

export function round2(x: number): number {
  if (!Number.isFinite(x)) throw new TypeError(`not a finite number: ${x}`);
  const s = Math.sign(x);
  return (s * Math.round((Math.abs(x) + Number.EPSILON) * 100)) / 100 || 0;
}

function nonNegative(x: number, name: string): number {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < 0) throw new RangeError(`${name} must be a finite number >= 0`);
  return x;
}

// ---- wage derivations (D-04, D-37) ----
export const monthlyFromHourly = (h: number): number => round2(nonNegative(h, 'hourly') * HOURS_PER_MONTH);
export const annualFromHourly = (h: number): number => round2(nonNegative(h, 'hourly') * HOURS_PER_YEAR);
/** D-37: an occupation published only as an annual median gets hourly = annual / 2,080, labeled derived. */
export const hourlyFromAnnual = (a: number): number => round2(nonNegative(a, 'annual') / HOURS_PER_YEAR);

// ---- cost building blocks ----
export function modelCostUsd(w: { tasks: number; inTok: number; outTok: number }, price: ModelPrice): number {
  nonNegative(w.tasks, 'tasks'); nonNegative(w.inTok, 'inTok'); nonNegative(w.outTok, 'outTok');
  const lc = price.longContext;
  const p = lc && w.inTok > lc.thresholdInputTokens ? lc : price;   // priced per task (each request is priced on its own)
  return round2((w.tasks * (w.inTok * p.inPerM + w.outTok * p.outPerM)) / 1e6);
}

export const reviewCostUsd = (minutes: number, approverHourly: number): number =>
  round2((nonNegative(minutes, 'minutes') / 60) * nonNegative(approverHourly, 'approverHourly'));

export function humanTaskHours(tasks: { occurrencesPerMonth: number; minutesPerOccurrence: number }[]): number {
  const minutes = tasks.reduce((sum, t) =>
    sum + nonNegative(t.occurrencesPerMonth, 'occurrencesPerMonth') * nonNegative(t.minutesPerOccurrence, 'minutesPerOccurrence'), 0);
  return minutes / 60;
}

export function humanTaskMonthlyUsd(tasks: { occurrencesPerMonth: number; minutesPerOccurrence: number }[], hourly: number): number {
  return round2(humanTaskHours(tasks) * nonNegative(hourly, 'hourly'));
}

// ---- agent monthly cost estimate (step-5 workload x pricing x wages) ----
/** Step-5 output for one role (crew/05-unit-economist.md); the crew gives counts, never money. */
export interface RoleWorkload {
  roleId: string;
  runtimeModel: string;                 // key of data/pricing.json models
  agentTasksPerMonth: Triple;
  inputTokensPerTask: Triple;
  outputTokensPerTask: Triple;          // includes thinking tokens
  humanReviewMinutesPerMonth: Triple;
  oversightHoursPerMonth: Triple;
  assumptions: string[];
}

export interface AgentCostEstimate {
  label: 'Estimate';
  low: number;
  expected: number;
  high: number;
  breakdown: { model: Triple; review: Triple | null; platform: Triple | null };
  reviewPriced: boolean;
  platformIncluded: boolean;
  assumptions: string[];
  pricingVersion: string;
  wageSource: { seriesId: string | null; dataYear: string | null; areaName: string | null; fallbackLevel: FallbackLevel; status: WageStatus; derived: true } | null;
}

const SCEN = ['low', 'expected', 'high'] as const;
const money = (n: number): string => `$${n.toFixed(2)}`;

/**
 * Estimated monthly agent cost as low / expected / high. Each scenario uses that scenario's
 * values for every input. Review and oversight time is priced at the approver's median hourly
 * wage when available; otherwise it is left out and the assumptions say so. Platform
 * (connector subscription) cost is included only when the caller has a sourced range.
 * `expected` for platform is the midpoint of its range.
 */
export function estimateAgentMonthly(args: {
  workload: RoleWorkload;
  models: PricingModels;
  pricingVersion: string;
  approverWage: WageResult | null;
  platformMonthly?: { low: number; high: number } | null;
}): AgentCostEstimate {
  const { workload: w, models, pricingVersion, approverWage } = args;
  const price = models[w.runtimeModel];
  if (!price) throw new RangeError(`model not in pricing.json: ${w.runtimeModel}`);

  const model = {} as Triple;
  for (const k of SCEN) {
    model[k] = modelCostUsd({ tasks: w.agentTasksPerMonth[k], inTok: w.inputTokensPerTask[k], outTok: w.outputTokensPerTask[k] }, price);
  }

  const hourly = approverWage?.hourlyMedian ?? null;
  const reviewPriced = hourly !== null;
  let review: Triple | null = null;
  if (hourly !== null) {
    review = {} as Triple;
    for (const k of SCEN) {
      review[k] = round2((nonNegative(w.humanReviewMinutesPerMonth[k], 'reviewMinutes') / 60 + nonNegative(w.oversightHoursPerMonth[k], 'oversightHours')) * hourly);
    }
  }

  const plat = args.platformMonthly ?? null;
  const platform: Triple | null = plat
    ? { low: round2(nonNegative(plat.low, 'platform.low')), expected: round2((plat.low + plat.high) / 2), high: round2(nonNegative(plat.high, 'platform.high')) }
    : null;

  const total = {} as Triple;
  for (const k of SCEN) total[k] = round2(model[k] + (review?.[k] ?? 0) + (platform?.[k] ?? 0));

  const n = (x: number): string => String(Math.round(x * 100) / 100);
  const tasks = w.agentTasksPerMonth.expected;
  const longCtx = price.longContext && w.inputTokensPerTask.high > price.longContext.thresholdInputTokens;
  const assumptions: string[] = [
    `Model usage: ${n(tasks)} ${tasks === 1 ? 'task' : 'tasks'} a month, about ${n(w.inputTokensPerTask.expected)} input and ${n(w.outputTokensPerTask.expected)} output tokens per task (output includes thinking), on ${w.runtimeModel} at ${money(price.inPerM)} in / ${money(price.outPerM)} out per million tokens (pricing version ${pricingVersion}, standard rates, no caching or batch discount).`,
    ...(longCtx && price.longContext ? [`In the high case a task's input is over ${price.longContext.thresholdInputTokens.toLocaleString('en-US')} tokens, so that case is priced at the long-context rate of ${money(price.longContext.inPerM)} in / ${money(price.longContext.outPerM)} out per million tokens.`] : []),
    `Human time: about ${n(w.humanReviewMinutesPerMonth.expected)} review ${w.humanReviewMinutesPerMonth.expected === 1 ? 'minute' : 'minutes'} and ${n(w.oversightHoursPerMonth.expected)} oversight ${w.oversightHoursPerMonth.expected === 1 ? 'hour' : 'hours'} a month (expected; low ${n(w.humanReviewMinutesPerMonth.low)} min and ${n(w.oversightHoursPerMonth.low)} h, high ${n(w.humanReviewMinutesPerMonth.high)} min and ${n(w.oversightHoursPerMonth.high)} h).`,
    ...w.assumptions,
  ];
  if (reviewPriced && approverWage) {
    assumptions.push(`Human review and oversight time is priced at the BLS median hourly wage of ${money(hourly as number)} for ${approverWage.soc} in ${approverWage.areaName ?? 'the selected area'} (${approverWage.fallbackLevel}, ${approverWage.dataYear ?? 'data year not available'}).`);
  } else {
    assumptions.push('Human review and oversight time is not priced: no BLS median wage is available for the approver yet, so the range above covers model usage only.');
  }
  assumptions.push(platform
    ? 'Connector subscriptions are included from their sourced price ranges; the expected figure is the midpoint.'
    : 'Connector subscription prices are not included.');
  assumptions.push('This is an estimate under these assumptions, not a quote.');

  return {
    label: 'Estimate',
    low: total.low, expected: total.expected, high: total.high,
    breakdown: { model, review, platform },
    reviewPriced, platformIncluded: platform !== null,
    assumptions, pricingVersion,
    wageSource: approverWage
      ? { seriesId: approverWage.seriesId, dataYear: approverWage.dataYear, areaName: approverWage.areaName, fallbackLevel: approverWage.fallbackLevel, status: approverWage.status, derived: true }
      : null,
  };
}

/** Median wage of the role's own SOC for the task hours the agent would take over: shown beside the agent estimate. */
export interface HumanTaskComparison {
  hoursPerMonth: number;
  hourlyMedian: number | null;
  monthly: number | null;           // hours x median hourly; null when the wage is pending
  fullTimeMonthlyDerived: number | null;
  annualDerived: number | null;
  derived: true;
  basis: string;
}

export function humanTaskComparison(tasks: { occurrencesPerMonth: number; minutesPerOccurrence: number }[], wage: WageResult): HumanTaskComparison {
  const hours = humanTaskHours(tasks);
  const h = wage.hourlyMedian;
  return {
    hoursPerMonth: Math.round(hours * 100) / 100,
    hourlyMedian: h,
    monthly: h === null ? null : humanTaskMonthlyUsd(tasks, h),
    fullTimeMonthlyDerived: h === null ? null : monthlyFromHourly(h),
    annualDerived: h === null ? null : annualFromHourly(h),
    derived: true,
    basis: h === null
      ? 'BLS median wage not available yet for this occupation and area.'
      : `Median wage for these task hours: ${hours.toFixed(1)} hours a month x BLS median hourly wage (derived).`,
  };
}

// ---- per-role economics for the report (D-16, D-31) ----
export interface RoleEconomicsInput {
  roleId: string;
  soc: string;                          // the role's own SOC (step 2)
  approverSoc?: string;                 // SOC of the person who reviews; defaults to the role's SOC
  tasks: { occurrencesPerMonth: number; minutesPerOccurrence: number }[];   // step 1 task volumes
  platformMonthly?: { low: number; high: number } | null;                   // sourced connector range, or null
}

export interface RoleEconomics {
  roleId: string;
  soc: string;
  agentMonthlyEstimate: AgentCostEstimate;
  wage: WageResult;                     // median wage for the role's SOC in the area, with provenance
  approverWage: WageResult;
  humanTaskComparison: HumanTaskComparison;
}

/** wageFor is wages.ts `wage` (injected so this file stays import-free). */
export function buildRoleEconomics(args: {
  role: RoleEconomicsInput;
  workload: RoleWorkload;
  areaCode: string;
  wageFor: (soc: string, areaCode: string) => WageResult;
  models: PricingModels;
  pricingVersion: string;
}): RoleEconomics {
  const { role, workload, areaCode, wageFor } = args;
  if (workload.roleId !== role.roleId) throw new RangeError(`workload ${workload.roleId} does not match role ${role.roleId}`);
  const wage = wageFor(role.soc, areaCode);
  const approverWage = role.approverSoc && role.approverSoc !== role.soc ? wageFor(role.approverSoc, areaCode) : wage;
  return {
    roleId: role.roleId,
    soc: role.soc,
    agentMonthlyEstimate: estimateAgentMonthly({ workload, models: args.models, pricingVersion: args.pricingVersion, approverWage, platformMonthly: role.platformMonthly ?? null }),
    wage,
    approverWage,
    humanTaskComparison: humanTaskComparison(role.tasks, wage),
  };
}
