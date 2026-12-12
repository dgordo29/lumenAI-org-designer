// 01-validate-crew-schemas.mjs
//
// What it shows: how to check the five crew output schemas (embedded in crew/*.md) BEFORE they
// reach the Claude API, in three passes:
//   1. Extract the ```json block under "## Output JSON schema" from each crew spec.
//   2. Compile it with Ajv (draft 2020-12, strict mode) so it is valid JSON Schema.
//   3. Lint it against the structured-outputs subset documented at
//      https://platform.claude.com/docs/en/build-with-claude/structured-outputs (retrieved 2026-12-11):
//      - every object needs additionalProperties: false
//      - no oneOf / not / numeric (minimum, maximum, multipleOf...) / string (minLength, maxLength)
//        constraints; array minItems only 0 or 1; no other array constraints
//      - enum/const values must be primitives; $ref must be internal; no recursive schemas
//      - anyOf must not sit next to type/properties in the same schema object
//      - string formats only from the supported list; regex without backrefs/lookaround/\b
//      - limits per request: <= 24 optional parameters, <= 16 parameters with union types
//        (anyOf or a type array like ["string","null"])
//   4. Validate one realistic sample output per step (01-bayside-keys-samples.json).
//   5. Check each spec for the round-two decisions: effort `high` (D-20); Sonnet steps with
//      adaptive thinking and the "Think the problem through before you answer." line; a
//      "Bounds checked in code (zod)" section (D-23); retry rules with maxRetries: 0 (D-21, D-27).
// A built-in negative test proves the linter flags a bad schema, so "0 problems" means something.
//
// Why it's good: the API returns a 400 for unsupported schema features, and that would break a
// live diagnostic only after the user has been charged a quota slot. Catching it in CI is free.
// Ajv validation of the response is still needed because the API subset drops constraints
// (bounds like 1–5 readiness scores are enforced in code, as the crew specs say).
//
// Run (Ajv installed in a scratch dir, never in the repo):
//   DEPS_DIR=/path/to/scratch node knowledge/diagnostic-crew-engineer/examples/01-validate-crew-schemas.mjs [repoRoot]
//
// Verified: DEPS_DIR=<scratch>/crew node 01-validate-crew-schemas.mjs → 5/5 schemas compile, 0 API-subset
//   errors, 5/5 samples valid, 5/5 specs pass the round-two checks, negative test caught 8 problems;
//   exit 0. Re-run 2026-12-11 after the D-20/D-21/D-23 crew updates (Node 22.23.5, ajv 8.20.0). The
//   spec check was also run on the pre-update 02-org-designer.md and reported all 5 problems.
//   Re-run 2026-12-12 after round three (steps 1 and 4 at schema v2, publishesPublicContent,
//   public_content gate; samples updated): 5/5 compile, 0 API-subset errors, 5/5 samples valid.

import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = process.argv[2] ?? path.resolve(here, '../../..');
const require = createRequire(process.env.DEPS_DIR ? path.join(process.env.DEPS_DIR, 'noop.js') : import.meta.url);
const Ajv2020 = require('ajv/dist/2020').default;

