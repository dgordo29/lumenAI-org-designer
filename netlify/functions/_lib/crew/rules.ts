// Cross-step rules enforced in code after each crew call (the "Rules enforced in code after the
// call" section of each crew/*.md). Each processStepN() either throws CrewRuleError (a validation
// failure: retryable, D-21/D-27) or returns the output with code adjustments and notes.
// Adjustments are made where the spec says code fixes things (downgrades, clamps, default gates,
// MCP status) so a run doesn't burn retries on rules code can apply itself.
import type { ConnectorCatalog } from './catalog.ts';
import { catalogById, catalogByName, decideMetro, hardGateForConnector, isHighRiskConnector, type McpStatus, type PlaceHints } from './catalog.ts';
import {
  LICENSED_SOCS, VALID_AREA_CODES,
  type Gate, type HardGate, type Range, type Role, type RunInput, type Step1Output, type Step2Output,
  type Step3Output, type Step4Output, type Step5Output, type Task,
} from './schemas.ts';

export class CrewRuleError extends Error {
  override name = 'CrewRuleError';
  readonly issues: string[];
  constructor(issues: string[]) {
    super(`crew output broke ${issues.length} rule(s): ${issues.slice(0, 3).join('; ')}`);
    this.issues = issues;
  }
}

export interface Annotations {
  autoAddedGateIds?: string[];
  downgradedRoleIds?: string[];
  clampedRoleIds?: string[];
}

export interface Processed<T> {
  output: T;
  codeNotes: string[];
  annotations: Annotations;
}

const fail = (issues: string[]) => { if (issues.length) throw new CrewRuleError(issues); };

function idFormat(ids: string[], prefix: string, what: string, issues: string[]) {
  const re = new RegExp(`^${prefix}\\d{1,3}$`);
  const seen = new Set<string>();
  for (const id of ids) {
    if (!re.test(id)) issues.push(`${what} id "${id}" is not ${prefix}#`);
    if (seen.has(id)) issues.push(`duplicate ${what} id ${id}`);
    seen.add(id);
  }
}

// ---------------------------------------------------------------------------------------------
// Readiness composite (doc 01 §4; crew/01). Code computes it; the model only scores 1–5.
// ---------------------------------------------------------------------------------------------

export const READINESS_WEIGHTS = {
  volume: 1.0, ruleBoundedness: 1.5, dataAccess: 1.5, errorCost: 1.5,
  reversibility: 1.0, regulatoryExposure: 1.0, humanTouch: 0.5,
} as const;

export type ReadinessLabel = 'agent_staffed' | 'agent_drafted' | 'human_led' | 'human_only';
export const READINESS_LABEL_TEXT: Record<ReadinessLabel, string> = {
  agent_staffed: 'Agent-staffed (human spot-checks)',
  agent_drafted: 'Agent-drafted, human-approved',
  human_led: 'Human-led, agent-assisted',
  human_only: 'Human only',
};

export interface TaskReadiness { taskId: string; composite: number; label: ReadinessLabel }

export function readinessOf(task: Pick<Task, 'id' | 'readiness'>): TaskReadiness {
  let sum = 0; let weights = 0;
  for (const [k, w] of Object.entries(READINESS_WEIGHTS)) {
    sum += task.readiness[k as keyof typeof READINESS_WEIGHTS] * w;
    weights += w;
  }
  const composite = Math.round((sum / weights) * 100) / 100;
  const label: ReadinessLabel = composite >= 4 ? 'agent_staffed' : composite >= 3 ? 'agent_drafted' : composite >= 2 ? 'human_led' : 'human_only';
  return { taskId: task.id, composite, label };
}

export const allTasks = (s1: Step1Output): Task[] => s1.processes.flatMap((p) => p.tasks);
export const taskReadinessList = (s1: Step1Output): TaskReadiness[] => allTasks(s1).map(readinessOf);

// ---------------------------------------------------------------------------------------------
// Step 1
// ---------------------------------------------------------------------------------------------

