// Contract tests (owner: software-architect): the Report, run and API schemas in netlify/functions/_lib/schemas/.
import { describe, expect, it } from 'vitest';
import * as econ from '../../netlify/functions/_lib/economics.ts';
import {
  DiagnosticStartRequest, DiagnosticStepRequest, Report, RoleEconomics, RunId, RunMeta, WageFigure,
  initialProgress, runKeys, type Report as ReportT,
} from '../../netlify/functions/_lib/contracts.ts';

// Compile-time: the zod RoleEconomics must stay assignable to economics.ts's RoleEconomics (no drift).
type Assignable<A, B> = A extends B ? true : false;
const _econCompat: Assignable<RoleEconomics, econ.RoleEconomics> = true;
void _econCompat;

const wageFor = (soc: string, area: string): econ.WageResult => ({
  soc, requestedAreaCode: area, areaCode: area, areaName: 'Tampa-St. Petersburg-Clearwater, FL', fallbackLevel: 'metro',
  status: 'published', hourlyMedian: 24.18, monthlyDerived: 4191.12, annualDerived: 50294.4, derived: true,
  hourlyDerivedFromAnnual: false, seriesId: 'OEUM004530000000043303108', dataYear: '2025', period: 'May 2025',
  source: 'bls-api-v1', lowerFidelity: false, topCoded: false, note: null,
});
const triple = (low: number, expected: number, high: number) => ({ low, expected, high });

/** economics.ts output, typed as the (narrower) contract type; the Report parse below checks it at runtime. */
function roleEconomics(roleId: string): RoleEconomics {
  return econ.buildRoleEconomics({
    role: { roleId, soc: '43-3031', tasks: [{ occurrencesPerMonth: 120, minutesPerOccurrence: 6 }] },
    workload: { roleId, runtimeModel: 'claude-haiku-5-5', agentTasksPerMonth: triple(100, 120, 150),
      inputTokensPerTask: triple(2000, 3000, 4000), outputTokensPerTask: triple(500, 800, 1200),
      humanReviewMinutesPerMonth: triple(60, 90, 120), oversightHoursPerMonth: triple(1, 2, 3), assumptions: ['Rent reminders only.'] },
    areaCode: '0045300', wageFor, models: { 'claude-haiku-5-5': { inPerM: 0.1, outPerM: 0.5 } }, pricingVersion: 'test-1',
  }) as unknown as RoleEconomics;
}

/** The scope-summary headline: model usage + platform only, summed over roles (basis 'model_usage'). */
function modelUsageTotal(roles: RoleEconomics[]) {
  const sum = (k: 'low' | 'expected' | 'high') => econ.round2(roles.reduce((s, e) =>
    s + e.agentMonthlyEstimate.breakdown.model[k] + (e.agentMonthlyEstimate.breakdown.platform?.[k] ?? 0), 0));
  return { label: 'Estimate' as const, basis: 'model_usage' as const, low: sum('low'), expected: sum('expected'), high: sum('high') };
}

