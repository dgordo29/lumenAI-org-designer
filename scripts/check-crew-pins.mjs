#!/usr/bin/env node
// Build check (D-33, D-10, D-20): crew/*.md frontmatter must agree with the pins in
// netlify/functions/_lib/crew/config.ts, and every pinned model must be priced in data/pricing.json.
// The pins win at runtime (crew specs are console-editable text); this check stops the two from
// drifting silently. Exit 1 on any mismatch. Owner: software-architect.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { CREW_STEPS, assertPinsPriced } from '../netlify/functions/_lib/crew/config.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function frontmatter(md) {
  const m = md.match(/^---\n([\s\S]*?)\n---/);
  if (!m) throw new Error('no frontmatter');
  return parse(m[1], { schema: 'core' }) ?? {};
}

/** Returns a list of problems (empty = ok). */
export function comparePin(pin, fm) {
  const want = { name: pin.name, step: pin.step, model: pin.model, effort: pin.effort,
    thinking: pin.thinking ?? null, max_tokens: pin.maxTokens,
    ...(pin.assessmentMaxTokens !== undefined ? { max_tokens_assessment: pin.assessmentMaxTokens } : {}),
    ...(pin.planMaxTokens !== undefined ? { max_tokens_plan: pin.planMaxTokens } : {}) };
  const out = [];
  for (const [k, v] of Object.entries(want)) {
    const got = k === 'thinking' ? (fm[k] ?? null) : fm[k];
    if (got !== v) out.push(`${pin.specFile}: ${k} is ${JSON.stringify(got)}, pin is ${JSON.stringify(v)}`);
  }
  if (/fable|mythos/i.test(String(fm.model ?? ''))) out.push(`${pin.specFile}: forbidden model alias (D-10)`);
  return out;
}

export async function main(rootDir = root) {
  const problems = [];
  const pricing = JSON.parse(await readFile(path.join(rootDir, 'data/pricing.json'), 'utf8'));
  try { assertPinsPriced(pricing.models); } catch (e) { problems.push(String(e instanceof Error ? e.message : e)); }
  for (const pin of Object.values(CREW_STEPS)) {
    try {
      problems.push(...comparePin(pin, frontmatter(await readFile(path.join(rootDir, 'crew', pin.specFile), 'utf8'))));
    } catch (e) { problems.push(`${pin.specFile}: ${e instanceof Error ? e.message : e}`); }
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = await main();
  if (problems.length) { for (const p of problems) console.error(`check-crew-pins: ${p}`); process.exit(1); }
  console.log(`check-crew-pins: ${Object.keys(CREW_STEPS).length} crew specs match the pins`);
}