export function processStep1(out: Step1Output, ctx: { input: RunInput; placeHints: PlaceHints }): Processed<Step1Output> {
  const issues: string[] = [];
  const notes: string[] = [];
  idFormat(out.processes.map((p) => p.id), 'P', 'process', issues);
  idFormat(allTasks(out).map((t) => t.id), 'T', 'task', issues);
  idFormat(out.assumptions.map((a) => a.id), 'A', 'assumption', issues);
  const known = new Set([...out.processes.map((p) => p.id), ...allTasks(out).map((t) => t.id)]);
  const modelCode = out.business.metroAreaCode;
  if (modelCode !== null && !VALID_AREA_CODES.has(modelCode)) issues.push(`metroAreaCode ${modelCode} is not one of the 10 metros or 1200000`);
  fail(issues);

  const decision = decideMetro({ formCode: ctx.input.metroAreaCode, modelCode, description: ctx.input.description, hints: ctx.placeHints });
  const output: Step1Output = structuredClone(out);
  // An assumption may name an ID that doesn't exist (for example "all" for the whole business). Drop that ID and keep
  // the assumption, which then applies to the business as a whole; failing the step for it would only repeat on retry.
  let dropped = 0;
  for (const a of output.assumptions) {
    const keep = a.appliesTo.filter((id) => known.has(id));
    dropped += a.appliesTo.length - keep.length;
    a.appliesTo = keep;
  }
  if (dropped) notes.push(`${dropped} assumption reference${dropped === 1 ? '' : 's'} to unknown process or task IDs ${dropped === 1 ? 'was' : 'were'} removed; ${dropped === 1 ? 'that assumption applies' : 'those assumptions apply'} to the whole business.`);
  output.business.metroAreaCode = decision.code;
  if (decision.note) {
    notes.push(decision.note);
    if (decision.code !== modelCode && output.assumptions.length < 15) {
      output.assumptions.push({ id: nextId('A', output.assumptions.map((a) => a.id)), text: decision.note, appliesTo: [] });
    }
  }
  return { output, codeNotes: notes, annotations: {} };
}

/** crew/01: stop without charging later steps when the input is not a business description. */
export function shouldStopAfterStep1(out: Step1Output): boolean {
  return out.processes.length === 0 && out.inputFlags.some((f) => f === 'not_a_small_business' || f === 'off_topic');
}

function nextId(prefix: string, existing: string[]): string {
  const max = existing.reduce((m, id) => Math.max(m, Number(id.slice(prefix.length)) || 0), 0);
  return `${prefix}${max + 1}`;
}

// ---------------------------------------------------------------------------------------------
// Step 2
// ---------------------------------------------------------------------------------------------

export interface Occupation { soc: string; title: string }

