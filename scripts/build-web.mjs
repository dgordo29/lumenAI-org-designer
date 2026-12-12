#!/usr/bin/env node
// Browser bundle (owner: software-architect). esbuild bundles each top-level src/web/*.ts into
// site/assets/js/<name>.js (ES modules: <script type="module" src="/assets/js/<name>.js">).
// Shared code goes in src/web/lib/ (not an entry); code shared by several entries is split into
// site/assets/js/chunks/<name>-<hash>.js. Entry names are NOT content-hashed: pages reference fixed URLs,
// Netlify serves static files with must-revalidate + ETag by default, and scripts/stamp-sw.mjs versions
// the service-worker cache from the file bytes (D-26). site/assets/js/ is build output (gitignored).
// Usage: node scripts/build-web.mjs [--dev]   (--dev: sourcemaps, no minify)
import { build } from 'esbuild';
import { existsSync, readdirSync, rmSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { webInputGuardPlugin, webInputProblem } from './web-input-guard.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'src/web');
const outDir = path.join(root, 'site/assets/js');
const dev = process.argv.includes('--dev');

const entries = existsSync(srcDir)
  ? readdirSync(srcDir).filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts') && !f.endsWith('.test.ts')).map((f) => path.join(srcDir, f)).sort()
  : [];

rmSync(outDir, { recursive: true, force: true });
if (!entries.length) {
  console.log('build-web: no entry points in src/web/ yet; nothing to bundle.');
  process.exit(0);
}

const result = await build({
  absWorkingDir: root,
  entryPoints: entries,
  outdir: outDir,
  entryNames: '[name]',
  chunkNames: 'chunks/[name]-[hash]',
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022', 'safari16'],
  minify: !dev,
  sourcemap: dev ? 'linked' : false,
  legalComments: 'none',
  metafile: true,
  define: { 'process.env.NODE_ENV': JSON.stringify(dev ? 'development' : 'production') },
  logLevel: 'warning',
  // W3-01: refuse to read anything outside src/web/, node_modules/ and the shared schemas (e.g. /proc/self/environ).
  plugins: [webInputGuardPlugin(root)],
});

// Defence in depth (D-31, D-41): browser bundles must never pull in server code or secret-shaped strings.
const problems = [];
for (const input of Object.keys(result.metafile.inputs)) {
  const why = webInputProblem(path.resolve(root, input), root);
  if (why) problems.push(`input outside the browser allow-list: ${why}`);
  if (input.startsWith('netlify/functions/') && !input.endsWith('/contracts.ts') && !input.includes('/schemas/')) problems.push(`server code in browser bundle: ${input}`);
  if (input.startsWith('data/')) problems.push(`server data in browser bundle (D-36): ${input}`);
}
const walk = (d) => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
for (const file of walk(outDir)) {
  const text = readFileSync(file, 'utf8');
  if (/sb_secret_[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{16,}|github_pat_[A-Za-z0-9_]{16,}/.test(text)) problems.push(`secret-shaped string in ${path.relative(root, file)}`);
}
if (problems.length) {
  for (const p of problems) console.error(`build-web: ${p}`);
  process.exit(1);
}
const outs = Object.entries(result.metafile.outputs).filter(([f]) => !f.endsWith('.map'));
for (const [file, info] of outs) console.log(`  ${file}  ${(info.bytes / 1024).toFixed(1)} KB`);
console.log(`build-web: ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} -> site/assets/js/${dev ? ' (dev)' : ''}`);
