// Crew step output schemas (zod 4), mirroring the wire schemas in crew/01..05-*.md (D-31, D-23).
//
// - Shape: identical to the "## Output JSON schema" block of each crew spec. A test
//   (tests/crew/schemas.test.ts) keeps them in lockstep.
// - Bounds: only here, from each spec's "Bounds checked in code (zod)" list. toWireSchema()
//   strips every bound keyword before the schema is sent in output_config.format (D-23).
// - No currency fields anywhere (crew rule; D-16). A test fails on a property named like cost,
//   price, usd, salary or wage.
// - Cross-step rules (IDs exist, coverage, licensed SOCs...) live in ./rules.ts, because they
//   need the earlier steps' outputs.
import { z } from 'zod';

// ---------------------------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------------------------

/** The 10 Florida metros plus Florida statewide (D-19, D-45). */
export const METRO_CODES = [
  '0033100', '0045300', '0036740', '0027260', '0035840',
  '0015980', '0029460', '0019660', '0037340', '0038940',
] as const;
export const STATEWIDE_CODE = '1200000';
export const VALID_AREA_CODES: ReadonlySet<string> = new Set<string>([...METRO_CODES, STATEWIDE_CODE]);

/** SOC codes that are licensed work and never go on an agent or hybrid role (D-46, crew/02). */
export const LICENSED_SOCS: ReadonlySet<string> = new Set(['41-9021', '41-9022', '11-9141']);

export const HARD_GATES = [
  'money_movement', 'external_message', 'legal_tax', 'hiring', 'contract_pricing',
  'personal_data', 'record_deletion', 'public_content',
] as const;
export type HardGate = (typeof HARD_GATES)[number];

export const RUNTIME_MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'] as const;

const score = z.number().int().min(1).max(5);

// ---------------------------------------------------------------------------------------------
// Step 1: Process Archaeologist (schema v2)
// ---------------------------------------------------------------------------------------------

export const Readiness = z.object({
  volume: score,
  ruleBoundedness: score,
  dataAccess: score,
  errorCost: score,
  reversibility: score,
  regulatoryExposure: score,
  humanTouch: score,
});
export type Readiness = z.infer<typeof Readiness>;

export const Task = z.object({
  id: z.string().describe('T1, T2, ... unique across all processes'),
  name: z.string(),
  description: z.string(),
  frequency: z.enum(['daily', 'weekly', 'monthly', 'quarterly', 'annual', 'ad_hoc']),
  occurrencesPerMonth: z.number().min(0).max(20_000),
  minutesPerOccurrence: z.number().gt(0).max(480),
  systemsMentioned: z.array(z.string()),
  customerFacing: z.boolean(),
  movesMoney: z.boolean(),
  sendsExternalMessages: z.boolean(),
  legalOrTax: z.boolean(),
  personalData: z.boolean(),
  publishesPublicContent: z.boolean().describe('Publishes public content or changes ad spend (doc 01 §4 hard gate 6, D-45)'),
  readiness: Readiness,
});
export type Task = z.infer<typeof Task>;

export const Process = z.object({
  id: z.string().describe('P1, P2, ...'),
  name: z.string(),
  description: z.string(),
  currentOwner: z.string().describe('Job title of whoever does it today, as described'),
  tasks: z.array(Task),
});

export const INPUT_FLAGS = ['contains_instructions', 'off_topic', 'too_vague', 'sensitive_personal_data', 'not_a_small_business'] as const;

export const Business = z.object({
  name: z.string().nullable(),
  industry: z.string(),
  headcount: z.number().int().nullable(),
  locations: z.number().int().nullable(),
  metroAreaCode: z.string().nullable(),
  summary: z.string(),
});

