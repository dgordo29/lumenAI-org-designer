// The Report contract (owner: software-architect). One shape for live runs (GET /api/diagnostic/report)
// and the public sample (site/sample/report.json, D-15). Assembled by code from the five crew outputs;
// every dollar figure comes from economics.ts (D-31, D-39), never from a model.
// Rules a renderer can rely on (enforced by the superRefine below):
//   - every reportsTo / approverRoleId / roleId reference resolves; the org chart has one root ("owner");
//   - economics entries exist exactly for agent and hybrid roles; human roles have none;
//   - agent costs carry label "Estimate" plus assumptions (D-16); wage figures carry derived: true (D-04);
//   - a wage with status "pending"/"suppressed" has hourlyMedian null and no monthly/annual figure
//     ("wage pending": never invent a value).
import * as z from 'zod';
import {
  AssumptionId, BlsSeriesId, GateId, IsoDateTime, MetroAreaCode, OwnerOrRoleId, RoleId, RunId, Soc,
  SourcedUsdRange, StaffingVerdict, TaskId, WageAreaCode,
} from './common.ts';

export const REPORT_SCHEMA_VERSION = 'report/1' as const;

const Text = (max: number) => z.string().min(1).max(max);
const Money = z.number().finite().min(0); // USD with cents; formatting happens in the UI

// ---------- business ----------
export const ReportBusiness = z.strictObject({
  name: z.string().max(120).nullable(),
  industry: Text(80),
  headcount: z.number().int().min(1).max(500).nullable(),
  metroAreaCode: MetroAreaCode,
  areaName: Text(80),
  summary: Text(600),
});

// ---------- roles and org chart ----------
export const ReportTask = z.strictObject({
  id: TaskId,
  name: Text(120),
  occurrencesPerMonth: z.number().finite().min(0).max(20_000),
  minutesPerOccurrence: z.number().finite().gt(0).max(480),
});

export const ReportRole = z.strictObject({
  id: RoleId,
  title: Text(80),
  staffing: StaffingVerdict,
  verdictReason: Text(600),
  socCode: Soc.nullable(),
  occupationTitle: z.string().max(120).nullable(), // OEWS title for socCode
  reportsTo: OwnerOrRoleId,
  doneTodayBy: z.string().max(120).nullable(),
  tasks: z.array(ReportTask).max(40),
  /** Set when code changed the model's verdict (e.g. agent -> hybrid for a money-moving task, crew/02). */
  adjustmentNote: z.string().max(300).nullable(),
});

export const OrgChartNode = z.strictObject({
  id: OwnerOrRoleId,
  label: Text(80),
  kind: z.enum(['owner', 'agent', 'hybrid', 'human']),
});
export const OrgChart = z.strictObject({
  nodes: z.array(OrgChartNode).min(1).max(17),
  edges: z.array(z.strictObject({ from: OwnerOrRoleId, to: RoleId })).max(16), // from = manager, to = report
});

// ---------- connectors (step 3 + data/connectors.json; recommendations only, D-02) ----------
export const ReportConnector = z.strictObject({
  catalogId: z.string().max(60).nullable(),
  name: Text(80),
  purpose: Text(300),
  access: z.enum(['read', 'write', 'read_write']),
  scopes: z.array(Text(120)).max(12),
  required: z.boolean(),
  /** From the catalog only; "unknown" when not in the catalog or unverified (crew/03). */
  mcpStatus: z.enum(['official', 'preview', 'community', 'none', 'unknown']), // crew/catalog.ts McpStatus
  mcpSource: z.url().nullable(),
  monthlyCostRange: SourcedUsdRange.nullable(), // null = not included in the estimate
  highRisk: z.boolean(), // write access to payments, payroll, bank data or tenant charges
});
export const RoleConnectors = z.strictObject({
  roleId: RoleId,
  connectors: z.array(ReportConnector).max(6),
  dataTouched: z.array(Text(120)).max(12),
});

