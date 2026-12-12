// Assemble the final Report (schemas/report.ts, owner: software-architect) from the five stored crew
// steps. Code builds the org chart, role cards, connectors (MCP status and prices from the catalog),
// gates, the 90-day plan and the scope summary. Every dollar figure comes from economics.ts via
// the `economics` argument (D-31, D-39): this file never prices anything; it only adds up the
// estimates economics.ts produced for the scope-summary total, with economics.ts round2.
//
// Two phases, because economics needs wages and pricing that live with the bls-data-engineer's code:
//   const inputs = buildEconomicsInputs(steps, areaCode);           // counts, minutes, SOCs only
//   const economics = <economics.ts / apply-economics-lib.mjs>(inputs);
//   const report = assembleReport({ ..., steps, economics });        // validated with Report.parse
import { round2 } from '../economics.ts';
import { METRO_AREAS, type MetroAreaCode } from '../schemas/common.ts';
import { Report, REPORT_SCHEMA_VERSION, type ReportEconomics } from '../schemas/report.ts';
import type { ConnectorCatalog } from './catalog.ts';
import { aiRoles, allTasks, enrichConnectors, readinessOf, type Occupation } from './rules.ts';
import type { StoredStepRecord } from './runner.ts';
import { STATEWIDE_CODE, VALID_AREA_CODES, type Gate, type RoleEstimate, type RunInput, type Step2Output, type Step4Output } from './schemas.ts';

export interface AssembledSteps {
  1: StoredStepRecord<1>;
  2: StoredStepRecord<2>;
  3: StoredStepRecord<3>;
  4: StoredStepRecord<4>;
  5: StoredStepRecord<5>;
}

/** Owner review time is priced at General and Operations Managers when the owner approves (assumption, shown in notes). */
export const OWNER_APPROVER_SOC = '11-1021';

const clip = (s: string, max: number): string => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
};
const nonEmpty = (s: string, max: number, fallback: string) => clip(s, max) || fallback;

// ---------------------------------------------------------------------------------------------
// Area
// ---------------------------------------------------------------------------------------------

/** The area the report and economics use: step 1's decision, else the form, else Florida statewide. */
export function reportAreaCode(steps: Pick<AssembledSteps, 1>, input: Pick<RunInput, 'metroAreaCode'>): MetroAreaCode {
  const c = steps[1].output.business.metroAreaCode ?? input.metroAreaCode ?? STATEWIDE_CODE;
  return (VALID_AREA_CODES.has(c) ? c : STATEWIDE_CODE) as MetroAreaCode;
}

// ---------------------------------------------------------------------------------------------
// Economics inputs (consumed by scripts/apply-economics-lib.mjs and economics.ts buildRoleEconomics)
// ---------------------------------------------------------------------------------------------

export interface EconomicsInputs {
  areaCode: string;
  step5: { roleEstimates: RoleEstimate[] };
  roles: Array<{
    roleId: string;
    soc: string;
    approverSoc?: string;
    tasks: Array<{ occurrencesPerMonth: number; minutesPerOccurrence: number }>;
    platformMonthly: { low: number; high: number } | null;
  }>;
}

/** Review minutes per month a gate implies: minutes per occurrence × the occurrences of its tasks. */
function gateMinutes(g: Gate, occ: Map<string, number>): number {
  const n = g.taskIds.reduce((s, t) => s + (occ.get(t) ?? 0), 0);
  return g.reviewMinutesPerOccurrence * (g.gateType === 'periodic_audit' ? 4 : Math.max(n, 1));
}