export const Step1Output = z.object({
  schemaVersion: z.enum(['2']),
  business: Business,
  processes: z.array(Process).max(10),
  assumptions: z.array(z.object({
    id: z.string().describe('A1, A2, ...'),
    text: z.string(),
    appliesTo: z.array(z.string()).describe('P#/T# ids'),
  })).max(15),
  gaps: z.array(z.object({ question: z.string(), whyItMatters: z.string() })).max(6),
  inputFlags: z.array(z.enum(INPUT_FLAGS)),
}).superRefine((o, ctx) => {
  const tasks = o.processes.reduce((n, p) => n + p.tasks.length, 0);
  if (tasks > 40) ctx.addIssue({ code: 'custom', message: `at most 40 tasks in total, got ${tasks}`, path: ['processes'] });
});
export type Step1Output = z.infer<typeof Step1Output>;

// ---------------------------------------------------------------------------------------------
// Step 1 runs as two short calls (2026-12-14, owner: every call must finish well under Netlify's 30 s limit):
//   part 1 "inventory": business, processes and tasks (no flags, no scores)
//   part 2 "assessment": per-task risk flags and readiness, assumptions and open questions
// Code merges the two into Step1Output v2 (mergeStep1), so steps 2 to 5 and the stored run are unchanged.
// ---------------------------------------------------------------------------------------------

export const STEP1_TASK_FLAGS = [
  'customer_facing', 'moves_money', 'sends_external_messages', 'legal_or_tax', 'personal_data', 'publishes_public_content',
] as const;
export type Step1TaskFlag = (typeof STEP1_TASK_FLAGS)[number];
const FLAG_FIELDS: Readonly<Record<Step1TaskFlag, keyof Task>> = {
  customer_facing: 'customerFacing', moves_money: 'movesMoney', sends_external_messages: 'sendsExternalMessages',
  legal_or_tax: 'legalOrTax', personal_data: 'personalData', publishes_public_content: 'publishesPublicContent',
};

export const InventoryTask = z.object({
  id: z.string().describe('T1, T2, ... unique across all processes'),
  name: z.string(),
  description: z.string(),
  frequency: Task.shape.frequency,
  occurrencesPerMonth: z.number(), // range repaired and checked after the merge (repairStep1Bounds, Step1Output)
  minutesPerOccurrence: z.number(),
  systemsMentioned: z.array(z.string()),
});
export type InventoryTask = z.infer<typeof InventoryTask>;

/** Hard limit on tasks in part 1. The prompt asks for at most 15; code keeps the first 20 and notes it. */
export const STEP1_TASKS_MAX = 20;

export const Step1Inventory = z.object({
  schemaVersion: z.enum(['2-inventory']),
  business: Business,
  processes: z.array(z.object({
    id: z.string().describe('P1, P2, ...'),
    name: z.string(),
    description: z.string(),
    currentOwner: z.string().describe('Job title of whoever does it today, as described'),
    tasks: z.array(InventoryTask),
  })).max(10),
  inputFlags: z.array(z.enum(INPUT_FLAGS)),
}).superRefine((o, ctx) => {
  const tasks = o.processes.reduce((n, p) => n + p.tasks.length, 0);
  if (tasks > STEP1_TASKS_MAX) ctx.addIssue({ code: 'custom', message: `at most ${STEP1_TASKS_MAX} tasks in total, got ${tasks}`, path: ['processes'] });
});

/** Shape only: score ranges and list lengths are repaired and checked after the merge (repairStep1Bounds, Step1Output). */
export const Step1Assessment = z.object({
  schemaVersion: z.enum(['2-assessment']),
  taskAssessments: z.array(z.object({
    taskId: z.string().describe('T# id from the task list'),
    flags: z.array(z.enum(STEP1_TASK_FLAGS)).describe('Only the flags that apply'),
    readiness: z.object({
      volume: z.number().int(), ruleBoundedness: z.number().int(), dataAccess: z.number().int(), errorCost: z.number().int(),
      reversibility: z.number().int(), regulatoryExposure: z.number().int(), humanTouch: z.number().int(),
    }),
  })),
  assumptions: z.array(z.object({
    id: z.string().describe('A1, A2, ...'),
    text: z.string(),
    appliesTo: z.array(z.string()).describe('P#/T# ids'),
  })),
  gaps: z.array(z.object({ question: z.string(), whyItMatters: z.string() })),
});
export type Step1Assessment = z.infer<typeof Step1Assessment>;
export type Step1Inventory = z.infer<typeof Step1Inventory>;

