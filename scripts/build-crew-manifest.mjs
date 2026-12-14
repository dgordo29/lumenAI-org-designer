#!/usr/bin/env node
// Build netlify/functions/_generated/crew-prompts.json from crew/*.md (D-31, D-33).
// Crew specs are console-editable Markdown, so functions get them only as TEXT through this
// manifest: the "## System prompt" block of each spec, with a sha256 (and step 1's "## Assessment prompt", D-49, and step 4's "## Plan prompt", D-51). Model, effort, max_tokens
// and thinking are NOT copied: the pins in netlify/functions/_lib/crew/config.ts win.
// Fails (exit 1) if a spec has no system prompt block or names a crew persona (D-30).
// Usage: node scripts/build-crew-manifest.mjs [--check]   (--check: exit 1 if the file is stale)
// Owner: diagnostic-crew-engineer.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'netlify/functions/_generated/crew-prompts.json');
const SPECS = ['01-process-archaeologist.md', '02-org-designer.md', '03-connector-architect.md', '04-approval-officer.md', '05-unit-economist.md'];
const PERSONAS = ['Margo', 'Felix', 'Bridget', 'Grace', 'Penny'];

export function extractSystemPrompt(markdown, heading = 'System prompt') {
  const m = markdown.match(new RegExp(`^## ${heading}\\s*\\n(?:[^\\n]*\\n)*?\`\`\`[a-z]*\\n([\\s\\S]*?)\\n\`\`\``, 'm'));
  if (!m || !m[1]) throw new Error(`no "## ${heading}" code block`);
  return m[1].trim();
}

export async function buildManifest(rootDir = root) {
  const steps = {};
  for (const [i, file] of SPECS.entries()) {
    const md = await readFile(path.join(rootDir, 'crew', file), 'utf8');
    const systemPrompt = extractSystemPrompt(md);
    for (const p of PERSONAS) if (new RegExp(`\\b${p}\\b`).test(systemPrompt)) throw new Error(`${file}: persona name "${p}" in the system prompt (D-30)`);
    steps[i + 1] = { specFile: file, systemPrompt, sha256: createHash('sha256').update(systemPrompt).digest('hex') };
    if (i === 0) { // step 1 runs as two calls (D-49): its second prompt is the "## Assessment prompt" block
      const assessmentPrompt = extractSystemPrompt(md, 'Assessment prompt');
      for (const p of PERSONAS) if (new RegExp(`\\b${p}\\b`).test(assessmentPrompt)) throw new Error(`${file}: persona name "${p}" in the assessment prompt (D-30)`);
      Object.assign(steps[1], { assessmentPrompt, assessmentSha256: createHash('sha256').update(assessmentPrompt).digest('hex') });
    }
    if (i === 3) { // step 4 runs as two calls (D-51): its second prompt is the "## Plan prompt" block
      const planPrompt = extractSystemPrompt(md, 'Plan prompt');
      for (const p of PERSONAS) if (new RegExp(`\\b${p}\\b`).test(planPrompt)) throw new Error(`${file}: persona name "${p}" in the plan prompt (D-30)`);
      Object.assign(steps[4], { planPrompt, planSha256: createHash('sha256').update(planPrompt).digest('hex') });
    }
  }
  return { schemaVersion: '1', generatedFrom: 'crew/*.md "## System prompt" blocks (scripts/build-crew-manifest.mjs)', steps };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = JSON.stringify(await buildManifest(), null, 2) + '\n';
  if (process.argv.includes('--check')) {
    const current = await readFile(out, 'utf8').catch(() => '');
    if (current !== text) { console.error('crew-prompts.json is stale: run node scripts/build-crew-manifest.mjs'); process.exit(1); }
    console.log('crew-prompts.json is up to date');
  } else {
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, text);
    console.log(`wrote ${path.relative(root, out)}`);
  }
}