export function processStep2(out: Step2Output, ctx: { step1: Step1Output; occupations: readonly Occupation[] }): Processed<Step2Output> {
  const issues: string[] = [];
  const notes: string[] = [];
  const annotations: Annotations = {};
  idFormat(out.roles.map((r) => r.id), 'R', 'role', issues);
  const tasks = new Map(allTasks(ctx.step1).map((t) => [t.id, t]));
  const owner = new Map<string, string>();
  for (const r of out.roles) {
    for (const t of r.taskIds) {
      if (!tasks.has(t)) issues.push(`role ${r.id} lists unknown task ${t}`);
      else if (owner.has(t)) issues.push(`task ${t} is in both ${owner.get(t)} and ${r.id}`);
      else owner.set(t, r.id);
    }
  }
  for (const t of tasks.keys()) if (!owner.has(t)) issues.push(`task ${t} is in no role`);
  const roleIds = new Set(out.roles.map((r) => r.id));
  for (const r of out.roles) {
    if (r.reportsTo !== 'owner' && !roleIds.has(r.reportsTo)) issues.push(`role ${r.id} reports to unknown ${r.reportsTo}`);
    if (r.reportsTo === r.id) issues.push(`role ${r.id} reports to itself`);
  }
  fail(issues);

  const output: Step2Output = structuredClone(out);
  const byId = new Map(output.roles.map((r) => [r.id, r]));
  // Cycles in reportsTo.
  for (const r of output.roles) {
    const seen = new Set<string>([r.id]);
    let cur = r.reportsTo;
    while (cur !== 'owner') {
      if (seen.has(cur)) { issues.push(`reporting cycle through ${r.id}`); break; }
      seen.add(cur);
      cur = byId.get(cur)!.reportsTo;
    }
  }
  fail(issues);

  // Staffing consistency: an agent role with a task below agent-staffed, or a risky task, becomes hybrid (code, not retry).
  const readiness = new Map(taskReadinessList(ctx.step1).map((x) => [x.taskId, x]));
  for (const r of output.roles) {
    if (r.staffing !== 'agent') continue;
    const reasons: string[] = [];
    for (const t of r.taskIds) {
      const task = tasks.get(t)!;
      if (readiness.get(t)!.label !== 'agent_staffed') reasons.push(`${t} is not labeled agent-staffed`);
      if (task.movesMoney) reasons.push(`${t} moves money`);
      if (task.sendsExternalMessages) reasons.push(`${t} sends external messages`);
      if (task.legalOrTax) reasons.push(`${t} involves legal or tax matters`);
    }
    if (reasons.length) {
      r.staffing = 'hybrid';
      (annotations.downgradedRoleIds ??= []).push(r.id);
      notes.push(`${r.title} (${r.id}) changed from agent to hybrid by LumenAI's rules: ${reasons.join(', ')}.`);
    }
  }

  // SOC codes (D-19, D-46).
  const socs = new Set(ctx.occupations.map((o) => o.soc));
  for (const r of output.roles) {
    if (r.staffing === 'human') {
      if (r.socCode !== null && !socs.has(r.socCode)) {
        notes.push(`${r.title} (${r.id}): SOC ${r.socCode} is not in the 44-occupation list, so this role is not costed.`);
        r.socCode = null;
      }
      continue;
    }
    if (r.socCode === null || !socs.has(r.socCode)) issues.push(`${r.staffing} role ${r.id} needs a SOC code from the occupations list (got ${r.socCode})`);
    else if (LICENSED_SOCS.has(r.socCode)) issues.push(`${r.staffing} role ${r.id} has licensed SOC ${r.socCode}; licensed work stays with people (D-46)`);
  }
  fail(issues);

  // Agent and hybrid roles never have direct reports: move such reports up to the nearest human manager.
  const isAi = (id: string) => id !== 'owner' && byId.get(id)!.staffing !== 'human';
  for (const r of output.roles) {
    if (r.reportsTo === 'owner' || !isAi(r.reportsTo)) continue;
    let cur = r.reportsTo;
    while (cur !== 'owner' && isAi(cur)) cur = byId.get(cur)!.reportsTo;
    notes.push(`${r.title} (${r.id}) now reports to ${cur === 'owner' ? 'the owner' : byId.get(cur)!.title}: agent and hybrid roles don't manage anyone.`);
    r.reportsTo = cur;
  }
  return { output, codeNotes: notes, annotations };
}

export const aiRoles = (s2: Step2Output): Role[] => s2.roles.filter((r) => r.staffing !== 'human');

// ---------------------------------------------------------------------------------------------
// Step 3
// ---------------------------------------------------------------------------------------------

const MCP_CLAIM = /[^.;]*\b(?:MCP|model context protocol)\b[^.;]*[.;]?/gi;

