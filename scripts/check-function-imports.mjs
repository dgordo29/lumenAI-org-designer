#!/usr/bin/env node
// D-31 import check (owner: software-architect; reviewer: security-engineer).
// Bundles every Netlify Function entry with esbuild (metafile only, nothing written) and fails if any
// bundle input lies outside the allowed roots. Allowed: netlify/functions/ (handlers, _lib, _generated),
// data/ (wage snapshot, pricing, connectors) and node_modules/. Anything from site/, src/, docs/, .claude/,
// crew/ (or any other root) fails, whatever its extension: a crew/*.md imported as a module fails too.
// Crew specs and agent files reach functions only as data: netlify.toml `included_files` read with fs, or
// generated manifests in netlify/functions/_generated/. Those included files are never imported, so they
// can't execute; this script also fails if included_files would ship a *code* file from a forbidden root.
//
// Usage: node scripts/check-function-imports.mjs [--root <dir>]
// Exit 0 = clean, 1 = violations or a function that doesn't bundle.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ALLOWED_ROOTS = ['netlify/functions/', 'data/', 'node_modules/'];
export const FORBIDDEN_ROOTS = ['site/', 'src/', 'docs/', '.claude/', 'crew/'];
export const CODE_EXT = /\.(?:js|mjs|cjs|ts|mts|cts|jsx|tsx|json)$/i;
const ENTRY_EXT = /\.(?:mts|ts|mjs|js|cts|cjs)$/;

/** Normalizes an esbuild metafile input path to a repo-relative POSIX path (null for virtual inputs). */
export function normalizeInput(p, rootDir) {
  if (p.startsWith('<') || p.includes(':') && !path.isAbsolute(p) && !/^[A-Za-z]:[\\/]/.test(p)) return null; // <runtime>, ns:path
  const abs = path.isAbsolute(p) ? p : path.resolve(rootDir, p);
  return path.relative(rootDir, abs).split(path.sep).join('/');
}

/** Returns [{entry, input, chain}] for every input outside ALLOWED_ROOTS. Pure: tests feed fixture metafiles. */
export function findViolations(metafile, rootDir, entry = '(bundle)') {
  const out = [];
  const inputs = metafile.inputs ?? {};
  const importers = new Map(); // input -> first importer, to print a chain
  for (const [from, info] of Object.entries(inputs)) {
    for (const imp of info.imports ?? []) if (!importers.has(imp.path)) importers.set(imp.path, from);
  }
  for (const raw of Object.keys(inputs)) {
    const rel = normalizeInput(raw, rootDir);
    if (rel === null) continue;
    if (rel.startsWith('../') || !ALLOWED_ROOTS.some((r) => rel.startsWith(r))) {
      const chain = [raw];
      for (let cur = raw, i = 0; importers.has(cur) && i < 20; i++) { cur = importers.get(cur); chain.unshift(cur); }
      out.push({ entry, input: rel, chain });
    }
  }
  return out;
}

/** Function entry files: top-level netlify/functions/*.{mts,ts,...} and <name>/<name>.* or <name>/index.*. */
export function findEntries(functionsDir) {
  if (!existsSync(functionsDir)) return [];
  const entries = [];
  for (const name of readdirSync(functionsDir)) {
    if (name.startsWith('_') || name.startsWith('.')) continue;
    const full = path.join(functionsDir, name);
    if (statSync(full).isDirectory()) {
      const candidates = readdirSync(full).filter((f) => ENTRY_EXT.test(f) && (f.startsWith(`${name}.`) || f.startsWith('index.')));
      if (candidates[0]) entries.push(path.join(full, candidates[0]));
    } else if (ENTRY_EXT.test(name) && !name.endsWith('.d.ts') && !/\.test\./.test(name)) {
      entries.push(full);
    }
  }
  return entries.sort();
}

/** Very small glob -> RegExp for netlify.toml included_files (supports **, *, ?). */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') i++; }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** Reads `included_files = [ ... ]` from netlify.toml text (just this key; no TOML dependency). */
export function parseIncludedFiles(tomlText) {
  const m = tomlText.match(/included_files\s*=\s*\[([\s\S]*?)\]/);
  if (!m) return [];
  return [...m[1].matchAll(/"([^"]+)"|'([^']+)'/g)].map((x) => x[1] ?? x[2]);
}

function listFiles(dir, rootDir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) listFiles(full, rootDir, acc);
    else acc.push(path.relative(rootDir, full).split(path.sep).join('/'));
  }
  return acc;
}

/** Code files under forbidden roots that netlify.toml included_files would ship with the functions. */
export function includedCodeViolations(patterns, files) {
  const res = patterns.filter((p) => !p.startsWith('!')).map(globToRegExp);
  const neg = patterns.filter((p) => p.startsWith('!')).map((p) => globToRegExp(p.slice(1)));
  return files.filter((f) => FORBIDDEN_ROOTS.some((r) => f.startsWith(r)) && CODE_EXT.test(f)
    && res.some((r) => r.test(f)) && !neg.some((r) => r.test(f)));
}