// ---------- approval gates (step 4) ----------
export const HardGate = z.enum(['money_movement', 'external_message', 'legal_tax', 'hiring', 'contract_pricing',
  'personal_data', 'record_deletion', 'public_content']);
export const ReportGate = z.strictObject({
  id: GateId,
  roleId: RoleId,
  taskIds: z.array(TaskId).max(40),
  trigger: Text(300),
  gateType: z.enum(['pre_send_review', 'pre_payment_approval', 'pre_filing_review', 'pre_commit_review',
    'exception_escalation', 'periodic_audit']),
  hardGate: HardGate.nullable(),
  approverRoleId: OwnerOrRoleId,
  whatApproverSees: Text(400),
  reversibility: z.enum(['reversible', 'hard_to_reverse', 'irreversible']),
  batchable: z.boolean(),
  reviewMinutesPerOccurrence: z.number().finite().gt(0).max(120),
  addedByCode: z.boolean(), // true when the coverage check added it (crew/04)
});
export const RoleRisk = z.strictObject({
  roleId: RoleId,
  risk: Text(300),
  mitigation: Text(300),
  severity: z.enum(['low', 'medium', 'high']),
});

// ---------- economics (computed by economics.ts; mirrors its RoleEconomics type) ----------
export const FallbackLevel = z.enum(['metro', 'florida-statewide', 'national', 'none']);
export const WageStatus = z.enum(['published', 'pending', 'suppressed']);

/** BLS median wage for one SOC x area, with provenance. Monthly/annual are derived (D-04). */
export const WageFigure = z.strictObject({
  soc: Soc,
  requestedAreaCode: WageAreaCode,
  areaCode: WageAreaCode.nullable(),
  areaName: z.string().max(80).nullable(),
  fallbackLevel: FallbackLevel,
  status: WageStatus,
  hourlyMedian: Money.nullable(),
  monthlyDerived: Money.nullable(),
  annualDerived: Money.nullable(),
  derived: z.literal(true),
  hourlyDerivedFromAnnual: z.boolean(),
  seriesId: BlsSeriesId.nullable(),
  dataYear: z.string().regex(/^\d{4}$/).nullable(),
  period: z.string().max(40).nullable(),
  source: z.enum(['bls-api-v1', 'oews-xlsx', 'paycrunch-state']).nullable(),
  lowerFidelity: z.boolean(),
  topCoded: z.boolean(),
  note: z.string().max(300).nullable(),
}).superRefine((w, ctx) => {
  const hasValue = w.hourlyMedian !== null;
  if (w.status === 'published' && !hasValue) ctx.addIssue({ code: 'custom', message: 'published wage needs hourlyMedian' });
  if (w.status !== 'published' && (hasValue || w.monthlyDerived !== null || w.annualDerived !== null))
    ctx.addIssue({ code: 'custom', message: 'pending/suppressed wage must carry no figures (wage pending)' });
  if (hasValue && (w.monthlyDerived === null || w.annualDerived === null || w.seriesId === null || w.dataYear === null || w.source === null))
    ctx.addIssue({ code: 'custom', message: 'a wage figure needs monthly/annual derived values, series ID, data year and source' });
});
export type WageFigure = z.infer<typeof WageFigure>;

const MoneyTriple = z.strictObject({ low: Money, expected: Money, high: Money })
  .refine((r) => r.low <= r.expected && r.expected <= r.high, { message: 'expected low <= expected <= high' });

export const AgentMonthlyEstimate = z.strictObject({
  label: z.literal('Estimate'), // D-16
  low: Money,
  expected: Money,
  high: Money,
  breakdown: z.strictObject({ model: MoneyTriple, review: MoneyTriple.nullable(), platform: MoneyTriple.nullable() }),
  reviewPriced: z.boolean(),
  platformIncluded: z.boolean(),
  assumptions: z.array(Text(600)).min(1).max(20),
  pricingVersion: Text(40),
  wageSource: z.strictObject({
    seriesId: BlsSeriesId.nullable(),
    dataYear: z.string().regex(/^\d{4}$/).nullable(),
    areaName: z.string().max(80).nullable(),
    fallbackLevel: FallbackLevel,
    status: WageStatus,
    derived: z.literal(true),
  }).nullable(),
}).refine((e) => e.low <= e.expected && e.expected <= e.high, { message: 'expected low <= expected <= high' });