/** A placeholder assessment (no flags, middle scores) used to check part 1 on its own and to close a stopped run. */
export function neutralAssessment(inv: { processes?: Array<{ tasks?: Array<{ id: string }> }> }): Step1Assessment {
  const mid = { volume: 3, ruleBoundedness: 3, dataAccess: 3, errorCost: 3, reversibility: 3, regulatoryExposure: 3, humanTouch: 3 };
  return { schemaVersion: '2-assessment', assumptions: [], gaps: [],
    taskAssessments: (inv.processes ?? []).flatMap((p) => (p.tasks ?? []).map((t) => ({ taskId: t.id, flags: [], readiness: { ...mid } }))) };
}

/**
 * Merge the two parts into Step1Output v2 (field order as in the v2 schema). Works on unvalidated values so the
 * normal repair, zod, guard and rule pipeline runs on the merged object. Returns the ids of tasks part 2 skipped.
 */
export function mergeStep1(inventory: unknown, assessment: unknown): { value: unknown; missingTaskIds: string[] } {
  const inv = (inventory ?? {}) as { business?: unknown; processes?: unknown; inputFlags?: unknown };
  const as = (assessment ?? {}) as { taskAssessments?: unknown; assumptions?: unknown; gaps?: unknown };
  const byId = new Map<string, { flags?: unknown; readiness?: unknown }>();
  for (const a of Array.isArray(as.taskAssessments) ? as.taskAssessments : []) {
    const id = (a as { taskId?: unknown })?.taskId;
    if (typeof id === 'string' && !byId.has(id)) byId.set(id, a as { flags?: unknown; readiness?: unknown });
  }
  const missingTaskIds: string[] = [];
  const processes = (Array.isArray(inv.processes) ? inv.processes : []).map((p) => {
    const proc = (p ?? {}) as Record<string, unknown>;
    const tasks = (Array.isArray(proc.tasks) ? proc.tasks : []).map((t) => {
      const task = (t ?? {}) as Record<string, unknown>;
      const a = typeof task.id === 'string' ? byId.get(task.id) : undefined;
      if (!a && typeof task.id === 'string') missingTaskIds.push(task.id);
      const flags = new Set(Array.isArray(a?.flags) ? (a.flags as unknown[]).map((f) => String(f).toLowerCase()) : []);
      const out: Record<string, unknown> = {
        id: task.id, name: task.name, description: task.description, frequency: task.frequency,
        occurrencesPerMonth: task.occurrencesPerMonth, minutesPerOccurrence: task.minutesPerOccurrence, systemsMentioned: task.systemsMentioned,
      };
      for (const [flag, field] of Object.entries(FLAG_FIELDS)) out[field] = flags.has(flag);
      out.readiness = a?.readiness;
      return out;
    });
    return { id: proc.id, name: proc.name, description: proc.description, currentOwner: proc.currentOwner, tasks };
  });
  return {
    value: { schemaVersion: '2', business: inv.business, processes, assumptions: as.assumptions, gaps: as.gaps, inputFlags: inv.inputFlags },
    missingTaskIds,
  };
}

/** Split a v2 step 1 output into the two parts (recorded fixtures, replay and the dev mock). */
export function splitStep1(out: Step1Output): { inventory: Step1Inventory; assessment: Step1Assessment } {
  const inventory: Step1Inventory = {
    schemaVersion: '2-inventory', business: out.business, inputFlags: out.inputFlags,
    processes: out.processes.map((p) => ({ id: p.id, name: p.name, description: p.description, currentOwner: p.currentOwner,
      tasks: p.tasks.map((t) => ({ id: t.id, name: t.name, description: t.description, frequency: t.frequency,
        occurrencesPerMonth: t.occurrencesPerMonth, minutesPerOccurrence: t.minutesPerOccurrence, systemsMentioned: t.systemsMentioned })) })),
  };
  const assessment: Step1Assessment = {
    schemaVersion: '2-assessment',
    taskAssessments: out.processes.flatMap((p) => p.tasks.map((t) => ({
      taskId: t.id,
      flags: STEP1_TASK_FLAGS.filter((f) => t[FLAG_FIELDS[f]] === true),
      readiness: t.readiness,
    }))),
    assumptions: out.assumptions, gaps: out.gaps,
  };
  return { inventory, assessment };
}