function sampleReport(): ReportT {
  const r1 = roleEconomics('R1');
  return {
    schemaVersion: 'report/1', kind: 'sample', runId: null, generatedAt: '2026-12-12T12:00:00Z', hypothetical: true,
    business: { name: 'Bayside Keys Property Management', industry: 'Property management', headcount: 14, metroAreaCode: '0045300',
      areaName: 'Tampa-St. Petersburg-Clearwater, FL', summary: 'A hypothetical 14-person residential property manager.' },
    ownerTitle: 'Owner / Broker',
    roles: [
      { id: 'R1', title: 'Rent & Bookkeeping Agent', staffing: 'hybrid', verdictReason: 'Rules-based work; a bookkeeper approves postings.',
        socCode: '43-3031', occupationTitle: 'Bookkeeping, Accounting, and Auditing Clerks', reportsTo: 'R2', doneTodayBy: 'Bookkeeper',
        tasks: [{ id: 'T1', name: 'Post rent receipts', occurrencesPerMonth: 120, minutesPerOccurrence: 6 }], adjustmentNote: null },
      { id: 'R2', title: 'Bookkeeper', staffing: 'human', verdictReason: 'Owns the ledger.', socCode: '43-3031',
        occupationTitle: 'Bookkeeping, Accounting, and Auditing Clerks', reportsTo: 'owner', doneTodayBy: 'Bookkeeper', tasks: [], adjustmentNote: null },
    ],
    orgChart: {
      nodes: [{ id: 'owner', label: 'Owner / Broker', kind: 'owner' }, { id: 'R2', label: 'Bookkeeper', kind: 'human' }, { id: 'R1', label: 'Rent & Bookkeeping Agent', kind: 'hybrid' }],
      edges: [{ from: 'owner', to: 'R2' }, { from: 'R2', to: 'R1' }],
    },
    connectors: [{ roleId: 'R1', dataTouched: ['Rent ledger'], connectors: [{ catalogId: null, name: 'Property management system', purpose: 'Read rent receipts.',
      access: 'read', scopes: ['payments:read'], required: true, mcpStatus: 'unknown', mcpSource: null, monthlyCostRange: null, highRisk: false }] }],
    unmatchedSystems: [{ name: 'Property management system', note: 'Not in the catalog yet.' }],
    gates: [{ id: 'G1', roleId: 'R1', taskIds: ['T1'], trigger: 'Before any posting above the owner-set limit', gateType: 'pre_commit_review',
      hardGate: 'money_movement', approverRoleId: 'R2', whatApproverSees: 'The draft posting and the receipt.', reversibility: 'reversible',
      batchable: true, reviewMinutesPerOccurrence: 2, addedByCode: false }],
    roleRisks: [{ roleId: 'R1', risk: 'Mis-posted receipt.', mitigation: 'Daily review by the bookkeeper.', severity: 'medium' }],
    economics: { schemaVersion: 1, pricingVersion: 'test-1', areaCode: '0045300',
      wageSnapshot: { source: 'BLS OEWS', period: 'May 2025', dataYear: '2025', seed: false, generatedAt: '2026-12-12T00:00:00Z', pendingBanner: null,
        derivedNote: 'Monthly = hourly median x 173.33 and annual = hourly median x 2,080, both derived.' },
      roles: [r1], disclaimers: ['Agent costs are estimates under the assumptions shown beside them.'] },
    ninetyDayPlan: [
      { phase: 'days-1-14', title: 'Get ready', roleIds: [], gateIds: [], steps: ['Name the approver and set the owner-set limit.'] },
      { phase: 'days-15-42', title: 'First pilot', roleIds: ['R1'], gateIds: ['G1'], steps: ['Run the agent on read-only data.'] },
      { phase: 'days-43-70', title: 'Add the next roles', roleIds: ['R1'], gateIds: ['G1'], steps: ['Draft postings for review.'] },
      { phase: 'days-71-90', title: 'Review and decide', roleIds: ['R1'], gateIds: [], steps: ['Review weekly.'] },
    ],
    scopeSummary: { headline: 'One hybrid agent role with one approval gate.', counts: { agentRoles: 0, hybridRoles: 1, humanRoles: 1, gates: 1, connectors: 1 },
      agentMonthlyEstimateTotal: modelUsageTotal([r1]), reviewHoursPerMonth: { low: 2, expected: 4, high: 8 }, keyPoints: [], disclaimers: ['Sample report for a hypothetical company.'] },
    assumptions: [{ id: 'A1', text: 'About 420 units.' }], gaps: [], notes: [], inputFlags: [],
    sources: { wages: { publisher: 'U.S. Bureau of Labor Statistics', program: 'Occupational Employment and Wage Statistics (OEWS)', dataYear: '2025',
      period: 'May 2025', citation: 'BLS OEWS, May 2025', url: 'https://www.bls.gov/oes/' }, pricingVersion: 'test-1', connectorsVersion: null },
  };
}