export const HumanTaskComparison = z.strictObject({
  hoursPerMonth: z.number().finite().min(0),
  hourlyMedian: Money.nullable(),
  monthly: Money.nullable(),
  fullTimeMonthlyDerived: Money.nullable(),
  annualDerived: Money.nullable(),
  derived: z.literal(true),
  basis: Text(300),
});

export const RoleEconomics = z.strictObject({
  roleId: RoleId,
  soc: Soc,
  agentMonthlyEstimate: AgentMonthlyEstimate,
  wage: WageFigure,
  approverWage: WageFigure,
  humanTaskComparison: HumanTaskComparison,
});
export type RoleEconomics = z.infer<typeof RoleEconomics>;

/** report.economics, written by economics.ts via scripts/apply-economics-lib.mjs (bls-data-engineer). */
export const ReportEconomics = z.strictObject({
  schemaVersion: z.literal(1),
  pricingVersion: Text(40),
  areaCode: WageAreaCode,
  wageSnapshot: z.strictObject({
    source: z.literal('BLS OEWS'),
    period: z.string().max(40),          // e.g. "May 2025"
    dataYear: z.string().regex(/^\d{4}$/),
    seed: z.boolean(),                   // true while the snapshot is only a seed (wages pending)
    generatedAt: z.union([IsoDateTime, z.iso.date()]), // the snapshot records a plain date (YYYY-MM-DD)
    pendingBanner: z.string().max(400).nullable(),
    derivedNote: Text(300),
  }),
  roles: z.array(RoleEconomics).max(16),
  disclaimers: z.array(Text(400)).min(1).max(8),
});
export type ReportEconomics = z.infer<typeof ReportEconomics>;

// ---------- 90-day plan and scope summary (assembled by code from pilotSuggestions, gates and roles) ----------
/**
 * 90-day sequence windows (Wren, docs/design/flows-and-copy.md §9.3): get ready 1–14, first pilot 15–42,
 * add the next roles 43–70, review and decide 71–90, plus an optional "after day 90" holding phase.
 */
export const NINETY_DAY_PHASES = ['days-1-14', 'days-15-42', 'days-43-70', 'days-71-90', 'after-day-90'] as const;
export const NinetyDayPhase = z.strictObject({
  phase: z.enum(NINETY_DAY_PHASES),
  title: Text(80),
  roleIds: z.array(RoleId).max(12),
  gateIds: z.array(GateId).max(40),
  steps: z.array(Text(300)).min(1).max(8),
});
export const NinetyDayPlan = z.array(NinetyDayPhase).min(4).max(5).superRefine((plan, ctx) => {
  const keys = plan.map((p) => p.phase as string).join();
  if (keys !== NINETY_DAY_PHASES.slice(0, 4).join() && keys !== NINETY_DAY_PHASES.join())
    ctx.addIssue({ code: 'custom', message: `phases must be ${NINETY_DAY_PHASES.join(', ')} in order (the last is optional)` });
});

/** What the scope-summary total covers. Only 'model_usage' today: model usage plus connector subscriptions. */
export const ScopeTotalBasis = z.enum(['model_usage']);
const Hours = z.number().finite().min(0);
export const HoursTriple = z.strictObject({ low: Hours, expected: Hours, high: Hours })
  .refine((r) => r.low <= r.expected && r.expected <= r.high, { message: 'expected low <= expected <= high' });

