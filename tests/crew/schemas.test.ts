// Crew step schemas (D-23): fixtures validate, bounds are enforced by zod, the wire schema sent to
// the API has no bound keywords and stays in lockstep with the "## Output JSON schema" block of each
// crew spec, and no schema has a currency field.
import { describe, expect, test } from 'vitest';
import {
  BOUND_KEYWORDS, RunInput, STEP_NUMBERS, STEP_SCHEMAS, toWireSchema, wireSchemaFor, type StepNumber,
} from '../../netlify/functions/_lib/crew/schemas.ts';
import { CREW_STEPS } from '../../netlify/functions/_lib/crew/config.ts';
import { bayside, readText } from './helpers.ts';

const specSchema = (step: StepNumber) => {
  const md = readText(`crew/${CREW_STEPS[step].specFile}`);
  const m = md.match(/## Output JSON schema\s*```json\s*([\s\S]*?)```/);
  if (!m?.[1]) throw new Error(`no schema in ${CREW_STEPS[step].specFile}`);
  return JSON.parse(m[1]);
};

type J = any;
/** Structural normal form: resolves $ref, turns type arrays and anyOf-with-null into one shape, drops descriptions. */
function normal(s: J, root: J): J {
  if (s.$ref) return normal(s.$ref.slice(2).split('/').reduce((n: J, k: string) => n[k], root), root);
  if (s.anyOf) {
    const parts = s.anyOf.map((x: J) => normal(x, root));
    const nonNull = parts.filter((p: J) => p.type !== 'null');
    if (nonNull.length === 1) return { ...nonNull[0], nullable: true, ...(nonNull[0].enum ? { enum: [...nonNull[0].enum].sort() } : {}) };
    return { anyOf: parts };
  }
  const out: J = {};
  let type = s.type;
  if (Array.isArray(type)) { out.nullable = type.includes('null'); type = type.find((t: string) => t !== 'null'); }
  out.type = type;
  if (s.enum) out.enum = s.enum.filter((v: unknown) => v !== null).sort();
  if (s.enum?.includes(null)) out.nullable = true;
  if (s.properties) {
    out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, normal(v, root)]));
    out.required = [...(s.required ?? [])].sort();
    out.additionalProperties = s.additionalProperties;
  }
  if (s.items) out.items = normal(s.items, root);
  if (!out.nullable) delete out.nullable;
  return out;
}

function keys(s: unknown, acc = new Set<string>()): Set<string> {
  if (Array.isArray(s)) s.forEach((x) => keys(x, acc));
  else if (s && typeof s === 'object') for (const [k, v] of Object.entries(s)) { acc.add(k); keys(v, acc); }
  return acc;
}
function propertyNames(s: unknown, acc: string[] = []): string[] {
  if (Array.isArray(s)) s.forEach((x) => propertyNames(x, acc));
  else if (s && typeof s === 'object') {
    const o = s as Record<string, unknown>;
    if (o.properties && typeof o.properties === 'object') acc.push(...Object.keys(o.properties));
    Object.values(o).forEach((v) => propertyNames(v, acc));
  }
  return acc;
}

describe.each(STEP_NUMBERS)('step %i schema', (step) => {
  test('the recorded Bayside Keys output validates', () => {
    expect(STEP_SCHEMAS[step].safeParse(bayside().steps[String(step)]).success).toBe(true);
  });

  test('wire schema has no bound keywords (D-23) and every object is closed', () => {
    const wire = wireSchemaFor(step);
    const found = keys(wire);
    for (const k of BOUND_KEYWORDS) expect(found.has(k), k).toBe(false);
    expect(found.has('$schema')).toBe(false);
    const walk = (s: any): void => {
      if (Array.isArray(s)) return s.forEach(walk);
      if (!s || typeof s !== 'object') return;
      if (s.type === 'object' || s.properties) {
        expect(s.additionalProperties).toBe(false);
        expect([...(s.required ?? [])].sort()).toEqual(Object.keys(s.properties ?? {}).sort()); // 0 optional params
      }
      Object.values(s).forEach(walk);
    };
    walk(wire);
  });

  test('wire schema matches the crew spec structurally (lockstep)', () => {
    const spec = specSchema(step);
    expect(normal(wireSchemaFor(step), wireSchemaFor(step))).toEqual(normal(spec, spec));
  });

  test('no currency-named property anywhere (crew rule)', () => {
    // errorCost is the readiness rubric's 1–5 "how cheap is a mistake" score (doc 01 §4), not money.
    const ALLOWED = new Set(['errorCost']);
    for (const name of propertyNames(wireSchemaFor(step))) if (!ALLOWED.has(name)) expect(name).not.toMatch(/cost|price|usd|salary|wage|dollar/i);
  });
});