// ---- Runtime disk reads vs included_files (Rook W3-05) -------------------------------------------------------
// esbuild bundles imported JSON, so only files a function reads with fs / new URL(.., import.meta.url) /
// process.cwd() need an included_files entry. Anything shipped but unread is dead weight; anything read but not
// shipped fails in production only.
const READ_MARKERS = [
  /\bfrom\s*['"](?:node:)?fs(?:\/promises)?['"]/, /\brequire\(\s*['"](?:node:)?fs(?:\/promises)?['"]/,
  /\bimport\(\s*['"](?:node:)?fs(?:\/promises)?['"]/, /\bprocess\.cwd\s*\(/, /\b__dirname\b/, /\bLAMBDA_TASK_ROOT\b/,
  /new\s+URL\([^)]*import\.meta\.url/, /\b(?:readFile|readFileSync|readdir|readdirSync|createReadStream)\s*\(/,
];
const REPO_PATH = /['"`]((?:\.{1,2}\/)*(?:data|crew|docs|knowledge|\.claude|site|src|supabase)\/[^'"`]*)['"`]/g;

const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

/** Disk reads in one source text: { reads: marker hits, paths: repo-relative literals }. Pure. */
export function findDiskReads(text) {
  const code = stripComments(text);
  const reads = READ_MARKERS.filter((m) => m.test(code)).map((m) => m.source);
  const paths = [...code.matchAll(REPO_PATH)].map((m) => m[1].replace(/^(?:\.{1,2}\/)+/, ''));
  return { reads, paths };
}

/** Problems: reads whose path is not shipped, unverifiable reads, and unused included_files entries. Pure. */
export function diskReadProblems(patterns, perFile) {
  const out = [];
  const pos = patterns.filter((p) => !p.startsWith('!'));
  const res = pos.map(globToRegExp);
  const used = new Set();
  for (const [file, { reads, paths }] of Object.entries(perFile)) {
    if (!reads.length) continue;
    if (!paths.length) { out.push(`${file}: reads from disk but no repo path literal found; use a literal path so included_files can be checked`); continue; }
    for (const p of paths) {
      const hit = res.findIndex((r) => r.test(p) || r.test(p.replace(/\/?$/, '/x')));
      if (hit < 0) out.push(`${file}: reads ${p}, which netlify.toml included_files does not ship`); else used.add(hit);
    }
  }
  pos.forEach((p, i) => { if (!used.has(i)) out.push(`netlify.toml included_files entry "${p}" is read by no function; remove it`); });
  return out;
}

function listSources(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) listSources(full, acc);
    else if (/\.(?:mts|ts|mjs|js|cts|cjs)$/.test(name) && !name.endsWith('.d.ts')) acc.push(full);
  }
  return acc;
}

export async function main(rootDir = process.cwd(), log = console.log) {
  const { build } = await import('esbuild');
  const entries = findEntries(path.join(rootDir, 'netlify/functions'));
  let failed = false;
  for (const entry of entries) {
    const rel = path.relative(rootDir, entry).split(path.sep).join('/');
    let result;
    try {
      result = await build({
        absWorkingDir: rootDir, entryPoints: [entry], bundle: true, write: false, metafile: true,
        platform: 'node', format: 'esm', target: 'node22', logLevel: 'silent',
        // Any non-code file imported as a module still shows up as an input (and fails if forbidden).
        loader: { '.md': 'text', '.txt': 'text', '.html': 'text', '.css': 'text', '.svg': 'text', '.yml': 'text', '.yaml': 'text' },
      });
    } catch (err) {
      failed = true;
      log(`FAIL ${rel}: does not bundle: ${(err.errors?.[0]?.text) ?? err.message}`);
      continue;
    }
    const v = findViolations(result.metafile, rootDir, rel);
    if (v.length) {
      failed = true;
      for (const x of v) log(`FAIL ${rel}: imports ${x.input} (outside ${ALLOWED_ROOTS.join(', ')})\n     via ${x.chain.join(' -> ')}`);
    } else {
      log(`ok   ${rel} (${Object.keys(result.metafile.inputs).length} inputs)`);
    }
  }
  const tomlPath = path.join(rootDir, 'netlify.toml');
  if (existsSync(tomlPath)) {
    const patterns = parseIncludedFiles(readFileSync(tomlPath, 'utf8'));
    const files = FORBIDDEN_ROOTS.flatMap((r) => listFiles(path.join(rootDir, r), rootDir));
    const bad = includedCodeViolations(patterns, files);
    for (const f of bad) { failed = true; log(`FAIL netlify.toml included_files ships code file ${f} (D-31)`); }
  }
  {
    const patterns = existsSync(tomlPath) ? parseIncludedFiles(readFileSync(tomlPath, 'utf8')) : [];
    const perFile = {};
    for (const f of listSources(path.join(rootDir, 'netlify/functions'))) {
      perFile[path.relative(rootDir, f).split(path.sep).join('/')] = findDiskReads(readFileSync(f, 'utf8'));
    }
    for (const p of diskReadProblems(patterns, perFile)) { failed = true; log(`FAIL ${p}`); }
  }
  if (!entries.length) log('No function entries found under netlify/functions/.');
  log(failed ? 'check-function-imports: FAILED (D-31)' : `check-function-imports: ${entries.length} function(s) clean (D-31)`);
  return failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const i = process.argv.indexOf('--root');
  const root = i > -1 ? path.resolve(process.argv[i + 1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  process.exitCode = await main(root);
}
