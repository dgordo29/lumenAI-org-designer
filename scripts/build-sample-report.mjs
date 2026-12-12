#!/usr/bin/env node
// Regenerate site/sample/report.json, the public Bayside Keys sample (D-15, D-48). No API call.
//
// 1. Replays the recorded crew outputs in tests/fixtures/claude/bayside-keys.json through the REAL
//    runStep (prompts, stop_reason checks, zod, output guard, cross-step rules) with an offline
//    client (netlify/functions/_lib/crew/replay.ts).
// 2. Builds economicsInputs and fills `economics` with the bls-data-engineer's
//    scripts/apply-economics-lib.mjs (economics.ts + wages.ts + data/wages-snapshot.json +
//    data/pricing.json). Wages without a verified snapshot value stay "pending": nothing invented.
// 3. Assembles and validates the Report (netlify/functions/_lib/crew/assemble.ts, schemas/report.ts).
//
// Provenance: the recorded outputs are hand-written by the team, not a live Claude run; the report
// says so in its scope-summary disclaimers. Re-run when crew specs, the fixture, the wage snapshot,
// pricing or the connector catalog change.
// Usage: node scripts/build-sample-report.mjs [--check]   (--check: exit 1 if the file is stale)
// Owner: diagnostic-crew-engineer (economics section: bls-data-engineer).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest } from './build-crew-manifest.mjs';
import { buildReportEconomics } from './apply-economics-lib.mjs';
import { replayRun } from '../netlify/functions/_lib/crew/replay.ts';
import { parseCatalog, parsePlaceHints } from '../netlify/functions/_lib/crew/catalog.ts';
import { specPromptsFromManifest } from '../netlify/functions/_lib/crew/prompts.ts';
import { assembleReport, buildEconomicsInputs, reportAreaCode } from '../netlify/functions/_lib/crew/assemble.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'site/sample/report.json');
const readJson = async (p) => JSON.parse(await readFile(path.join(root, p), 'utf8'));

export const SAMPLE_PROVENANCE =
  'The crew outputs behind this sample were written by the LumenAI team to show the report format; they are not from a live AI run.';

/** Static data for offline runs: catalog, place hints, the 44 occupations, model allow-list. */
export async function loadStaticData(rootDir = root) {
  const read = async (p) => JSON.parse(await readFile(path.join(rootDir, p), 'utf8'));
  const pricing = await read('data/pricing.json');
  const occ = await read('data/occupations.json'); // server-side list, the same one wages.ts occupations() serves
  const connectors = await read('data/connectors.json');
  const review = pricing.assumptions?.defaultReviewMinutes;
  return {
    data: {
      catalog: parseCatalog(connectors),
      placeHints: parsePlaceHints(await read('data/place-hints.json')),
      occupations: occ.occupations.map((o) => ({ soc: o.soc, title: o.title })),
      pricingModels: Object.keys(pricing.models),
      defaultReviewMinutes: review ? (review.low + review.high) / 2 : 3,
    },
    pricing,
    connectorsVersion: connectors.version ?? null,
  };
}

export async function buildSampleReport(rootDir = root) {
  const fixture = JSON.parse(await readFile(path.join(rootDir, 'tests/fixtures/claude/bayside-keys.json'), 'utf8'));
  const { data, connectorsVersion } = await loadStaticData(rootDir);
  const prompts = specPromptsFromManifest(await buildManifest(rootDir));
  const { results } = await replayRun({ runId: 'sample-bayside-keys', input: fixture.input, outputs: fixture.steps, deps: { prompts, data } });
  const steps = {};
  for (const n of [1, 2, 3, 4, 5]) {
    const r = results[n];
    if (!r) throw new Error(`sample replay stopped before step ${n}`);
    steps[n] = { output: r.output, codeNotes: r.codeNotes, annotations: r.annotations };
  }
  const areaCode = reportAreaCode(steps, fixture.input);
  const economicsInputs = buildEconomicsInputs(steps, areaCode, data.catalog);
  const economics = await buildReportEconomics({ economicsInputs }, rootDir);
  return assembleReport({
    kind: 'sample',
    runId: null,
    // Deterministic: the sample changes only when its inputs do. The snapshot may record a plain date;
    // the report's own generatedAt is a date-time.
    generatedAt: /^\d{4}-\d{2}-\d{2}$/.test(economics.wageSnapshot.generatedAt) ? `${economics.wageSnapshot.generatedAt}T00:00:00Z` : economics.wageSnapshot.generatedAt,
    hypothetical: true,
    input: { description: fixture.input.description, metroAreaCode: fixture.input.metroAreaCode, headcountHint: fixture.input.headcountHint },
    steps,
    economics,
    economicsInputs,
    catalog: data.catalog,
    occupations: data.occupations,
    connectorsVersion,
    extraDisclaimers: [SAMPLE_PROVENANCE],
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = JSON.stringify(await buildSampleReport(), null, 2) + '\n';
  if (process.argv.includes('--check')) {
    const current = await readFile(out, 'utf8').catch(() => '');
    if (current !== text) { console.error('site/sample/report.json is stale: run npm run sample:refresh'); process.exit(1); }
    console.log('site/sample/report.json is up to date');
  } else {
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, text);
    console.log(`wrote ${path.relative(root, out)}`);
  }
}