export function processStep3(out: Step3Output, ctx: { step2: Step2Output; catalog: ConnectorCatalog }): Processed<Step3Output> {
  const issues: string[] = [];
  const notes: string[] = [];
  const roles = new Map(ctx.step2.roles.map((r) => [r.id, r]));
  const seen = new Set<string>();
  for (const rc of out.roleConnectors) {
    const role = roles.get(rc.roleId);
    if (!role) issues.push(`connectors for unknown role ${rc.roleId}`);
    if (seen.has(rc.roleId)) issues.push(`role ${rc.roleId} appears twice`);
    seen.add(rc.roleId);
  }
  for (const r of aiRoles(ctx.step2)) if (!seen.has(r.id)) issues.push(`${r.staffing} role ${r.id} has no connector entry`);
  fail(issues);

  const output: Step3Output = structuredClone(out);
  const dropped = output.roleConnectors.filter((rc) => roles.get(rc.roleId)!.staffing === 'human');
  if (dropped.length) {
    output.roleConnectors = output.roleConnectors.filter((rc) => roles.get(rc.roleId)!.staffing !== 'human');
    notes.push(`Connectors for human roles were removed (${dropped.map((d) => d.roleId).join(', ')}): only agent and hybrid roles get connectors.`);
  }
  const unmatched = new Map(output.unmatchedSystems.map((u) => [u.name.toLowerCase(), u]));
  for (const rc of output.roleConnectors) {
    for (const c of rc.connectors) {
      if (c.catalogId !== null && !catalogById(ctx.catalog, c.catalogId)) {
        const byName = catalogByName(ctx.catalog, c.name);
        notes.push(`${c.name} was not matched to LumenAI's catalog by its id; ${byName ? `it was matched by name to ${byName.name}` : 'it is shown as unverified'}.`);
        c.catalogId = byName?.id ?? null;
      } else if (c.catalogId === null) {
        const byName = catalogByName(ctx.catalog, c.name);
        if (byName) c.catalogId = byName.id;
      }
      if (c.catalogId === null && !unmatched.has(c.name.toLowerCase())) {
        const u = { name: c.name, note: 'Named by the crew; not in LumenAI\'s catalog, so its status is unknown.' };
        output.unmatchedSystems.push(u);
        unmatched.set(c.name.toLowerCase(), u);
      }
      // MCP availability comes only from the catalog (crew/03, Rosa's mistake 7).
      if (MCP_CLAIM.test(c.purpose)) {
        MCP_CLAIM.lastIndex = 0;
        c.purpose = c.purpose.replace(MCP_CLAIM, '').trim() || 'Purpose not stated.';
        notes.push(`A claim about MCP availability for ${c.name} was removed; status comes from LumenAI's catalog.`);
      }
      MCP_CLAIM.lastIndex = 0;
    }
  }
  // Unmatched entries that the catalog actually knows are not unmatched.
  output.unmatchedSystems = output.unmatchedSystems.filter((u) => {
    const used = output.roleConnectors.some((rc) => rc.connectors.some((c) => c.name.toLowerCase() === u.name.toLowerCase() && c.catalogId === null));
    return used || !catalogByName(ctx.catalog, u.name);
  });
  return { output, codeNotes: notes, annotations: {} };
}

export interface EnrichedConnector {
  catalogId: string | null;
  name: string;
  purpose: string;
  access: 'read' | 'write' | 'read_write';
  scopes: string[];
  required: boolean;
  mcp: { status: McpStatus; source: string | null; lastVerified: string | null };
  monthlyCostRange: { low: number; high: number; source: string; checked: string } | null;
  highRisk: boolean;
}

/** Code attaches MCP status, source, price and highRisk from the catalog (crew/03). */
export function enrichConnectors(s3: Step3Output, catalog: ConnectorCatalog): Array<{ roleId: string; connectors: EnrichedConnector[]; dataTouched: string[] }> {
  return s3.roleConnectors.map((rc) => ({
    roleId: rc.roleId,
    dataTouched: rc.dataTouched,
    connectors: rc.connectors.map((c) => {
      const e = catalogById(catalog, c.catalogId);
      return {
        ...c,
        mcp: e ? { status: e.mcp.status, source: e.mcp.source, lastVerified: e.lastVerified } : { status: 'unknown' as const, source: null, lastVerified: null },
        monthlyCostRange: e && e.mcp.status !== 'unknown' ? e.monthlyCostRange : null,
        highRisk: isHighRiskConnector(c, catalog),
      };
    }),
  }));
}

