// Library half of scripts/apply-economics.mjs (kept separate so tests can call it).
// Node 22 runs the .ts modules directly (type stripping).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { buildLiveReportEconomics } from '../netlify/functions/_lib/diagnostic/report-economics.ts';
import { createWageLookup } from '../netlify/functions/_lib/wages.ts';

/** report -> the `economics` section. Pass { snapshot, pricing } to use fixtures instead of the files in data/. */
export async function buildReportEconomics(report, root, { snapshot, pricing } = {}) {
  const inputs = report.economicsInputs;
  if (!inputs?.areaCode || !Array.isArray(inputs.roles) || !Array.isArray(inputs.step5?.roleEstimates)) {
    throw new Error('report.economicsInputs needs areaCode, roles[] and step5.roleEstimates[]');
  }
  const snap = snapshot ?? JSON.parse(await readFile(path.join(root, 'data/wages-snapshot.json'), 'utf8'));
  const price = pricing ?? JSON.parse(await readFile(path.join(root, 'data/pricing.json'), 'utf8'));
  // One code path with the live report (D-31): the same function the Netlify function calls.
  return buildLiveReportEconomics(inputs, createWageLookup(snap), price);
}
