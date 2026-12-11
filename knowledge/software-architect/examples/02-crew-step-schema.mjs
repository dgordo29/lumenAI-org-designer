// Example 2: one zod schema as the single source of truth for a crew step (Org Designer, step 2).
//
// What it shows and why it's good:
//  1. The zod schema (with business rules zod can express: SOC format, id format, bounds,
//     cross-references) is the ONLY hand-written definition. Types come from z.infer, the
//     JSON Schema comes from z.toJSONSchema (zod 4 native; no zod-to-json-schema package).
//  2. A "wire schema" is derived for Claude's output_config.format by removing keywords the
//     structured-outputs API rejects (numeric/string length bounds, maxItems, minItems > 1;
//     https://platform.claude.com/docs/en/build-with-claude/structured-outputs#json-schema-limitations).
//     The full zod schema still runs on the response, so the bounds are enforced in code.
//  3. Contract checks a test can pin: every object is closed (additionalProperties:false),
//     no unsupported keyword survives, the optional-parameter (<= 24) and union (<= 16) budgets
//     hold, and no property name looks like money (models produce counts, code produces dollars).
//  4. safeParse on a realistic sample passes; samples with an extra money field, a dangling
//     reportsTo, and a capitalised enum value behave as intended.
//
// Run (deps in a scratch dir, never in the repo): node --test 02-crew-step-schema.mjs
// Verified: node --test 02-crew-step-schema.mjs with zod 4.6.7 -> 7 passed, 0 failed (2026-12-11).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as z from 'zod';

// ---------- the single source of truth ----------
const Id = z.string().regex(/^[a-z0-9-]{2,40}$/);
const Soc = z.string().regex(/^\d{2}-\d{4}$/);
// Structured outputs don't guarantee enum capitalisation, so normalise before the enum check.
const StaffedBy = z.preprocess((v) => (typeof v === 'string' ? v.toLowerCase() : v),
  z.enum(['agent', 'human', 'hybrid']));

export const Role = z.strictObject({
  id: Id,
  title: z.string().min(2).max(60),
  staffedBy: StaffedBy,
  socCode: Soc,                       // closest OEWS occupation, used only for the wage lookup
  reportsTo: Id.nullable(),           // null = top of the chart
  taskIds: z.array(Id).min(1).max(15),
  rationale: z.string().max(300),
});

export const OrgDesignerOutput = z.strictObject({
  schemaVersion: z.literal('org-designer/1'),
  roles: z.array(Role).min(1).max(20),
}).superRefine((out, ctx) => {
  const ids = new Set(out.roles.map((r) => r.id));
  if (ids.size !== out.roles.length) ctx.addIssue({ code: 'custom', path: ['roles'], message: 'duplicate role id' });
  out.roles.forEach((r, i) => {
    if (r.reportsTo !== null && !ids.has(r.reportsTo))
      ctx.addIssue({ code: 'custom', path: ['roles', i, 'reportsTo'], message: `unknown role "${r.reportsTo}"` });
  });
  if (out.roles.filter((r) => r.reportsTo === null).length !== 1)
    ctx.addIssue({ code: 'custom', path: ['roles'], message: 'exactly one top-level role' });
});

/** @typedef {z.infer<typeof OrgDesignerOutput>} OrgDesignerOutputT */

// ---------- derived artefacts ----------
export const jsonSchema = z.toJSONSchema(OrgDesignerOutput, { io: 'output' }); // draft 2020-12 by default

const UNSUPPORTED = ['minLength', 'maxLength', 'minimum', 'maximum', 'exclusiveMinimum',
  'exclusiveMaximum', 'multipleOf', 'maxItems', 'oneOf', 'not', '$schema'];

/** Wire schema for output_config.format: same shape, minus keywords the API rejects. */
export function toWireSchema(schema) {
  if (Array.isArray(schema)) return schema.map(toWireSchema);
  if (schema === null || typeof schema !== 'object') return schema;
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (UNSUPPORTED.includes(k)) continue;
    if (k === 'minItems' && v > 1) continue;          // only 0 and 1 are accepted
    out[k] = k === 'properties'
      ? Object.fromEntries(Object.entries(v).map(([p, s]) => [p, toWireSchema(s)]))
      : toWireSchema(v);
  }
  return out;
}
export const wireSchema = toWireSchema(jsonSchema);

function walk(node, visit, path = '#') {
  if (node && typeof node === 'object') {
    visit(node, path);
    for (const [k, v] of Object.entries(node)) walk(v, visit, `${path}/${k}`);
  }
}