// ---------------------------------------------------------------------------------------------
// Step 4
// ---------------------------------------------------------------------------------------------

const FLAG_GATES: Array<[keyof Pick<Task, 'movesMoney' | 'sendsExternalMessages' | 'legalOrTax' | 'personalData' | 'publishesPublicContent'>, HardGate]> = [
  ['movesMoney', 'money_movement'],
  ['sendsExternalMessages', 'external_message'],
  ['legalOrTax', 'legal_tax'],
  ['personalData', 'personal_data'],
  ['publishesPublicContent', 'public_content'],
];

const FLAG_WORDS: Record<(typeof FLAG_GATES)[number][0], string> = {
  movesMoney: 'moves money',
  sendsExternalMessages: 'sends messages outside the business',
  legalOrTax: 'involves legal or tax matters',
  personalData: 'handles personal data',
  publishesPublicContent: 'publishes public content',
};

/** Plain words for hard gates in code notes (no "legal tax"). */
export const HARD_GATE_NOTE_WORDS: Record<HardGate, string> = {
  money_movement: 'money movement', external_message: 'outside messages', legal_tax: 'legal or tax', hiring: 'hiring',
  contract_pricing: 'contracts and pricing', personal_data: 'personal data', record_deletion: 'record deletion', public_content: 'public content',
};

/** The existing gate on the same role that shares the most tasks with `taskIds` (first one on a tie). */
export function siblingGate(gates: readonly Gate[], roleId: string, taskIds: readonly string[]): Gate | undefined {
  let best: Gate | undefined; let bestOverlap = 0;
  for (const g of gates) {
    if (g.roleId !== roleId) continue;
    const overlap = g.taskIds.filter((t) => taskIds.includes(t)).length;
    if (overlap > bestOverlap) { best = g; bestOverlap = overlap; }
  }
  return best;
}

const DEFAULT_GATE: Record<HardGate, Pick<Gate, 'trigger' | 'gateType' | 'reversibility' | 'batchable'>> = {
  money_movement: { trigger: 'Before any payment, charge or refund from this work takes effect', gateType: 'pre_payment_approval', reversibility: 'irreversible', batchable: false },
  external_message: { trigger: 'Before any message goes outside the business in its name', gateType: 'pre_send_review', reversibility: 'hard_to_reverse', batchable: true },
  legal_tax: { trigger: 'Before any legal or tax document or notice from this work is used', gateType: 'pre_filing_review', reversibility: 'hard_to_reverse', batchable: false },
  hiring: { trigger: 'Before any hiring, discipline or termination step', gateType: 'pre_commit_review', reversibility: 'hard_to_reverse', batchable: false },
  contract_pricing: { trigger: 'Before any contract, price or lease term is sent or agreed', gateType: 'pre_commit_review', reversibility: 'hard_to_reverse', batchable: false },
  personal_data: { trigger: 'Before personal data from this work is shared outside the business', gateType: 'pre_send_review', reversibility: 'hard_to_reverse', batchable: true },
  record_deletion: { trigger: 'Before any record is deleted', gateType: 'pre_commit_review', reversibility: 'irreversible', batchable: false },
  public_content: { trigger: 'Before anything is published or ad spend changes', gateType: 'pre_send_review', reversibility: 'hard_to_reverse', batchable: true },
};

/** §9.4 rule 1: a first pilot step is one sentence of at most 25 words. */
export const PILOT_STEP_MAX_WORDS = 25;

