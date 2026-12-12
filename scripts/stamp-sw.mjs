#!/usr/bin/env node
// Build hook for site/sw.js (owner: pwa-mobile-engineer). Netlify build command runs:
//   node scripts/stamp-sw.mjs            (after bundling into site/assets and generating pages)
// It rewrites the block between "// STAMP:START" and "// STAMP:END" in <site>/sw.js:
//   - PRECACHE_URLS: every public page, CSS/JS bundle, icon and brand file that exists under <site>
//   - VERSION: first 12 hex chars of a SHA-256 over the paths and bytes of those files
// Refuses to precache /api, /.netlify, /console, wage data or source maps, and fails if the
// required files (offline.html, sample/index.html, sample/report.json) are missing.
// Usage: node scripts/stamp-sw.mjs [--site site] [--check] [--version <string>]
//   --check  exit 1 if sw.js is not already stamped for the current files (no write)
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, dflt) => (args.includes(name) ? args[args.indexOf(name) + 1] : dflt);
const siteDir = path.resolve(opt('--site', 'site'));
const check = args.includes('--check');

const FORBIDDEN = [/^\/assets\/js\/console/, /^\/api(\/|$)/, /^\/\.netlify(\/|$)/, /^\/console(\/|$)/, /wage/i, /snapshot/i, /\.map$/, /^\/_headers$/, /^\/_redirects$/, /^\/sw\.js$/, /^\/404\.html$/];
const ALLOWED_EXT = /\.(html|css|js|mjs|json|svg|png|ico|webmanifest|woff2)$/;
const REQUIRED = ['/offline.html', '/sample/', '/sample/report.json'];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

// The Supabase auth client (~226 KB) is only for sign-in, which can't work offline (owner decision, 2026-12-12).
// Keep it out of the precache; sw.js still caches it at runtime after first use. A bundle chunk is detected by
// content (the library's own package names survive minification), not by file name, so a new esbuild hash is fine.
const SUPABASE_MARK = /@supabase\/(supabase-js|auth-js|gotrue-js)|GoTrueClient/;
const isSupabaseChunk = (file, rel) => /^\/assets\/js\/chunks\/.+\.js$/.test(rel) && SUPABASE_MARK.test(readFileSync(file, 'utf8'));

const files = existsSync(siteDir) ? walk(siteDir) : [];
const entries = []; // { url, file }
for (const file of files) {
  const rel = '/' + path.relative(siteDir, file).split(path.sep).join('/');
  if (!ALLOWED_EXT.test(rel)) continue;
  if (FORBIDDEN.some((re) => re.test(rel))) continue;
  if (isSupabaseChunk(file, rel)) continue;
  if (rel === '/icons/source.svg' || rel === '/favicon.ico') continue; // not needed offline
  let url = rel;
  if (rel.endsWith('/index.html')) url = rel.slice(0, -'index.html'.length); // /sample/index.html -> /sample/
  if (url !== '/' && /^\/(console|signin\/callback)/.test(url)) continue;
  entries.push({ url, file });
}
entries.sort((a, b) => a.url.localeCompare(b.url));

const urls = entries.map((e) => e.url);
const missing = REQUIRED.filter((u) => !urls.includes(u));
if (missing.length) {
  console.error(`stamp-sw: required precache files missing under ${siteDir}: ${missing.join(', ')}`);
  process.exit(1);
}
// Never ship an /sw-stamped list with data that could hold wages.
const bad = urls.filter((u) => /wage|snapshot|^\/api|^\/console/i.test(u));
if (bad.length) {
  console.error(`stamp-sw: refusing to precache ${bad.join(', ')}`);
  process.exit(1);
}

const hash = createHash('sha256');
for (const e of entries) {
  hash.update(e.url + '\0');
  hash.update(readFileSync(e.file));
  hash.update('\0');
}
const version = opt('--version', hash.digest('hex').slice(0, 12));

const swPath = path.join(siteDir, 'sw.js');
const src = readFileSync(swPath, 'utf8');
const re = /\/\/ STAMP:START\n[\s\S]*?\/\/ STAMP:END/;
if (!re.test(src)) {
  console.error('stamp-sw: STAMP markers not found in sw.js');
  process.exit(1);
}
const block = `// STAMP:START\nconst VERSION = '${version}';\nconst PRECACHE_URLS = ${JSON.stringify(urls, null, 2)};\n// STAMP:END`;
const next = src.replace(re, () => block);
if (check) {
  if (next !== src) { console.error('stamp-sw: sw.js is not stamped for the current files'); process.exit(1); }
  console.log(`stamp-sw: up to date (${version}, ${urls.length} URLs)`);
} else {
  if (next !== src) writeFileSync(swPath, next);
  console.log(`stamp-sw: VERSION ${version}, ${urls.length} URLs precached`);
}