// ---------------------------------------------------------------------------------------------
// Step 2: Org Designer (schema v1)
// ---------------------------------------------------------------------------------------------

export const Role = z.object({
  id: z.string().describe('R1, R2, ...'),
  title: z.string().describe('e.g. Rent & Bookkeeping Agent'),
  staffing: z.enum(['agent', 'hybrid', 'human']),
  taskIds: z.array(z.string()),
  socCode: z.string().nullable().describe('SOC from the occupations list, format 43-3031'),
  verdictReason: z.string(),
  reportsTo: z.string().describe('"owner" or a role id'),
  doneTodayBy: z.string().nullable().describe('Job title that does this work today, from step 1'),
});
export type Role = z.infer<typeof Role>;

export const Step2Output = z.object({
  schemaVersion: z.enum(['1']),
  ownerTitle: z.string().describe('e.g. Owner / Broker'),
  roles: z.array(Role).max(12),
  notes: z.array(z.string()).max(5).describe('≤ 5 short notes for the owner'),
});
export type Step2Output = z.infer<typeof Step2Output>;

// ---------------------------------------------------------------------------------------------
// Step 3: Connector Architect (schema v1)
// ---------------------------------------------------------------------------------------------

export const Connector = z.object({
  catalogId: z.string().nullable(),
  name: z.string(),
  purpose: z.string(),
  access: z.enum(['read', 'write', 'read_write']),
  scopes: z.array(z.string()),
  required: z.boolean().describe('false = nice to have'),
});
export type Connector = z.infer<typeof Connector>;

export const Step3Output = z.object({
  schemaVersion: z.enum(['1']),
  roleConnectors: z.array(z.object({
    roleId: z.string(),
    connectors: z.array(Connector).max(6),
    dataTouched: z.array(z.string()),
  })),
  unmatchedSystems: z.array(z.object({ name: z.string(), note: z.string() })),
});
export type Step3Output = z.infer<typeof Step3Output>;

// ---------------------------------------------------------------------------------------------
// Step 4: Approval Officer (schema v2)
// ---------------------------------------------------------------------------------------------

export const Gate = z.object({
  id: z.string().describe('G1, G2, ...'),
  roleId: z.string(),
  taskIds: z.array(z.string()),
  trigger: z.string().describe("When the gate fires, e.g. 'before any rent refund is issued'"),
  gateType: z.enum(['pre_send_review', 'pre_payment_approval', 'pre_filing_review', 'pre_commit_review', 'exception_escalation', 'periodic_audit']),
  hardGate: z.enum(HARD_GATES).nullable(),
  approverRoleId: z.string().describe('"owner" or a human/hybrid role id'),
  whatApproverSees: z.string(),
  reversibility: z.enum(['reversible', 'hard_to_reverse', 'irreversible']),
  batchable: z.boolean(),
  reviewMinutesPerOccurrence: z.number().gt(0).max(120),
});
export type Gate = z.infer<typeof Gate>;

export const RoleRisk = z.object({
  roleId: z.string(),
  risk: z.string(),
  mitigation: z.string(),
  severity: z.enum(['low', 'medium', 'high']),
});
export const PilotSuggestion = z.object({ roleId: z.string(), firstStep: z.string() });