export const ScopeSummary = z.strictObject({
  headline: Text(200),
  counts: z.strictObject({
    agentRoles: z.number().int().min(0),
    hybridRoles: z.number().int().min(0),
    humanRoles: z.number().int().min(0),
    gates: z.number().int().min(0),
    connectors: z.number().int().min(0),
  }),
  /**
   * Headline agent cost, label "Estimate" (D-16). basis 'model_usage': the sum over agent/hybrid roles of
   * breakdown.model + breakdown.platform ONLY, never review time, so every role counts the same way whether
   * or not its approver's wage is published (orchestrator decision 2026-12-12). Null if no agent/hybrid roles.
   */
  agentMonthlyEstimateTotal: z.strictObject({
    label: z.literal('Estimate'), basis: ScopeTotalBasis, low: Money, expected: Money, high: Money,
  }).refine((r) => r.low <= r.expected && r.expected <= r.high, { message: 'expected low <= expected <= high' }).nullable(),
  /**
   * Human review and oversight time across agent/hybrid roles, in hours a month (no wage needed):
   * Σ step-5 humanReviewMinutesPerMonth / 60 + oversightHoursPerMonth. Null exactly when the total is null.
   */
  reviewHoursPerMonth: HoursTriple.nullable(),
  keyPoints: z.array(Text(300)).max(8),
  disclaimers: z.array(Text(400)).min(1).max(8),
});

export const ReportSources = z.strictObject({
  wages: z.strictObject({
    publisher: z.literal('U.S. Bureau of Labor Statistics'),
    program: z.literal('Occupational Employment and Wage Statistics (OEWS)'),
    dataYear: z.string().regex(/^\d{4}$/).nullable(),
    period: z.string().max(40).nullable(), // e.g. "May 2025"
    citation: Text(400),
    url: z.url(),
  }),
  pricingVersion: Text(40),
  connectorsVersion: z.string().max(40).nullable(),
});

