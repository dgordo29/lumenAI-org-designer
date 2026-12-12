// Tests for scripts/check-function-imports.mjs (D-31). Fixture metafiles, plus one real esbuild run in a temp dir.
// Run: node --test scripts/check-function-imports.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findViolations, findEntries, includedCodeViolations, parseIncludedFiles, findDiskReads, diskReadProblems, main } from './check-function-imports.mjs';

const ROOT = '/repo';
const meta = (...inputs) => ({ inputs: Object.fromEntries(inputs.map(([p, imports = []]) => [p, { imports: imports.map((x) => ({ path: x })) }])) });

test('an import of src/lib/economics.ts fails, with the import chain', () => {
  const v = findViolations(meta(['netlify/functions/a.mts', ['src/lib/economics.ts']], ['src/lib/economics.ts']), ROOT);
  assert.equal(v.length, 1);
  assert.equal(v[0].input, 'src/lib/economics.ts');
  assert.deepEqual(v[0].chain, ['netlify/functions/a.mts', 'src/lib/economics.ts']);
});

test('site/js/app.js fails', () => {
  assert.equal(findViolations(meta(['netlify/functions/a.mts'], ['site/js/app.js']), ROOT).length, 1);
});

test('crew/01-process-archaeologist.md imported as a module fails', () => {
  assert.equal(findViolations(meta(['crew/01-process-archaeologist.md']), ROOT)[0].input, 'crew/01-process-archaeologist.md');
});

test('.claude/ and docs/ inputs fail; paths escaping the repo fail', () => {
  assert.equal(findViolations(meta(['.claude/agents/x.md'], ['docs/x.json'], ['../outside.ts']), ROOT).length, 3);
});

test('data/pricing.json, node_modules/zod and _lib pass; virtual inputs are ignored', () => {
  const v = findViolations(meta(['data/pricing.json'], ['node_modules/zod/index.js'], ['netlify/functions/_lib/http.ts'],
    ['netlify/functions/_generated/agents.server.json'], ['<runtime>']), ROOT);
  assert.deepEqual(v, []);
});

test('absolute input paths are normalised against the root', () => {
  assert.equal(findViolations(meta(['/repo/src/web/app.ts']), ROOT)[0].input, 'src/web/app.ts');
});

test('included_files: text from crew/.claude is fine, a code file from a forbidden root fails', () => {
  const patterns = parseIncludedFiles('[functions]\n  included_files = [\n "crew/**", "data/**",\n ".claude/agents/**",\n]\n');
  assert.deepEqual(patterns, ['crew/**', 'data/**', '.claude/agents/**']);
  const bad = includedCodeViolations(patterns, ['crew/01-x.md', '.claude/agents/theo.md', 'crew/evil.mjs', 'site/app.js']);
  assert.deepEqual(bad, ['crew/evil.mjs']);
});

test('real esbuild run: a function importing src/ fails, one importing _lib and data/ passes', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cfi-'));
  try {
    mkdirSync(path.join(dir, 'netlify/functions/_lib'), { recursive: true });
    mkdirSync(path.join(dir, 'src'), { recursive: true });
    mkdirSync(path.join(dir, 'data'), { recursive: true });
    writeFileSync(path.join(dir, 'data/pricing.json'), '{"version":"x"}');
    writeFileSync(path.join(dir, 'netlify/functions/_lib/ok.ts'), 'import p from "../../../data/pricing.json" with { type: "json" };\nexport const v: string = p.version;\n');
    writeFileSync(path.join(dir, 'netlify/functions/good.mts'), 'import { v } from "./_lib/ok.ts";\nexport default async () => new Response(v);\n');
    writeFileSync(path.join(dir, 'src/helper.ts'), 'export const h = 1;\n');
    writeFileSync(path.join(dir, 'netlify/functions/bad.mts'), 'import { h } from "../../src/helper.ts";\nexport default async () => new Response(String(h));\n');
    assert.deepEqual(findEntries(path.join(dir, 'netlify/functions')).map((f) => path.basename(f)), ['bad.mts', 'good.mts']);
    const lines = [];
    const code = await main(dir, (l) => lines.push(l));
    assert.equal(code, 1);
    assert.ok(lines.some((l) => l.startsWith('FAIL netlify/functions/bad.mts: imports src/helper.ts')), lines.join('\n'));
    assert.ok(lines.some((l) => l.startsWith('ok   netlify/functions/good.mts')), lines.join('\n'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('disk reads: a bundled JSON import needs no included_files; an unshipped fs read fails; unused entries fail', () => {
  const imp = findDiskReads('import p from "../../../data/pricing.json" with { type: "json" };\n// readFileSync("crew/x.md")\n');
  assert.deepEqual(imp.reads, []);
  assert.deepEqual(diskReadProblems([], { 'netlify/functions/a.mts': imp }), []);
  const rd = findDiskReads('import { readFileSync } from "node:fs";\nreadFileSync(new URL("../../crew/01.md", import.meta.url));');
  assert.ok(rd.reads.length > 0 && rd.paths.includes('crew/01.md'));
  assert.equal(diskReadProblems([], { 'netlify/functions/a.mts': rd }).length, 1);
  assert.deepEqual(diskReadProblems(['crew/**'], { 'netlify/functions/a.mts': rd }), []);
  assert.equal(diskReadProblems(['crew/**', 'data/**'], { 'netlify/functions/a.mts': rd }).length, 1); // data/** unused
  const dyn = findDiskReads('import fs from "node:fs"; fs.readFileSync(process.env.X);');
  assert.equal(diskReadProblems(['crew/**'], { 'netlify/functions/b.mts': dyn }).length, 2); // unverifiable + unused
});

test('real run: a function that reads crew/ from disk fails without included_files', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cfi-'));
  try {
    mkdirSync(path.join(dir, 'netlify/functions'), { recursive: true });
    writeFileSync(path.join(dir, 'netlify/functions/r.mts'), 'import { readFileSync } from "node:fs";\nexport default async () => new Response(readFileSync("crew/01.md", "utf8"));\n');
    writeFileSync(path.join(dir, 'netlify.toml'), '[functions]\n  node_bundler = "esbuild"\n');
    const lines = [];
    assert.equal(await main(dir, (l) => lines.push(l)), 1);
    assert.ok(lines.some((l) => /reads crew\/01\.md.*does not ship/.test(l)), lines.join('\n'));
    writeFileSync(path.join(dir, 'netlify.toml'), '[functions]\n  included_files = ["crew/**"]\n');
    assert.equal(await main(dir, () => {}), 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