export function processStep4(out: Step4Output, ctx: {
  step1: Step1Output; step2: Step2Output; step3: Step3Output; catalog: ConnectorCatalog; defaultReviewMinutes: number;
}): Processed<Step4Output> {
  const issues: string[] = [];
  const notes: string[] = [];
  idFormat(out.gates.map((g) => g.id), 'G', 'gate', issues);
  const roles = new Map(ctx.step2.roles.map((r) => [r.id, r]));
  const tasks = new Map(allTasks(ctx.step1).map((t) => [t.id, t]));
  for (const g of out.gates) {
    if (!roles.has(g.roleId)) issues.push(`gate ${g.id} is on unknown role ${g.roleId}`);
    for (const t of g.taskIds) if (!tasks.has(t)) issues.push(`gate ${g.id} lists unknown task ${t}`);
    if (g.approverRoleId !== 'owner') {
      const a = roles.get(g.approverRoleId);
      if (!a) issues.push(`gate ${g.id} approver ${g.approverRoleId} is unknown`);
      else if (a.staffing === 'agent') issues.push(`gate ${g.id} approver ${a.id} is an agent role; approvers are people`);
    }
  }
  fail(issues);

  const output: Step4Output = structuredClone(out);
  const before = output.roleRisks.length + output.pilotSuggestions.length;
  output.roleRisks = output.roleRisks.filter((r) => roles.has(r.roleId));
  output.pilotSuggestions = output.pilotSuggestions.filter((p) => roles.has(p.roleId));
  if (output.roleRisks.length + output.pilotSuggestions.length < before) notes.push('Risks or pilot steps for unknown roles were removed.');

  // Pilot first steps (docs/design/flows-and-copy.md §9.4): one per agent/hybrid role, one sentence of
  // at most 25 words. Others are dropped; the 90-day plan then uses the default drafts-only line.
  const seenPilot = new Set<string>();
  const pilotsBefore = output.pilotSuggestions.length;
  output.pilotSuggestions = output.pilotSuggestions.filter((p) => {
    const keep = roles.get(p.roleId)!.staffing !== 'human' && !seenPilot.has(p.roleId)
      && p.firstStep.trim().split(/\s+/).length <= PILOT_STEP_MAX_WORDS && !/[.!?]\s+\S/.test(p.firstStep.trim());
    seenPilot.add(p.roleId);
    return keep;
  });
  if (output.pilotSuggestions.length < pilotsBefore) notes.push('Some first pilot steps were too long, repeated or for roles that stay with people; the plan uses the standard drafts-only step for those roles.');

  // Coverage check: every hard-gate trait of every agent/hybrid task, and every high-risk connector, needs a gate.
  const covered = (roleId: string, taskId: string | null, hg: HardGate) =>
    output.gates.some((g) => g.roleId === roleId && g.hardGate === hg && (taskId === null || g.taskIds.includes(taskId)));
  const missing = new Map<string, { roleId: string; hardGate: HardGate; taskIds: string[]; why: string[] }>();
  const need = (roleId: string, hg: HardGate, taskId: string | null, why: string) => {
    const key = `${roleId}|${hg}`;
    const m = missing.get(key) ?? { roleId, hardGate: hg, taskIds: [], why: [] };
    if (taskId && !m.taskIds.includes(taskId)) m.taskIds.push(taskId);
    m.why.push(why);
    missing.set(key, m);
  };
  for (const r of aiRoles(ctx.step2)) {
    for (const tid of r.taskIds) {
      const t = tasks.get(tid)!;
      for (const [flag, hg] of FLAG_GATES) if (t[flag] && !covered(r.id, tid, hg)) need(r.id, hg, tid, `${t.name} (${tid}) ${FLAG_WORDS[flag]}`);
    }
  }
  for (const rc of enrichConnectors(ctx.step3, ctx.catalog)) {
    const role = roles.get(rc.roleId);
    if (!role || role.staffing === 'human') continue;
    for (const c of rc.connectors) {
      if (!c.highRisk) continue;
      const hg = hardGateForConnector(c.catalogId, ctx.catalog);
      if (!covered(rc.roleId, null, hg)) need(rc.roleId, hg, null, `high-risk access to ${c.name}`);
    }
  }
  // Rook (second pass): Slack's chat:write stays low-risk as a scope, but a role whose tasks face
  // customers may post to them through Slack Connect or shared channels. That is an outside message.
  for (const rc of enrichConnectors(ctx.step3, ctx.catalog)) {
    const role = roles.get(rc.roleId);
    if (!role || role.staffing === 'human') continue;
    const posts = rc.connectors.filter((c) => c.access !== 'read' && catalogById(ctx.catalog, c.catalogId)?.id === 'slack');
    if (!posts.length) continue;
    for (const tid of role.taskIds) {
      const t = tasks.get(tid)!;
      if (t.customerFacing && !covered(rc.roleId, tid, 'external_message')) need(rc.roleId, 'external_message', tid, `${t.name} (${tid}) faces customers and the role can post through Slack`);
    }
  }
  const autoAdded: string[] = [];
  for (const m of missing.values()) {
    const id = nextId('G', output.gates.map((g) => g.id));
    const role = roles.get(m.roleId)!;
    const taskIds = m.taskIds.length ? m.taskIds : role.taskIds;
    const base = DEFAULT_GATE[m.hardGate];
    // Rosa S5: when the same tasks already have a person reviewing them, the added gate goes to that
    // person with the same batching and review time, not to the owner at the default minutes.
    // Irreversible work (money, deletion) stays per item whatever the existing gate does.
    const sibling = siblingGate(output.gates.filter((g) => !autoAdded.includes(g.id)), m.roleId, taskIds);
    output.gates.push({
      id,
      roleId: m.roleId,
      taskIds,
      ...base,
      hardGate: m.hardGate,
      approverRoleId: sibling?.approverRoleId ?? 'owner',
      whatApproverSees: 'The agent\'s draft next to the records it used',
      batchable: base.reversibility === 'irreversible' ? false : sibling?.batchable ?? base.batchable,
      reviewMinutesPerOccurrence: sibling?.reviewMinutesPerOccurrence ?? ctx.defaultReviewMinutes,
    });
    autoAdded.push(id);
    const who = sibling ? `, approved by the same person as ${sibling.id}` : ', approved by the owner';
    notes.push(`Gate ${id} (${HARD_GATE_NOTE_WORDS[m.hardGate]}) was added automatically for ${role.title}${who}: ${m.why.join('; ')}.`);
  }
  // Rosa M13, enforced at run time: a role that triages, takes requests, dispatches or answers calls
  // must send emergencies to a person at once. If the model left the gate out, code adds it.
  for (const r of aiRoles(ctx.step2)) {
    const matched = r.taskIds.filter((tid) => EMERGENCY_WORK.test(`${tasks.get(tid)!.name} ${tasks.get(tid)!.description}`));
    if (!matched.length) continue;
    const has = output.gates.some((g) => g.roleId === r.id && g.gateType === 'exception_escalation' && EMERGENCY_TRIGGER.test(g.trigger));
    if (has) continue;
    const sup = r.reportsTo !== 'owner' && roles.get(r.reportsTo)?.staffing === 'human' ? r.reportsTo : 'owner';
    const id = nextId('G', output.gates.map((g) => g.id));
    output.gates.push({
      id, roleId: r.id, taskIds: matched, trigger: EMERGENCY_GATE_TRIGGER, gateType: 'exception_escalation', hardGate: null,
      approverRoleId: sup, whatApproverSees: "Request text and the agent's suggested priority",
      reversibility: 'hard_to_reverse', batchable: false, reviewMinutesPerOccurrence: 2,
    });
    autoAdded.push(id);
    notes.push(`Gate ${id} (emergencies) was added automatically for ${r.title}: its work includes triage, requests, dispatch or calls, so emergencies must reach a person at once.`);
  }
  return { output, codeNotes: notes, annotations: autoAdded.length ? { autoAddedGateIds: autoAdded } : {} };
}