// ---------- sample (hypothetical company, D-15 style) ----------
const sample = {
  schemaVersion: 'org-designer/1',
  roles: [
    { id: 'owner', title: 'Owner / Broker', staffedBy: 'human', socCode: '11-9141', reportsTo: null,
      taskIds: ['approve-leases'], rationale: 'Licensed broker signs leases and owns client relationships.' },
    { id: 'leasing-agent', title: 'Leasing inquiry agent', staffedBy: 'agent', socCode: '41-9022', reportsTo: 'owner',
      taskIds: ['answer-inquiries', 'book-showings'], rationale: 'High-volume, rules-based replies with a human approving offers.' },
    { id: 'bookkeeping', title: 'Bookkeeping assistant', staffedBy: 'hybrid', socCode: '43-3031', reportsTo: 'owner',
      taskIds: ['reconcile-rent'], rationale: 'Agent drafts reconciliations; bookkeeper reviews exceptions.' },
  ],
};

// ---------- tests ----------
test('sample passes and is fully typed', () => {
  const r = OrgDesignerOutput.safeParse(sample);
  assert.equal(r.success, true, r.success ? '' : z.prettifyError(r.error));
  assert.equal(r.data.roles[1].staffedBy, 'agent');
});

test('extra money field is rejected (strict object): models never emit dollars', () => {
  const bad = structuredClone(sample);
  bad.roles[1].monthlyCostUsd = 120;
  const r = OrgDesignerOutput.safeParse(bad);
  assert.equal(r.success, false);
  assert.equal(r.error.issues[0].code, 'unrecognized_keys');
  assert.deepEqual(r.error.issues[0].path, ['roles', 1]);
});

test('cross-reference rule: reportsTo must name an existing role', () => {
  const bad = structuredClone(sample);
  bad.roles[2].reportsTo = 'cfo';
  const r = OrgDesignerOutput.safeParse(bad);
  assert.equal(r.success, false);
  assert.deepEqual(r.error.issues.map((i) => i.path), [['roles', 2, 'reportsTo']]);
});

test('enum casing drift ("Agent") is normalised, unknown values still fail', () => {
  const drift = structuredClone(sample);
  drift.roles[1].staffedBy = 'Agent';
  assert.equal(OrgDesignerOutput.safeParse(drift).success, true);
  drift.roles[1].staffedBy = 'robot';
  assert.equal(OrgDesignerOutput.safeParse(drift).success, false);
});

test('JSON Schema is closed and carries the business rules', () => {
  walk(jsonSchema, (n, p) => {
    if (n.type === 'object') assert.equal(n.additionalProperties, false, `${p} must be closed`);
  });
  const role = jsonSchema.properties.roles.items;
  assert.equal(role.properties.socCode.pattern, '^\\d{2}-\\d{4}$');
  assert.deepEqual(role.required.sort(), Object.keys(role.properties).sort()); // all required = stable ordering
});

test('wire schema has no keyword the structured-outputs API rejects', () => {
  walk(wireSchema, (n, p) => {
    for (const k of UNSUPPORTED) assert.ok(!(k in n), `${p} still has ${k}`);
    if ('minItems' in n) assert.ok(n.minItems <= 1, `${p} minItems ${n.minItems}`);
    if (n.type === 'object') assert.equal(n.additionalProperties, false);
  });
  // The full zod schema remains the validator, so bounds dropped from the wire still bite:
  const tooMany = { ...sample, roles: Array.from({ length: 21 }, (_, i) => ({ ...sample.roles[1], id: `r-${i}`, reportsTo: i ? 'r-0' : null })) };
  assert.equal(OrgDesignerOutput.safeParse(tooMany).success, false);
});

test('complexity budgets and no money-like property names', () => {
  let optional = 0; let unions = 0; const names = [];
  walk(wireSchema, (n) => {
    if (n.properties) {
      names.push(...Object.keys(n.properties));
      optional += Object.keys(n.properties).filter((k) => !(n.required ?? []).includes(k)).length;
    }
    if (n.anyOf || Array.isArray(n.type)) unions += 1;
  });
  assert.ok(optional <= 24, `optional params ${optional}`);
  assert.ok(unions <= 16, `union params ${unions}`);
  assert.deepEqual(names.filter((k) => /cost|price|usd|dollar|wage|salary|saving/i.test(k)), []);
  console.log('wire schema:', JSON.stringify(wireSchema));
});