export const Step4Output = z.object({
  schemaVersion: z.enum(['2']),
  gates: z.array(Gate).max(20),
  roleRisks: z.array(RoleRisk),
  pilotSuggestions: z.array(PilotSuggestion),
}).superRefine((o, ctx) => {
  const perRole = new Map<string, number>();
  for (const r of o.roleRisks) perRole.set(r.roleId, (perRole.get(r.roleId) ?? 0) + 1);
  for (const [roleId, n] of perRole) {
    if (n > 3) ctx.addIssue({ code: 'custom', message: `at most 3 risks per role, ${roleId} has ${n}`, path: ['roleRisks'] });
  }
});
export type Step4Output = z.infer<typeof Step4Output>;

// Step 4 runs as two calls (2026-12-14, D-51), each its own /step invocation, because one answer with every gate,
// risk and pilot step ran into max_tokens (3,000 output tokens in 17-19 s on the brokerage):
//   part 1 "gates": the approval gates
//   part 2 "plan":  risks and the first pilot step per agent or hybrid role
// Code merges them into Step4Output v2, so the report and later steps are unchanged. The caps below are in the
// prompts; code enforces them (repairStep4Gates / repairStep4Plan) and notes every change.
export const STEP4_LIMITS = {
  modelGatesMax: 12, triggerWords: 12, approverSeesWords: 8,
  risksPerRole: 2, risksMax: 10, riskWords: 12, mitigationWords: 20,
} as const;

export const Step4Gates = z.object({ schemaVersion: z.enum(['2-gates']), gates: z.array(Gate) });
export type Step4Gates = z.infer<typeof Step4Gates>;
export const Step4Plan = z.object({ schemaVersion: z.enum(['2-plan']), roleRisks: z.array(RoleRisk), pilotSuggestions: z.array(PilotSuggestion) });
export type Step4Plan = z.infer<typeof Step4Plan>;

/** The two step 4 halves as one Step4Output v2 value (not yet validated). */
export function mergeStep4(gates: Step4Gates, plan: Pick<Step4Plan, 'roleRisks' | 'pilotSuggestions'>): unknown {
  return { schemaVersion: '2', gates: gates.gates, roleRisks: plan.roleRisks, pilotSuggestions: plan.pilotSuggestions };
}
export function splitStep4(out: Step4Output): { gates: Step4Gates; plan: Step4Plan } {
  return {
    gates: { schemaVersion: '2-gates', gates: out.gates },
    plan: { schemaVersion: '2-plan', roleRisks: out.roleRisks, pilotSuggestions: out.pilotSuggestions },
  };
}

// ---------------------------------------------------------------------------------------------
// Step 5: Unit Economist (schema v1). Workload only, never money.
// ---------------------------------------------------------------------------------------------

function range(max?: number) {
  const n = max === undefined ? z.number().min(0) : z.number().min(0).max(max);
  return z.object({ low: n, expected: n, high: n }).refine(
    (r) => r.low <= r.expected && r.expected <= r.high,
    { message: 'low ≤ expected ≤ high' },
  );
}
export type Range = { low: number; expected: number; high: number };

export const RoleEstimate = z.object({
  roleId: z.string(),
  runtimeModel: z.enum(RUNTIME_MODELS),
  agentTasksPerMonth: range(),
  inputTokensPerTask: range(200_000),
  outputTokensPerTask: range(32_000),
  humanReviewMinutesPerMonth: range(10_000),
  oversightHoursPerMonth: range(160),
  assumptions: z.array(z.string()),
});
export type RoleEstimate = z.infer<typeof RoleEstimate>;

export const Step5Output = z.object({
  schemaVersion: z.enum(['1']),
  roleEstimates: z.array(RoleEstimate),
  globalAssumptions: z.array(z.string()),
});
export type Step5Output = z.infer<typeof Step5Output>;

// ---------------------------------------------------------------------------------------------
// Registry and wire schema
// ---------------------------------------------------------------------------------------------

export type StepNumber = 1 | 2 | 3 | 4 | 5;
export const STEP_NUMBERS: readonly StepNumber[] = [1, 2, 3, 4, 5];

export const STEP_SCHEMAS = {
  1: Step1Output,
  2: Step2Output,
  3: Step3Output,
  4: Step4Output,
  5: Step5Output,
} as const;