/** Work that can surface an emergency (Rosa M13): triage, intake, dispatch, maintenance requests, phones and calls. */
export const EMERGENCY_WORK = /triage|intake|dispatch|maintenance request|repair request|phones?\b|\bcalls?\b/i;
/** A gate trigger that names emergencies. */
export const EMERGENCY_TRIGGER = /emergenc|urgent|water|gas|fire|no heat|safety/i;
/** Rosa's trigger text for the emergency gate (S1). */
export const EMERGENCY_GATE_TRIGGER = 'Any request that mentions water, gas, fire, no heat or AC, or a safety problem, or that the agent is unsure about';

// ---------------------------------------------------------------------------------------------
// Step 5
// ---------------------------------------------------------------------------------------------

export function processStep5(out: Step5Output, ctx: { step1: Step1Output; step2: Step2Output }): Processed<Step5Output> {
  const issues: string[] = [];
  const notes: string[] = [];
  const roles = new Map(ctx.step2.roles.map((r) => [r.id, r]));
  const seen = new Set<string>();
  for (const e of out.roleEstimates) {
    if (!roles.has(e.roleId)) issues.push(`estimate for unknown role ${e.roleId}`);
    if (seen.has(e.roleId)) issues.push(`role ${e.roleId} estimated twice`);
    seen.add(e.roleId);
  }
  for (const r of aiRoles(ctx.step2)) if (!seen.has(r.id)) issues.push(`${r.staffing} role ${r.id} has no estimate`);
  fail(issues);

  const output: Step5Output = structuredClone(out);
  output.roleEstimates = output.roleEstimates.filter((e) => roles.get(e.roleId)!.staffing !== 'human');
  const tasks = new Map(allTasks(ctx.step1).map((t) => [t.id, t]));
  const clamped: string[] = [];
  for (const e of output.roleEstimates) {
    const occ = roles.get(e.roleId)!.taskIds.reduce((s, t) => s + tasks.get(t)!.occurrencesPerMonth, 0);
    const lo = occ * 0.5; const hi = occ * 1.5;
    const x = e.agentTasksPerMonth.expected;
    if (x < lo || x > hi) {
      const v = Math.round(Math.min(hi, Math.max(lo, x)));
      const r: Range = e.agentTasksPerMonth;
      e.agentTasksPerMonth = { low: Math.min(r.low, v), expected: v, high: Math.max(r.high, v) };
      const text = `Expected agent tasks set to ${v} a month (within half to one and a half times the ${occ} task occurrences from step 1).`;
      e.assumptions.push(text);
      notes.push(`${e.roleId}: ${text}`);
      clamped.push(e.roleId);
    }
  }
  return { output, codeNotes: notes, annotations: clamped.length ? { clampedRoleIds: clamped } : {} };
}

// ---------------------------------------------------------------------------------------------
// Live-view counts (copy.json run.steps[n].handoff placeholders, docs/design/flows-and-copy.md §5)
// ---------------------------------------------------------------------------------------------

export interface StepCounts { tasks?: number; processes?: number; roles?: number; agentRoles?: number; gates?: number; estimatedRoles?: number }

/** Counts for a processed step output, filling the hand-off line placeholders. No money. */
export function stepCounts(step: 1 | 2 | 3 | 4 | 5, output: unknown): StepCounts {
  switch (step) {
    case 1: { const o = output as Step1Output; return { processes: o.processes.length, tasks: allTasks(o).length }; }
    case 2: { const o = output as Step2Output; return { roles: o.roles.length, agentRoles: aiRoles(o).length }; }
    case 3: { const o = output as Step3Output; return { agentRoles: o.roleConnectors.length }; }
    case 4: { const o = output as Step4Output; return { gates: o.gates.length }; }
    case 5: { const o = output as Step5Output; return { estimatedRoles: o.roleEstimates.length }; }
  }
}
