#!/usr/bin/env node
// Fill the economics section of a report JSON (the Bayside Keys sample, site/sample/report.json)
// from its step-5 workload + data/wages-snapshot.json + data/pricing.json. Code does all the
// money math (D-31); re-run after a wage refresh: `npm run sample:refresh`.
// Usage: node scripts/apply-economics.mjs [path/to/report.json] [--check]
//   --check  exit 1 if the file would change (guard that the sample matches the snapshot)
//
// Reads  report.economicsInputs = {
//   areaCode: "0033100",
//   step5: { roleEstimates: [ ...crew step-5 roleEstimates ] },
//   roles: [ { roleId, soc, approverSoc?, tasks: [{occurrencesPerMonth, minutesPerOccurrence}], platformMonthly?: {low, high} | null } ]
// }
// Writes report.economics = { schemaVersion, pricingVersion, areaCode, wageSnapshot, roles: RoleEconomics[], disclaimers }
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReportEconomics } from './apply-economics-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const check = args.includes('--check');
const file = path.resolve(args.find((a) => !a.startsWith('--')) ?? path.join(root, 'site/sample/report.json'));

const original = await readFile(file, 'utf8');
const report = JSON.parse(original);
const next = { ...report, economics: await buildReportEconomics(report, root) };
const text = JSON.stringify(next, null, 2) + '\n';
if (check) {
  const same = text === original;
  console.log(same ? 'economics section is up to date' : 'economics section is out of date: run node scripts/apply-economics.mjs');
  process.exit(same ? 0 : 1);
}
await writeFile(file, text);
console.log(`economics written to ${file}: ${next.economics.roles.length} roles`);
