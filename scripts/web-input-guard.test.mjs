// Tests for scripts/web-input-guard.mjs (Rook W3-01). Run: node --test scripts/web-input-guard.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { webInputGuardPlugin, webInputProblem } from './web-input-guard.mjs';

const root = '/repo';
test('allows browser sources, node_modules and the shared schema files', () => {
  for (const p of ['src/web/home.ts', 'src/web/lib/dom.ts', 'node_modules/@supabase/supabase-js/dist/index.mjs',
    'netlify/functions/_lib/contracts.ts', 'netlify/functions/_lib/schemas/report.ts']) {
    assert.equal(webInputProblem(path.join(root, p), root), null, p);
  }
});
test('refuses system files, env files and server data', () => {
  for (const p of ['/proc/self/environ', '/etc/passwd', '/repo/.env', '/repo/src/web/.env.local', '/repo/data/wages-snapshot.json',
    '/repo/netlify/functions/_lib/auth.ts', '/repo/.netlify/state.json', '/repo-other/x.ts', '/repo/site/x.js']) {
    assert.notEqual(webInputProblem(p, root), null, p);
  }
});
test('esbuild with the plugin fails on /proc/self/environ imported as bytes or text, before reading it', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wig-'));
  try {
    mkdirSync(path.join(dir, 'src/web'), { recursive: true });
    for (const type of ['bytes', 'text']) {
      const entry = path.join(dir, 'src/web', `${type}.ts`);
      writeFileSync(entry, `import e from '/proc/self/environ' with { type: '${type}' };\nconsole.log(e.length);\n`);
      await assert.rejects(build({ absWorkingDir: dir, entryPoints: [entry], bundle: true, write: false, format: 'esm', logLevel: 'silent', plugins: [webInputGuardPlugin(dir)] }), /W3-01/);
    }
    const ok = path.join(dir, 'src/web', 'ok.ts');
    writeFileSync(ok, `export const x = 1;\n`);
    await build({ absWorkingDir: dir, entryPoints: [ok], bundle: true, write: false, format: 'esm', logLevel: 'silent', plugins: [webInputGuardPlugin(dir)] });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