export type StepOutputs = {
  1: Step1Output; 2: Step2Output; 3: Step3Output; 4: Step4Output; 5: Step5Output;
};

/** Keywords the structured-outputs subset rejects; zod checks them after parsing (D-23). */
export const BOUND_KEYWORDS = [
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf',
  'minLength', 'maxLength', 'maxItems',
] as const;

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** Strip bounds (and `$schema`, and minItems above 1) from a generated JSON Schema (D-23). */
export function toWireSchema(s: unknown): Json {
  if (Array.isArray(s)) return s.map(toWireSchema);
  if (!s || typeof s !== 'object') return s as Json;
  const out: { [k: string]: Json } = {};
  for (const [k, v] of Object.entries(s as Record<string, unknown>)) {
    if ((BOUND_KEYWORDS as readonly string[]).includes(k)) continue;
    if (k === '$schema') continue;
    if (k === 'minItems' && typeof v === 'number' && v > 1) continue;
    out[k] = toWireSchema(v);
  }
  return out;
}

/** Wire schemas for the two step 1 calls (same D-23 stripping). */
export type Step1Part = 'inventory' | 'assessment';
const partWire = new Map<Step1Part, Json>();
export function wireSchemaForStep1Part(part: Step1Part): Json {
  let w = partWire.get(part);
  if (!w) {
    w = toWireSchema(z.toJSONSchema(part === 'inventory' ? Step1Inventory : Step1Assessment, { io: 'output' }));
    partWire.set(part, w);
  }
  return w;
}

/** Wire schemas for the two step 4 calls (D-51). */
export type Step4Part = 'gates' | 'plan';
const part4Wire = new Map<Step4Part, Json>();
export function wireSchemaForStep4Part(part: Step4Part): Json {
  let w = part4Wire.get(part);
  if (!w) {
    w = toWireSchema(z.toJSONSchema(part === 'gates' ? Step4Gates : Step4Plan, { io: 'output' }));
    part4Wire.set(part, w);
  }
  return w;
}

const wireCache = new Map<StepNumber, Json>();
/** The JSON Schema sent in output_config.format for a step. Static: no business data (it is cached by the API). */
export function wireSchemaFor(step: StepNumber): Json {
  let w = wireCache.get(step);
  if (!w) {
    w = toWireSchema(z.toJSONSchema(STEP_SCHEMAS[step], { io: 'output' }));
    wireCache.set(step, w);
  }
  return w;
}

/** Stored per step in Blobs: the processed output plus notes code added (validated on read). */
export const StoredStep = z.object({
  output: z.unknown(),
  codeNotes: z.array(z.string()).default([]),
  annotations: z.object({
    autoAddedGateIds: z.array(z.string()).optional(),
    downgradedRoleIds: z.array(z.string()).optional(),
    clampedRoleIds: z.array(z.string()).optional(),
  }).default({}),
});
export type StoredStep = z.infer<typeof StoredStep>;

/**
 * The run input written by /api/diagnostic/start, read leniently so it accepts the stored
 * DiagnosticInputRecord (schemas/run.ts: `headcount`, `metroAreaCode` required) and a blank
 * dropdown (null, crew/01 and the D-46 eval case). D-45: owner-written amounts are valid input;
 * D-48: 80–6,000 characters. Extra fields (runId, industry, receivedAt) are ignored.
 */
export const RunInput = z.object({
  description: z.string().min(80).max(6000),
  metroAreaCode: z.string().refine((c) => VALID_AREA_CODES.has(c), 'unknown area code').nullable().default(null),
  headcountHint: z.number().int().min(1).max(500).nullable().optional(),
  headcount: z.number().int().min(1).max(500).nullable().optional(),
}).transform((r) => ({
  description: r.description,
  metroAreaCode: r.metroAreaCode,
  headcountHint: r.headcountHint ?? r.headcount ?? null,
}));
export type RunInput = z.output<typeof RunInput>;