/** The approver whose review time dominates a role's gates; the owner maps to OWNER_APPROVER_SOC. */
export function approverSocFor(roleId: string, s2: Step2Output, s4: Step4Output, occ: Map<string, number>): string | undefined {
  const gates = s4.gates.filter((g) => g.roleId === roleId);
  if (!gates.length) return undefined;
  const byApprover = new Map<string, number>();
  for (const g of gates) byApprover.set(g.approverRoleId, (byApprover.get(g.approverRoleId) ?? 0) + gateMinutes(g, occ));
  const [top] = [...byApprover.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (!top) return undefined;
  if (top[0] === 'owner') return OWNER_APPROVER_SOC;
  return s2.roles.find((r) => r.id === top[0])?.socCode ?? undefined;
}

export function buildEconomicsInputs(steps: AssembledSteps, areaCode: string, catalog: ConnectorCatalog): EconomicsInputs {
  const s1 = steps[1].output; const s2 = steps[2].output; const s3 = steps[3].output; const s4 = steps[4].output;
  const tasks = new Map(allTasks(s1).map((t) => [t.id, t]));
  const occ = new Map(allTasks(s1).map((t) => [t.id, t.occurrencesPerMonth]));
  const enriched = new Map(enrichConnectors(s3, catalog).map((rc) => [rc.roleId, rc.connectors]));
  return {
    areaCode,
    step5: { roleEstimates: steps[5].output.roleEstimates },
    roles: aiRoles(s2).map((r) => {
      const priced = (enriched.get(r.id) ?? []).map((c) => c.monthlyCostRange).filter((p): p is NonNullable<typeof p> => p !== null);
      const approverSoc = approverSocFor(r.id, s2, s4, occ);
      return {
        roleId: r.id,
        soc: r.socCode as string, // processStep2 guarantees agent/hybrid roles have a listed SOC
        ...(approverSoc && approverSoc !== r.socCode ? { approverSoc } : {}),
        tasks: r.taskIds.map((id) => tasks.get(id)!).map((t) => ({ occurrencesPerMonth: t.occurrencesPerMonth, minutesPerOccurrence: t.minutesPerOccurrence })),
        platformMonthly: priced.length
          ? { low: priced.reduce((s, p) => s + p.low, 0), high: priced.reduce((s, p) => s + p.high, 0) }
          : null,
      };
    }),
  };
}

// ---------------------------------------------------------------------------------------------
// 90-day plan
// ---------------------------------------------------------------------------------------------

// Follows Wren's template, docs/design/flows-and-copy.md §9: ordering §9.2, phases and titles §9.3
// (Report contract NINETY_DAY_PHASES). The renderer adds the fixed "check before moving on" questions
// and the graduation line, so they are not repeated in each phase's steps.
type PhaseKey = 'days-1-14' | 'days-15-42' | 'days-43-70' | 'days-71-90' | 'after-day-90';

/** Hard gates that make a role high-stakes (§9.2 rule 2). external_message and public_content do not (rule 5). */
export const HIGH_STAKES_GATES = new Set(['money_movement', 'legal_tax', 'hiring', 'contract_pricing', 'personal_data', 'record_deletion']);

export interface PilotCandidate {
  roleId: string;
  title: string;
  staffing: 'agent' | 'hybrid';
  highStakes: boolean;
  /** What made the role high-stakes, in plain words (empty when it is not). */
  stakes: string[];
  readiness: number;     // mean weighted readiness composite of its tasks (1–5)
  gateIds: string[];
  /** High end of the role's monthly estimate from economics.ts; null when not supplied. */
  estimateHigh: number | null;
}

/**
 * Agent and hybrid roles in pilot order (§9.2 rule 3): not high-stakes first, readiness descending,
 * fewer gates, lower high end of the monthly estimate, then role id.
 */
export function rankPilotCandidates(steps: AssembledSteps, opts: { catalog?: ConnectorCatalog; estimateHigh?: Map<string, number> } = {}): PilotCandidate[] {
  const s1 = steps[1].output; const s2 = steps[2].output; const s4 = steps[4].output;
  const tasks = new Map(allTasks(s1).map((t) => [t.id, t]));
  const risky = new Set(opts.catalog
    ? enrichConnectors(steps[3].output, opts.catalog).filter((rc) => rc.connectors.some((c) => c.highRisk)).map((rc) => rc.roleId)
    : []);
  return aiRoles(s2).map((r) => {
    const gates = s4.gates.filter((g) => g.roleId === r.id);
    const stakes = [...new Set([
      ...gates.filter((g) => g.hardGate && HIGH_STAKES_GATES.has(g.hardGate)).map((g) => HARD_GATE_WORDS[g.hardGate!] ?? g.hardGate!.replaceAll('_', ' ')),
      ...(gates.some((g) => g.reversibility === 'irreversible') ? ['work that cannot be undone'] : []),
      ...(risky.has(r.id) ? ['write access to a high-risk tool'] : []),
    ])];
    const comps = r.taskIds.map((id) => readinessOf(tasks.get(id)!).composite);
    return {
      roleId: r.id,
      title: r.title,
      staffing: r.staffing as 'agent' | 'hybrid',
      highStakes: stakes.length > 0,
      stakes,
      readiness: comps.length ? comps.reduce((a, b) => a + b, 0) / comps.length : 0,
      gateIds: gates.map((g) => g.id),
      estimateHigh: opts.estimateHigh?.get(r.id) ?? null,
    };
  }).sort((a, b) => Number(a.highStakes) - Number(b.highStakes)
    || b.readiness - a.readiness
    || a.gateIds.length - b.gateIds.length
    || (a.estimateHigh ?? Infinity) - (b.estimateHigh ?? Infinity)
    || a.roleId.localeCompare(b.roleId, 'en', { numeric: true }));
}

/** §9.3: one first pilot, up to two next roles, the rest wait until after day 90. */
export function sequencePhases<T>(ranked: T[]): { first: T[]; next: T[]; later: T[] } {
  return { first: ranked.slice(0, 1), next: ranked.slice(1, 3), later: ranked.slice(3) };
}

/** What owner-facing text may name instead of internal ids. */
export interface IdContext {
  roles: ReadonlyMap<string, { title: string }>;
  tasks?: ReadonlyMap<string, { name: string }>;
  processes?: ReadonlyMap<string, { name: string }>;
  gates?: ReadonlyMap<string, { trigger: string }>;
}

/**
 * Owners never see internal ids (Wren; orchestrator 2026-12-12). Role ids become titles, task and process
 * ids become names, gate ids become "an approval" or the approval's trigger, assumption ids are dropped,
 * and seven-digit BLS area codes become area names. "Title (R4)" keeps just the title.
 */
export function scrubIds(text: string, ctxOrRoles: IdContext | ReadonlyMap<string, { title: string }>): string {
  const ctx: IdContext = ctxOrRoles instanceof Map ? { roles: ctxOrRoles } : (ctxOrRoles as IdContext);
  const nameOf = (id: string): string | null => {
    if (id.startsWith('R')) return ctx.roles.get(id)?.title ?? null;
    if (id.startsWith('T')) return ctx.tasks?.get(id)?.name ?? null;
    if (id.startsWith('P')) return ctx.processes?.get(id)?.name ?? null;
    return null;
  };
  const lowerFirst = (t: string) => t.trim().replace(/[.\s]+$/, '').replace(/^./, (ch) => ch.toLowerCase());
  return text
    .replace(/(^|[.;]\s+)Gate G\d+\b/g, (m, lead: string) => `${lead}An approval`)
    .replace(/\bGate G\d+\b/g, 'an approval')
    // "(R4)" or "(T1)" right after the same name: drop; otherwise put the name in the brackets.
    .replace(/\s*\(([RGTPA]\d+)\)/g, (m, id: string, offset: number, whole: string) => {
      const name = nameOf(id);
      if (!name) return '';
      return whole.slice(0, offset).trimEnd().endsWith(name) ? '' : ` (${name})`;
    })
    .replace(/\b([RGTPA]\d+)\b/g, (m, id: string) => {
      if (id.startsWith('G')) { const g = ctx.gates?.get(id); return g ? `the approval "${lowerFirst(g.trigger)}"` : 'an approval'; }
      if (id.startsWith('A')) return 'an assumption';
      const name = nameOf(id);
      return name ? (id.startsWith('T') ? `"${name}"` : name) : 'this item';
    })
    .replace(/\b(\d{7})\b/g, (m, code: string) => (METRO_AREAS as Record<string, string>)[code] ?? m)
    .replace(/\s{2,}/g, ' ');
}

/** Wren's default line when step 4 gave no firstStep (§9.3). */
export const DEFAULT_FIRST_STEP = 'Run in drafts-only mode. Nothing is sent, paid or changed until a person approves it.';
const PREP_STEPS = [
  'Name the person who approves for each role. Use the approvers shown in the Approvals section.',
  'Write down your own limits, such as the amount above which you approve a refund or repair. Keep them in your own notes.',
  'Ask each tool\'s owner what access a pilot would need. Recommend the least that works.',
  'Pick one place where drafts will wait for review, so nothing is missed.',
];
const ALL_HIGH_STAKES = 'Every agent role here touches something high stakes. The first pilot is the lowest-stakes one, with every item reviewed.';

export function buildNinetyDayPlan(steps: AssembledSteps, opts: { catalog?: ConnectorCatalog; estimateHigh?: Map<string, number> } = {}): Report['ninetyDayPlan'] {
  const s2 = steps[2].output; const s4 = steps[4].output;
  const roles = new Map(s2.roles.map((r) => [r.id, r]));
  const approverName = (id: string) => (id === 'owner' ? s2.ownerTitle : roles.get(id)?.title ?? id);
  // Owner-facing text: role titles and gate triggers, never internal ids (Wren). Ids stay in roleIds/gateIds.
  const lowerFirst = (t: string) => t.trim().replace(/[.\s]+$/, '').replace(/^./, (ch) => ch.toLowerCase());
  const gatesText = (c: PilotCandidate) => {
    const gs = s4.gates.filter((g) => g.roleId === c.roleId);
    if (!gs.length) return `${c.title}: no hard gate; pilot review by ${approverName(roles.get(c.roleId)!.reportsTo)}, every item.`;
    const full = `${c.title} approvals: ${gs.map((g) => `${lowerFirst(g.trigger)} (${approverName(g.approverRoleId)}, ${g.batchable ? 'in a batch' : 'each item'})`).join('; ')}.`;
    if (full.length <= 300) return full;
    const byApprover = new Map<string, number>();
    for (const g of gs) byApprover.set(approverName(g.approverRoleId), (byApprover.get(approverName(g.approverRoleId)) ?? 0) + 1);
    return `${c.title} approvals: ${[...byApprover].map(([who, n]) => `${n} by ${who}`).join(', ')}; each one is listed in the Approvals section.`;
  };
  const sentence = (t: string) => { const x = t.trim().replace(/[.\s]+$/, ''); return x ? `${x.charAt(0).toUpperCase()}${x.slice(1)}.` : ''; };
  const firstStep = (c: PilotCandidate) => sentence(scrubIds(s4.pilotSuggestions.find((p) => p.roleId === c.roleId)?.firstStep ?? '', roles)) || DEFAULT_FIRST_STEP;
  const start = (c: PilotCandidate) => [clip(`${c.title}, drafts-only: ${firstStep(c)}`, 300), clip(scrubIds(gatesText(c), roles), 300)];
  const why = (c: PilotCandidate) => clip(`${c.title} touches ${c.stakes.join(', ')}. It starts after the first pilot, not before.`, 300);
  const ids = (cs: PilotCandidate[]) => cs.map((c) => c.roleId);
  const gateIds = (cs: PilotCandidate[]) => cs.flatMap((c) => c.gateIds);
  const phase = (key: PhaseKey, title: string, roleIds: string[], gIds: string[], stepsText: string[]) => ({
    phase: key, title, roleIds: [...new Set(roleIds)].slice(0, 12), gateIds: [...new Set(gIds)].slice(0, 20), steps: stepsText.slice(0, 8),
  });

  const ranked = rankPilotCandidates(steps, opts);
  if (ranked.length === 0) {
    const none = 'No agent or hybrid roles were recommended, so there is nothing to sequence.';
    return [
      phase('days-1-14', 'Get ready', [], [], [none]),
      phase('days-15-42', 'First pilot', [], [], [none]),
      phase('days-43-70', 'Add the next roles', [], [], [none]),
      phase('days-71-90', 'Review and decide', [], [], [none]),
    ];
  }
  const { first, next, later } = sequencePhases(ranked);
  const allHigh = ranked.every((c) => c.highStakes);
  const started = [...first, ...next];
  const approvers = [...new Set(s4.gates.filter((g) => started.some((c) => c.roleId === g.roleId)).map((g) => approverName(g.approverRoleId)))];
  const plan: Report['ninetyDayPlan'] = [
    phase('days-1-14', 'Get ready', [], [], [
      'No agent runs yet. Decide who approves what, write down your own limits, and confirm which tools each agent would need.',
      ...PREP_STEPS,
      ...(approvers.length ? [clip(`Approvers named in the Approvals section: ${approvers.join(', ')}.`, 300)] : []),
    ]),
    phase('days-15-42', 'First pilot', ids(first), gateIds(first),
      [...(allHigh ? [ALL_HIGH_STAKES] : []), ...first.flatMap(start), 'One role starts in drafts-only mode. A person reviews every item.']),
    phase('days-43-70', 'Add the next roles', ids(started), gateIds(started),
      next.length
        ? [...next.flatMap((c) => (c.highStakes ? [...start(c), why(c)] : start(c))), 'The first role keeps going with the same approvals.']
        : ['No new roles. The first role keeps going with the same approvals.']),
    phase('days-71-90', 'Review and decide', ids(started), gateIds(started),
      ['No new roles. Look at how the pilots went. For each role, decide to continue, change it, or stop.']),
  ];
  if (later.length) {
    plan.push(phase('after-day-90', 'After day 90', ids(later), gateIds(later), [
      'These roles wait until the first pilots have been reviewed.',
      ...later.map((c) => clip(`${c.title}${c.highStakes ? `: touches ${c.stakes.join(', ')}` : ''}.`, 300)),
    ]));
  }
  return plan;
}

// ---------------------------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------------------------

export interface AssembleArgs {
  kind: 'live' | 'sample';
  runId: string | null;
  generatedAt: string;
  hypothetical: boolean;
  input: RunInput;
  steps: AssembledSteps;
  economics: ReportEconomics;
  catalog: ConnectorCatalog;
  occupations: readonly Occupation[];
  connectorsVersion: string | null;
  /** Sample only: kept so scripts/apply-economics.mjs can regenerate `economics`. */
  economicsInputs?: EconomicsInputs;
  /** Extra scope-summary disclaimers, e.g. the sample's provenance (the Report is a strict object). */
  extraDisclaimers?: string[];
}

const HARD_GATE_WORDS: Record<string, string> = {
  money_movement: 'money', external_message: 'outside messages', legal_tax: 'legal or tax matters', hiring: 'hiring',
  contract_pricing: 'contracts and pricing', personal_data: 'personal data', record_deletion: 'deleting records', public_content: 'public posts and ad spend',
};

export function assembleReport(a: AssembleArgs): Report {
  const s1 = a.steps[1].output; const s2 = a.steps[2].output; const s3 = a.steps[3].output; const s4 = a.steps[4].output;
  const areaCode = reportAreaCode(a.steps, a.input);
  const tasks = new Map(allTasks(s1).map((t) => [t.id, t]));
  const occTitle = new Map(a.occupations.map((o) => [o.soc, o.title]));
  const downgraded = new Set(a.steps[2].annotations.downgradedRoleIds ?? []);
  const autoGates = new Set(a.steps[4].annotations.autoAddedGateIds ?? []);

  const roles: Report['roles'] = s2.roles.map((r) => ({
    id: r.id as Report['roles'][number]['id'],
    title: nonEmpty(r.title, 80, r.id),
    staffing: r.staffing,
    verdictReason: nonEmpty(r.verdictReason, 600, 'No reason given.'),
    socCode: r.socCode,
    occupationTitle: r.socCode ? clip(occTitle.get(r.socCode) ?? '', 120) || null : null,
    reportsTo: r.reportsTo as Report['roles'][number]['reportsTo'],
    doneTodayBy: r.doneTodayBy ? clip(r.doneTodayBy, 120) : null,
    tasks: r.taskIds.map((id) => tasks.get(id)!).map((t) => ({
      id: t.id as Report['roles'][number]['tasks'][number]['id'],
      name: nonEmpty(t.name, 120, t.id),
      occurrencesPerMonth: t.occurrencesPerMonth,
      minutesPerOccurrence: t.minutesPerOccurrence,
    })),
    adjustmentNote: downgraded.has(r.id)
      ? clip(scrubIds(a.steps[2].codeNotes.find((n) => n.includes(`(${r.id})`)) ?? 'Changed from agent to hybrid by LumenAI\'s rules.', { roles: new Map(s2.roles.map((x) => [x.id, x])), tasks }), 300)
      : null,
  }));

  const orgChart: Report['orgChart'] = {
    nodes: [
      { id: 'owner', label: nonEmpty(s2.ownerTitle, 80, 'Owner'), kind: 'owner' },
      ...roles.map((r) => ({ id: r.id, label: r.title, kind: r.staffing })),
    ],
    edges: roles.map((r) => ({ from: r.reportsTo, to: r.id })),
  };

  const connectors: Report['connectors'] = enrichConnectors(s3, a.catalog).map((rc) => ({
    roleId: rc.roleId as Report['connectors'][number]['roleId'],
    dataTouched: rc.dataTouched.slice(0, 12).map((d) => nonEmpty(d, 120, 'records')),
    connectors: rc.connectors.map((c) => ({
      catalogId: c.catalogId,
      name: nonEmpty(c.name, 80, 'Unnamed system'),
      purpose: nonEmpty(c.purpose, 300, 'Purpose not stated.'),
      access: c.access,
      scopes: c.scopes.slice(0, 12).map((s) => nonEmpty(s, 120, 'scope')),
      required: c.required,
      mcpStatus: c.mcp.status,
      mcpSource: c.mcp.source,
      monthlyCostRange: c.monthlyCostRange,
      highRisk: c.highRisk,
    })),
  }));

  const gates: Report['gates'] = s4.gates.map((g) => ({
    id: g.id as Report['gates'][number]['id'],
    roleId: g.roleId as Report['gates'][number]['roleId'],
    taskIds: g.taskIds as Report['gates'][number]['taskIds'],
    trigger: nonEmpty(g.trigger, 300, 'Before the agent\'s work takes effect'),
    gateType: g.gateType,
    hardGate: g.hardGate,
    approverRoleId: g.approverRoleId as Report['gates'][number]['approverRoleId'],
    whatApproverSees: nonEmpty(g.whatApproverSees, 400, 'The agent\'s draft'),
    reversibility: g.reversibility,
    batchable: g.batchable,
    reviewMinutesPerOccurrence: g.reviewMinutesPerOccurrence,
    addedByCode: autoGates.has(g.id),
  }));

  const roleRisks: Report['roleRisks'] = s4.roleRisks.map((r) => ({
    roleId: r.roleId as Report['roleRisks'][number]['roleId'],
    risk: nonEmpty(r.risk, 300, 'Not stated.'),
    mitigation: nonEmpty(r.mitigation, 300, 'Not stated.'),
    severity: r.severity,
  }));

  // Scope summary.
  const count = (s: 'agent' | 'hybrid' | 'human') => s2.roles.filter((r) => r.staffing === s).length;
  const connectorCount = new Set(connectors.flatMap((rc) => rc.connectors.map((c) => c.catalogId ?? c.name))).size;
  const econRoles = a.economics.roles;
  // Headline total (basis 'model_usage'): model usage plus connector subscriptions only, never review
  // time, so every role counts the same way whether or not its approver's wage is loaded. Review and
  // oversight are reported in hours (scopeSummary.reviewHoursPerMonth), which need no wage.
  const modelUsage = (k: 'low' | 'expected' | 'high') => round2(econRoles.reduce(
    (s, e) => s + e.agentMonthlyEstimate.breakdown.model[k] + (e.agentMonthlyEstimate.breakdown.platform?.[k] ?? 0), 0));
  const total = econRoles.length
    ? { label: 'Estimate' as const, basis: 'model_usage' as const, low: modelUsage('low'), expected: modelUsage('expected'), high: modelUsage('high') }
    : null;
  const hours = econRoles.length ? reviewHours(a.steps, 1) : null;
  const ai = count('agent') + count('hybrid');
  const hardKinds = [...new Set(s4.gates.map((g) => g.hardGate).filter((h): h is NonNullable<typeof h> => h !== null))];
  const unpriced = econRoles.filter((e) => !e.agentMonthlyEstimate.reviewPriced).length;
  const highRiskCount = connectors.reduce((n, rc) => n + rc.connectors.filter((c) => c.highRisk).length, 0);
  const unknownCount = connectors.reduce((n, rc) => n + rc.connectors.filter((c) => c.mcpStatus === 'unknown').length, 0);
  const ranked = rankPilotCandidates(a.steps, { catalog: a.catalog, estimateHigh: new Map(a.economics.roles.map((r) => [r.roleId, r.agentMonthlyEstimate.high])) });
  const ninetyDayPlan = buildNinetyDayPlan(a.steps, { catalog: a.catalog, estimateHigh: new Map(a.economics.roles.map((r) => [r.roleId, r.agentMonthlyEstimate.high])) });
  const keyPoints = [
    `${ai} of ${s2.roles.length} roles could use an AI agent: ${count('agent')} agent-staffed and ${count('hybrid')} hybrid (an agent drafts, a person approves). ${count('human')} stay with people.`,
    `${gates.length} approval gates keep a person in charge${hardKinds.length ? ` of ${hardKinds.map((h) => HARD_GATE_WORDS[h]).join(', ')}` : ''}.`,
    `${connectorCount} systems would need access, with the least each role needs${highRiskCount ? `; ${highRiskCount} connection${highRiskCount === 1 ? '' : 's'} with payment or charge access ${highRiskCount === 1 ? 'is' : 'are'} flagged high risk` : ''}.`,
    unknownCount ? `${unknownCount} recommended connection${unknownCount === 1 ? '' : 's'} use a system whose MCP availability LumenAI has not verified (shown as unknown).` : null,
    ranked[0] ? `The 90-day plan starts with one pilot, ${ranked[0].title}, in drafts-only mode.` : null,
    econRoles.length ? `Review time is priced only where a local wage is loaded (here ${econRoles.length - unpriced} of ${econRoles.length} role${econRoles.length === 1 ? '' : 's'}), and the headline total leaves it out.` : null,
    reviewHoursPoint(a.steps),
    s1.gaps.length ? `${s1.gaps.length} open question${s1.gaps.length === 1 ? '' : 's'} could change these recommendations (see Gaps).` : null,
  ].filter((x): x is string => x !== null).map((x) => clip(scrubIds(x, { roles: new Map(s2.roles.map((r) => [r.id, r])) }), 300)).slice(0, 8);
  const disclaimers = [
    'LumenAI scopes and recommends. It never connects to your systems or asks for credentials.',
    'Agent costs are estimates under the assumptions shown; wages are BLS medians, with monthly and annual figures derived.',
    ...(a.hypothetical ? ['Sample report for a hypothetical company.'] : []),
    ...(a.extraDisclaimers ?? []),
  ].map((d) => clip(d, 400)).slice(0, 8);

  // Owner-facing text without internal ids: notes, gaps, assumptions, key points, adjustment notes.
  const idCtx: IdContext = {
    roles: new Map(s2.roles.map((r) => [r.id, r])),
    tasks: new Map(allTasks(s1).map((t) => [t.id, t])),
    processes: new Map(s1.processes.map((p) => [p.id, p])),
    gates: new Map(s4.gates.map((g) => [g.id, g])),
  };
  const owner = (t: string) => scrubIds(t, idCtx);
  const notes = [...s2.notes, ...([1, 2, 3, 4, 5] as const).flatMap((n) => a.steps[n].codeNotes)].map(owner);
  const reportNotes = notes.length > 8 ? [...notes.slice(0, 7), `…and ${notes.length - 7} more adjustments made by LumenAI's rules.`] : notes;

  const report: Report = {
    schemaVersion: REPORT_SCHEMA_VERSION,
    kind: a.kind,
    runId: a.runId as Report['runId'],
    generatedAt: a.generatedAt,
    hypothetical: a.hypothetical,
    business: {
      name: s1.business.name ? clip(s1.business.name, 120) : null,
      industry: nonEmpty(s1.business.industry, 80, 'Not stated'),
      headcount: s1.business.headcount !== null && s1.business.headcount >= 1 && s1.business.headcount <= 500 ? s1.business.headcount : null,
      metroAreaCode: areaCode,
      areaName: METRO_AREAS[areaCode],
      summary: nonEmpty(s1.business.summary, 600, 'No summary.'),
    },
    ownerTitle: nonEmpty(s2.ownerTitle, 80, 'Owner'),
    roles,
    orgChart,
    connectors,
    unmatchedSystems: s3.unmatchedSystems.slice(0, 12).map((u) => ({ name: nonEmpty(u.name, 80, 'Unnamed'), note: nonEmpty(u.note, 300, 'Not in the catalog.') })),
    gates,
    roleRisks,
    economics: a.economics,
    ...(a.economicsInputs ? { economicsInputs: a.economicsInputs } : {}),
    ninetyDayPlan,
    scopeSummary: {
      headline: clip(ai
        ? `${ai} of ${s2.roles.length} roles could be staffed or supported by AI agents, with ${gates.length} human approval gates.`
        : 'No role is a good fit for an AI agent yet; people keep all the work described.', 200),
      counts: { agentRoles: count('agent'), hybridRoles: count('hybrid'), humanRoles: count('human'), gates: gates.length, connectors: connectorCount },
      agentMonthlyEstimateTotal: total,
      reviewHoursPerMonth: hours,
      keyPoints,
      disclaimers,
    },
    assumptions: s1.assumptions.slice(0, 20).map((x) => ({ id: x.id as Report['assumptions'][number]['id'], text: nonEmpty(owner(x.text), 400, 'Not stated.') })),
    gaps: s1.gaps.slice(0, 6).map((g) => ({ question: nonEmpty(owner(g.question), 300, 'Not stated.'), whyItMatters: nonEmpty(owner(g.whyItMatters), 300, 'Not stated.') })),
    notes: reportNotes.map((n) => nonEmpty(n, 300, 'Note.')),
    inputFlags: [...new Set(s1.inputFlags)].slice(0, 5),
    sources: {
      wages: {
        publisher: 'U.S. Bureau of Labor Statistics',
        program: 'Occupational Employment and Wage Statistics (OEWS)',
        dataYear: a.economics.wageSnapshot.dataYear,
        period: a.economics.wageSnapshot.period,
        citation: `U.S. Bureau of Labor Statistics, Occupational Employment and Wage Statistics, ${a.economics.wageSnapshot.period}, median hourly wages; monthly (× 173.33) and annual (× 2,080) figures derived.`,
        url: 'https://www.bls.gov/oes/',
      },
      pricingVersion: a.economics.pricingVersion,
      connectorsVersion: a.connectorsVersion,
    },
  };
  return Report.parse(report);
}

/** Review and oversight time in hours a month, from step 5 (Rosa S5): time, not money, so it needs no wage. */
export function reviewHours(steps: Pick<AssembledSteps, 5>, decimals = 0): { low: number; expected: number; high: number } {
  const f = 10 ** decimals;
  const sum = (k: 'low' | 'expected' | 'high') => Math.round(steps[5].output.roleEstimates.reduce(
    (h, e) => h + e.humanReviewMinutesPerMonth[k] / 60 + e.oversightHoursPerMonth[k], 0) * f) / f;
  return { low: sum('low'), expected: sum('expected'), high: sum('high') };
}

function reviewHoursPoint(steps: AssembledSteps): string | null {
  if (!steps[5].output.roleEstimates.length) return null;
  const h = reviewHours(steps);
  return `People would spend about ${h.expected} hours a month reviewing and overseeing the agent roles (range ${h.low} to ${h.high} hours).`;
}
