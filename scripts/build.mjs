#!/usr/bin/env node
// `npm run build`: everything the Netlify deploy needs, in order (D-34: no tests, no console-editable code
// is executed; every script here lives in deny-listed scripts/). Netlify runs `npm run typecheck && npm run build`.
// Optional steps whose script doesn't exist yet are skipped with a notice; required steps must exist.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const steps = [
  { name: 'agent manifest (doc 05)', script: 'scripts/build-agents-manifest.mjs' }, // also run by `npm run typecheck`: _lib imports _generated/*.json
  { name: 'crew prompt manifest (D-33)', script: 'scripts/build-crew-manifest.mjs' }, // also run by `npm run typecheck`: diagnostic deps import _generated/crew-prompts.json
  { name: 'crew pins (D-33)', script: 'scripts/check-crew-pins.mjs' },
  { name: 'function imports (D-31)', script: 'scripts/check-function-imports.mjs' },
  { name: 'web bundle', script: 'scripts/build-web.mjs' },
  { name: 'service-worker stamp (D-26)', script: 'scripts/stamp-sw.mjs', optional: true },
];

for (const s of steps) {
  if (!existsSync(path.join(root, s.script))) {
    if (s.optional) { console.log(`build: skip ${s.name}: ${s.script} not present yet`); continue; }
    console.error(`build: missing required ${s.script}`); process.exit(1);
  }
  console.log(`build: ${s.name}`);
  const r = spawnSync(process.execPath, [s.script], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) { console.error(`build: ${s.name} failed`); process.exit(r.status ?? 1); }
}
console.log('build: done');