describe('Report', () => {
  it('accepts a well-formed sample built with the real economics.ts', () => {
    const r = Report.safeParse(sampleReport());
    expect(r.success, r.success ? '' : JSON.stringify(r.error.issues, null, 1)).toBe(true);
  });
  it('rejects a dangling reportsTo and a reporting cycle', () => {
    const a = sampleReport(); a.roles[0]!.reportsTo = 'R9';
    expect(Report.safeParse(a).success).toBe(false);
    const b = sampleReport(); b.roles[1]!.reportsTo = 'R1';
    expect(Report.safeParse(b).success).toBe(false);
  });
  it('requires economics for exactly the agent and hybrid roles', () => {
    const a = sampleReport(); a.economics.roles = [];
    expect(Report.safeParse(a).success).toBe(false);
    const b = sampleReport(); b.economics.roles.push({ ...roleEconomics('R2') });
    expect(Report.safeParse(b).success).toBe(false);
  });
  it('never lets an agent role approve, and keeps the sample hypothetical with no runId', () => {
    const a = sampleReport(); a.roles.push({ ...a.roles[0]!, id: 'R3', staffing: 'agent' }); a.gates[0]!.approverRoleId = 'R3';
    a.economics.roles.push(roleEconomics('R3')); a.connectors.push({ ...a.connectors[0]!, roleId: 'R3' });
    expect(Report.safeParse(a).success).toBe(false);
    const b = sampleReport(); b.runId = '2026-12-12_01J0000000000000000000000A';
    expect(Report.safeParse(b).success).toBe(false);
  });
  it('90-day plan: Wren\'s four windows plus optional after-day-90; the old 30-day keys are gone', () => {
    const a = sampleReport();
    a.ninetyDayPlan.push({ phase: 'after-day-90', title: 'After day 90', roleIds: [], gateIds: [], steps: ['Revisit the roles left for later.'] });
    expect(Report.safeParse(a).success).toBe(true);
    const b = sampleReport(); b.ninetyDayPlan.reverse();
    expect(Report.safeParse(b).success).toBe(false);
    const c = sampleReport() as unknown as { ninetyDayPlan: { phase: string }[] };
    c.ninetyDayPlan[0]!.phase = 'days-1-30';
    expect(Report.safeParse(c).success).toBe(false);
  });
  it('scope total is model usage + platform only, never review time (basis model_usage)', () => {
    const r1 = roleEconomics('R1');
    expect(r1.agentMonthlyEstimate.breakdown.review).not.toBeNull(); // the role's review IS priced...
    const a = sampleReport(); // ...but the headline leaves it out
    expect(a.scopeSummary.agentMonthlyEstimateTotal!.expected).toBeLessThan(r1.agentMonthlyEstimate.expected);
    expect(Report.safeParse(a).success).toBe(true);
    const b = sampleReport(); // a headline that includes review time is rejected
    b.scopeSummary.agentMonthlyEstimateTotal = { label: 'Estimate', basis: 'model_usage', low: r1.agentMonthlyEstimate.low, expected: r1.agentMonthlyEstimate.expected, high: r1.agentMonthlyEstimate.high };
    expect(Report.safeParse(b).success).toBe(false);
  });
  it('scope total and review hours are null exactly when there are no agent/hybrid roles; hours are ordered and >= 0', () => {
    const a = sampleReport(); a.scopeSummary.agentMonthlyEstimateTotal = null;
    expect(Report.safeParse(a).success).toBe(false);
    const b = sampleReport(); b.scopeSummary.reviewHoursPerMonth = null;
    expect(Report.safeParse(b).success).toBe(false);
    const c = sampleReport(); c.scopeSummary.reviewHoursPerMonth = { low: 5, expected: 4, high: 8 };
    expect(Report.safeParse(c).success).toBe(false);
    const d = sampleReport(); d.scopeSummary.reviewHoursPerMonth = { low: -1, expected: 4, high: 8 };
    expect(Report.safeParse(d).success).toBe(false);
  });
  it('rejects unknown keys (no model-supplied money fields can ride along)', () => {
    const a = sampleReport() as unknown as Record<string, unknown>;
    a.savingsUsd = 1000;
    expect(Report.safeParse(a).success).toBe(false);
  });
});