describe('bounds live in zod only', () => {
  const s1 = () => structuredClone(bayside().steps['1']) as any;

  test('readiness score outside 1–5 fails', () => {
    const o = s1(); o.processes[0].tasks[0].readiness.volume = 6;
    expect(STEP_SCHEMAS[1].safeParse(o).success).toBe(false);
  });
  test('minutesPerOccurrence 0 or above 480 fails', () => {
    const a = s1(); a.processes[0].tasks[0].minutesPerOccurrence = 0;
    const b = s1(); b.processes[0].tasks[0].minutesPerOccurrence = 481;
    expect(STEP_SCHEMAS[1].safeParse(a).success).toBe(false);
    expect(STEP_SCHEMAS[1].safeParse(b).success).toBe(false);
  });
  test('more than 40 tasks fails', () => {
    const o = s1(); const t = o.processes[0].tasks[0];
    o.processes[0].tasks = Array.from({ length: 41 }, (_, i) => ({ ...t, id: `T${i + 1}` }));
    expect(STEP_SCHEMAS[1].safeParse(o).success).toBe(false);
  });
  test('more than 12 roles fails', () => {
    const o = structuredClone(bayside().steps['2']) as any; const r = o.roles[0];
    o.roles = Array.from({ length: 13 }, (_, i) => ({ ...r, id: `R${i + 1}` }));
    expect(STEP_SCHEMAS[2].safeParse(o).success).toBe(false);
  });
  test('more than 6 connectors per role fails', () => {
    const o = structuredClone(bayside().steps['3']) as any; const c = o.roleConnectors[0].connectors[0];
    o.roleConnectors[0].connectors = Array(7).fill(c);
    expect(STEP_SCHEMAS[3].safeParse(o).success).toBe(false);
  });
  test('review minutes above 120 and more than 3 risks per role fail', () => {
    const a = structuredClone(bayside().steps['4']) as any; a.gates[0].reviewMinutesPerOccurrence = 121;
    const b = structuredClone(bayside().steps['4']) as any; const r = b.roleRisks[0]; b.roleRisks.push(r, r, r);
    expect(STEP_SCHEMAS[4].safeParse(a).success).toBe(false);
    expect(STEP_SCHEMAS[4].safeParse(b).success).toBe(false);
  });
  test('step 5: low ≤ expected ≤ high and token caps', () => {
    const a = structuredClone(bayside().steps['5']) as any; a.roleEstimates[0].agentTasksPerMonth = { low: 500, expected: 400, high: 600 };
    const b = structuredClone(bayside().steps['5']) as any; b.roleEstimates[0].outputTokensPerTask.high = 32_001;
    expect(STEP_SCHEMAS[5].safeParse(a).success).toBe(false);
    expect(STEP_SCHEMAS[5].safeParse(b).success).toBe(false);
  });
});

test('toWireSchema strips bounds and minItems above 1, keeps minItems 0/1', () => {
  const w = toWireSchema({ $schema: 'x', type: 'array', minItems: 2, maxItems: 3, items: { type: 'integer', minimum: 1, maximum: 5, exclusiveMinimum: 0 } });
  expect(w).toEqual({ type: 'array', items: { type: 'integer' } });
  expect(toWireSchema({ type: 'array', minItems: 1 })).toEqual({ type: 'array', minItems: 1 });
});

test('run input: owner-written dollar amounts are valid input (D-45); 80–6,000 characters (D-48)', () => {
  const ok = RunInput.safeParse({ description: 'Repairs over $500 need my approval. We manage about 600 units on AppFolio in Delray Beach, FL.', metroAreaCode: null });
  expect(ok.success).toBe(true);
  expect(RunInput.safeParse({ description: 'property mgmt delray 14 ppl', metroAreaCode: null }).success).toBe(false);
  expect(RunInput.safeParse({ description: 'x'.repeat(6001), metroAreaCode: null }).success).toBe(false);
  // The stored DiagnosticInputRecord shape (headcount, required area) is accepted too.
  const rec = RunInput.parse({ schemaVersion: 'run-input/1', description: 'y'.repeat(100), metroAreaCode: '1200000', headcount: 9, industry: 'HVAC' });
  expect(rec).toEqual({ description: 'y'.repeat(100), metroAreaCode: '1200000', headcountHint: 9 });
});

describe('occupations source (data/occupations.json via wages.ts)', () => {
  test('the crew SOC check uses exactly the covered SOCs', async () => {
    const { isCoveredSoc, occupations } = await import('../../netlify/functions/_lib/wages.ts');
    const { staticData } = await import('./helpers.ts');
    const list = staticData().occupations;
    expect(list).toHaveLength(44);
    expect(list.map((o) => o.soc)).toEqual(occupations().map((o) => o.soc));
    for (const o of list) expect(isCoveredSoc(o.soc)).toBe(true);
  });
});