// ---------- 1. extract ----------
export function extractSchema(markdown) {
  const m = markdown.match(/## Output JSON schema\s*```json\s*([\s\S]*?)```/);
  if (!m) throw new Error('No "## Output JSON schema" json block found');
  return JSON.parse(m[1]);
}

// ---------- 3. structured-outputs subset lint ----------
const UNSUPPORTED = ['oneOf', 'not', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum',
  'multipleOf', 'minLength', 'maxLength', 'maxItems', 'uniqueItems', 'contains', 'minContains',
  'maxContains'];
// Not in the doc's supported list; flag as warnings so a human checks them.
const UNLISTED = ['patternProperties', 'propertyNames', 'if', 'then', 'else', 'dependentRequired',
  'dependentSchemas', 'unevaluatedProperties', 'unevaluatedItems', 'minProperties', 'maxProperties',
  'prefixItems'];
const FORMATS = new Set(['date-time', 'time', 'date', 'duration', 'email', 'hostname', 'uri', 'ipv4', 'ipv6', 'uuid']);

export function lintStructuredOutputs(root) {
  const errors = [], warnings = [];
  let optionalParams = 0, unionParams = 0;
  const refStack = [];

  const resolveRef = (ref) => {
    if (!ref.startsWith('#/')) return undefined;
    return ref.slice(2).split('/').reduce((n, k) => n?.[k.replace(/~1/g, '/').replace(/~0/g, '~')], root);
  };

  function walk(s, at) {
    if (typeof s !== 'object' || s === null) return;
    for (const k of UNSUPPORTED) if (k in s) errors.push(`${at}: unsupported keyword "${k}"`);
    for (const k of UNLISTED) if (k in s) warnings.push(`${at}: keyword "${k}" is not in the documented supported list`);
    if ('minItems' in s && ![0, 1].includes(s.minItems)) errors.push(`${at}: minItems ${s.minItems} (only 0 or 1 supported)`);
    if ('format' in s && !FORMATS.has(s.format)) errors.push(`${at}: unsupported string format "${s.format}"`);
    if ('pattern' in s && /\\[1-9]|\(\?[=!<]|\\[bB]/.test(s.pattern)) errors.push(`${at}: regex uses backreference/lookaround/word boundary`);
    for (const key of ['enum', 'const']) {
      if (key in s) {
        const vals = key === 'enum' ? s.enum : [s.const];
        if (vals.some((v) => v !== null && typeof v === 'object')) errors.push(`${at}: ${key} contains a complex value`);
      }
    }
    if ('anyOf' in s && ('type' in s || 'properties' in s)) errors.push(`${at}: anyOf next to type/properties in the same object`);
    const isObject = s.type === 'object' || (Array.isArray(s.type) && s.type.includes('object')) || 'properties' in s;
    if (isObject && s.additionalProperties !== false) errors.push(`${at}: object without additionalProperties: false`);
    if ('$ref' in s) {
      if (!s.$ref.startsWith('#')) errors.push(`${at}: external $ref ${s.$ref}`);
      else if (refStack.includes(s.$ref)) errors.push(`${at}: recursive $ref ${s.$ref}`);
      else { refStack.push(s.$ref); walk(resolveRef(s.$ref), `${at}->${s.$ref}`); refStack.pop(); }
    }
    if (s.properties) {
      const req = new Set(s.required ?? []);
      for (const [name, sub] of Object.entries(s.properties)) {
        if (!req.has(name)) optionalParams++;
        if (Array.isArray(sub.type) || 'anyOf' in sub) unionParams++;
        walk(sub, `${at}.${name}`);
      }
    }
    if (s.items) walk(s.items, `${at}[]`);
    for (const k of ['anyOf', 'allOf']) (s[k] ?? []).forEach((sub, i) => walk(sub, `${at}.${k}[${i}]`));
    if (typeof s.additionalProperties === 'object') walk(s.additionalProperties, `${at}.additionalProperties`);
    // $defs are walked only through $ref (that is how they reach the grammar).
  }
  walk(root, '#');
  if (optionalParams > 24) errors.push(`optional parameters ${optionalParams} > 24`);
  if (unionParams > 16) errors.push(`union-type parameters ${unionParams} > 16`);
  return { errors, warnings, optionalParams, unionParams };
}

// ---------- spec checks for round-two decisions (D-20, D-21/D-27, D-23) ----------
export function checkRoundTwoSpec(md) {
  const problems = [];
  const fm = md.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
  if (!/^effort: high$/m.test(fm)) problems.push('effort is not high (D-20)');
  if (/^model: claude-sonnet/m.test(fm)) {
    if (!/^thinking: adaptive$/m.test(fm)) problems.push('Sonnet step without adaptive thinking (D-20)');
    const prompt = md.match(/## System prompt\s*```\s*([\s\S]*?)```/)?.[1] ?? '';
    if (!prompt.trimEnd().endsWith('Think the problem through before you answer.')) problems.push('Sonnet prompt does not end with the think line (D-20)');
  }
  if (!/^## Bounds checked in code \(zod\)/m.test(md)) problems.push('no "Bounds checked in code (zod)" section (D-23)');
  if (!/^## Retries/m.test(md) || !/maxRetries: 0/.test(md) || !/2 retries/.test(md)) problems.push('no retry rules (D-21, D-27)');
  return problems;
}

// ---------- run ----------
function main() {
  const crewDir = path.join(repoRoot, 'crew');
  const samples = JSON.parse(readFileSync(path.join(here, '01-bayside-keys-samples.json'), 'utf8'));
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  let failures = 0;

  for (const file of readdirSync(crewDir).filter((f) => f.endsWith('.md')).sort()) {
    const step = file.replace(/\.md$/, '');
    const md = readFileSync(path.join(crewDir, file), 'utf8');
    const schema = extractSchema(md);
    const specProblems = checkRoundTwoSpec(md);
    if (specProblems.length) { console.log(`FAIL ${step}: spec: ${specProblems.join('; ')}`); failures++; }
    let validate;
    try { validate = ajv.compile(schema); } catch (e) { console.log(`FAIL ${step}: Ajv compile: ${e.message}`); failures++; continue; }
    const lint = lintStructuredOutputs(schema);
    const sample = samples[step];
    const ok = sample ? validate(sample) : false;
    console.log(`${lint.errors.length ? 'FAIL' : 'ok  '} ${step}: compiles; API-subset errors=${lint.errors.length} warnings=${lint.warnings.length} ` +
      `optional=${lint.optionalParams}/24 unions=${lint.unionParams}/16; sample ${ok ? 'valid' : 'INVALID'}`);
    lint.errors.forEach((e) => console.log('     error:', e));
    lint.warnings.forEach((w) => console.log('     warn: ', w));
    if (!ok) console.log('     sample errors:', JSON.stringify(validate.errors ?? 'missing sample'));
    if (lint.errors.length || !ok) failures++;
  }

  // Negative test: a schema the API would reject must produce errors.
  const bad = {
    type: 'object', required: ['score'],
    properties: {
      score: { type: 'integer', minimum: 1, maximum: 5 },
      kind: { oneOf: [{ type: 'string' }, { type: 'null' }] },
      tags: { type: 'array', items: { type: 'string' }, minItems: 2 },
      meta: { type: 'object', properties: { a: { type: 'string', maxLength: 10 } } },
      code: { type: 'string', pattern: '^(\\d)\\1$' },
    },
  };
  const badLint = lintStructuredOutputs(bad);
  console.log(`negative test: ${badLint.errors.length} problems caught`);
  badLint.errors.forEach((e) => console.log('     ', e));
  if (badLint.errors.length < 6) { console.log('FAIL negative test: linter missed problems'); failures++; }

  console.log(failures ? `\n${failures} failure(s)` : '\nall checks passed');
  process.exitCode = failures ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