describe('WageFigure', () => {
  const base = () => wageFor('43-3031', '0045300');
  it('accepts a published wage with series ID, data year and derived figures', () => {
    expect(WageFigure.safeParse(base()).success).toBe(true);
  });
  it('a pending wage carries no figures ("wage pending", never invented)', () => {
    const pending = { ...base(), status: 'pending', hourlyMedian: null, monthlyDerived: null, annualDerived: null, seriesId: null, dataYear: null, source: null, fallbackLevel: 'none' };
    expect(WageFigure.safeParse(pending).success).toBe(true);
    expect(WageFigure.safeParse({ ...pending, monthlyDerived: 4191.12 }).success).toBe(false);
  });
  it('rejects a malformed series ID', () => {
    expect(WageFigure.safeParse({ ...base(), seriesId: 'OEUM0033' }).success).toBe(false);
  });
});

describe('API requests', () => {
  const ok = { industry: 'Property management', headcount: 14, metroAreaCode: '0033100', consent: true,
    description: 'We manage about 600 rental units in Delray Beach. Repairs over $500 need my approval. Our bookkeeper posts rent every day.' };
  it('start: owner-written dollar amounts are valid input (D-45)', () => {
    expect(DiagnosticStartRequest.safeParse(ok).success).toBe(true);
  });
  it('start: description must be 80-6,000 characters after stripping control characters (D-48)', () => {
    expect(DiagnosticStartRequest.safeParse({ ...ok, description: 'too short' }).success).toBe(false);
    expect(DiagnosticStartRequest.safeParse({ ...ok, description: 'x'.repeat(6001) }).success).toBe(false);
    const r = DiagnosticStartRequest.parse({ ...ok, description: `${ok.description}\u0000\u0007` });
    expect(r.description).toBe(ok.description);
  });
  it('start: unknown keys, a missing consent and an unlisted area are rejected', () => {
    expect(DiagnosticStartRequest.safeParse({ ...ok, userId: 'x' }).success).toBe(false);
    expect(DiagnosticStartRequest.safeParse({ ...ok, consent: false }).success).toBe(false);
    expect(DiagnosticStartRequest.safeParse({ ...ok, metroAreaCode: '0000000' }).success).toBe(false);
  });
  it('step: runId format and step 1..5', () => {
    expect(DiagnosticStepRequest.safeParse({ runId: '2026-12-12_01J0000000000000000000000A', step: 3 }).success).toBe(true);
    expect(DiagnosticStepRequest.safeParse({ runId: '2026-12-12_01J0000000000000000000000A', step: 6 }).success).toBe(false);
    expect(RunId.safeParse('../../etc/passwd').success).toBe(false);
  });
});

describe('Run state', () => {
  it('initialProgress fits RunMeta; keys carry the run date', () => {
    const runId = '2026-12-12_01J0000000000000000000000A';
    const meta = { schemaVersion: 'run-meta/1', runId, ownerId: '0b6f7c1e-1111-4222-8333-444455556666', createdAt: '2026-12-12T12:00:00Z',
      updatedAt: '2026-12-12T12:00:00Z', status: 'running', metroAreaCode: '0045300', steps: initialProgress(), models: [], refunded: false };
    expect(RunMeta.safeParse(meta).success).toBe(true);
    expect(initialProgress().map((s) => s.displayName)).toEqual(['Margo', 'Felix', 'Bridget', 'Grace', 'Penny']);
    expect(runKeys(runId).meta).toBe(`2026-12-12/${runId}/meta`);
  });
});