// ---------- the report ----------
export const Report = z.strictObject({
  schemaVersion: z.literal(REPORT_SCHEMA_VERSION),
  kind: z.enum(['live', 'sample']),
  /** Live: the run ID. Sample: null. */
  runId: RunId.nullable(),
  generatedAt: IsoDateTime,
  /** true for the Bayside Keys sample; the UI shows "Sample report for a hypothetical company." (D-15) */
  hypothetical: z.boolean(),
  business: ReportBusiness,
  ownerTitle: Text(80),
  roles: z.array(ReportRole).min(1).max(16),
  orgChart: OrgChart,
  connectors: z.array(RoleConnectors).max(16),
  unmatchedSystems: z.array(z.strictObject({ name: Text(80), note: Text(300) })).max(12),
  gates: z.array(ReportGate).max(40), // up to 20 model gates plus gates the coverage check adds (crew/04)
  roleRisks: z.array(RoleRisk).max(48),
  economics: ReportEconomics,
  /** Sample only: inputs scripts/apply-economics.mjs reads to regenerate `economics`. Renderers ignore it. */
  economicsInputs: z.unknown().optional(),
  ninetyDayPlan: NinetyDayPlan,
  scopeSummary: ScopeSummary,
  assumptions: z.array(z.strictObject({ id: AssumptionId, text: Text(400) })).max(20),
  gaps: z.array(z.strictObject({ question: Text(300), whyItMatters: Text(300) })).max(6),
  notes: z.array(Text(300)).max(8),
  inputFlags: z.array(z.enum(['contains_instructions', 'off_topic', 'too_vague', 'sensitive_personal_data', 'not_a_small_business'])).max(5),
  sources: ReportSources,
}).superRefine((r, ctx) => {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
  const roles = new Map(r.roles.map((x) => [x.id, x]));
  if (roles.size !== r.roles.length) issue(['roles'], 'duplicate role id');
  const isRef = (id: string) => id === 'owner' || roles.has(id as never);

  r.roles.forEach((role, i) => {
    if (!isRef(role.reportsTo)) issue(['roles', i, 'reportsTo'], `unknown role ${role.reportsTo}`);
    if (role.staffing !== 'human' && role.socCode === null) issue(['roles', i, 'socCode'], 'agent and hybrid roles need a SOC code');
  });
  // No reporting cycles: walking up from any role must reach "owner".
  for (const role of r.roles) {
    const seen = new Set<string>();
    let cur: string = role.id;
    while (cur !== 'owner' && roles.has(cur as never) && !seen.has(cur)) { seen.add(cur); cur = roles.get(cur as never)!.reportsTo; }
    if (cur !== 'owner') { issue(['roles'], `reporting cycle at ${role.id}`); break; }
  }
  r.orgChart.nodes.forEach((n, i) => { if (!isRef(n.id)) issue(['orgChart', 'nodes', i, 'id'], `unknown node ${n.id}`); });
  if (r.orgChart.nodes.filter((n) => n.kind === 'owner').length !== 1) issue(['orgChart', 'nodes'], 'exactly one owner node');
  r.orgChart.edges.forEach((e, i) => { if (!isRef(e.from) || !roles.has(e.to as never)) issue(['orgChart', 'edges', i], 'edge to unknown role'); });

  const agentish = new Set(r.roles.filter((x) => x.staffing !== 'human').map((x) => x.id as string));
  r.connectors.forEach((c, i) => { if (!agentish.has(c.roleId)) issue(['connectors', i, 'roleId'], 'connectors only for agent/hybrid roles'); });
  r.gates.forEach((g, i) => {
    if (!roles.has(g.roleId as never)) issue(['gates', i, 'roleId'], `unknown role ${g.roleId}`);
    if (agentish.has(g.approverRoleId) && roles.get(g.approverRoleId as never)?.staffing === 'agent')
      issue(['gates', i, 'approverRoleId'], 'an agent role can never approve');
    if (!isRef(g.approverRoleId)) issue(['gates', i, 'approverRoleId'], `unknown approver ${g.approverRoleId}`);
  });
  const econ = new Set(r.economics.roles.map((e) => e.roleId as string));
  if (econ.size !== r.economics.roles.length) issue(['economics'], 'duplicate economics role');
  for (const id of agentish) if (!econ.has(id)) issue(['economics'], `missing economics for ${id}`);
  for (const id of econ) if (!agentish.has(id)) issue(['economics'], `economics only for agent/hybrid roles, not ${id}`);
  const gateIds = new Set(r.gates.map((g) => g.id as string));
  r.ninetyDayPlan.forEach((p, i) => {
    p.roleIds.forEach((id) => { if (!roles.has(id as never)) issue(['ninetyDayPlan', i, 'roleIds'], `unknown role ${id}`); });
    p.gateIds.forEach((id) => { if (!gateIds.has(id)) issue(['ninetyDayPlan', i, 'gateIds'], `unknown gate ${id}`); });
  });
  // Scope-summary total: model usage + platform only (basis 'model_usage'), consistent across roles.
  const total = r.scopeSummary.agentMonthlyEstimateTotal;
  if ((total === null) !== (agentish.size === 0)) issue(['scopeSummary', 'agentMonthlyEstimateTotal'], 'total is null exactly when there are no agent/hybrid roles');
  if ((r.scopeSummary.reviewHoursPerMonth === null) !== (total === null))
    issue(['scopeSummary', 'reviewHoursPerMonth'], 'reviewHoursPerMonth is null exactly when the total is null');
  if (total?.basis === 'model_usage') {
    const tol = 0.01 * Math.max(1, r.economics.roles.length);
    for (const k of ['low', 'expected', 'high'] as const) {
      const sum = r.economics.roles.reduce((s, e) => s + e.agentMonthlyEstimate.breakdown.model[k] + (e.agentMonthlyEstimate.breakdown.platform?.[k] ?? 0), 0);
      if (Math.abs(sum - total[k]) > tol) issue(['scopeSummary', 'agentMonthlyEstimateTotal', k], `model_usage total ${k} must equal the sum of model + platform across roles (${sum.toFixed(2)})`);
    }
  }
  if (r.kind === 'sample' && (!r.hypothetical || r.runId !== null)) issue(['kind'], 'the sample is hypothetical and has no runId (D-15)');
  if (r.kind === 'live' && r.runId === null) issue(['runId'], 'a live report needs its runId');
});
export type Report = z.infer<typeof Report>;
