#!/usr/bin/env node
// Local dev server (owner: software-architect). `npm run dev` -> http://localhost:8888
// Serves site/ like Netlify (directory index, netlify.toml redirects, 404.html) and routes requests to the
// Netlify Functions in netlify/functions/*.mts by their `config.path`, with:
//   - a real local Netlify Blobs server (@netlify/blobs BlobsServer, temp directory, deleted on exit);
//   - a mock Supabase on the same origin, /auth/v1 and /rest/v1 (sign in as owner@lumenai.test = super_admin or user@lumenai.test, any password);
//   - Claude and GitHub intercepted in-process (scripts/dev-mocks.mjs): no real API call, ever.
//     Console chat: a last message containing "propose" streams a propose_change tool call (see mockProposalInput).
//   - a GitHub Git Data API mock with in-memory state (scripts/dev-mock-github.mjs) on 127.0.0.1, reached through
//     GITHUB_API_URL; api.github.com itself is still refused. /__dev/github shows it; POST /__dev/github/move-main,
//     /race and /reset drive the stale paths (JSON body, so a cross-site page can't trigger them without a preflight).
// Every credential env var is overwritten with a mock value, so real keys in your shell are never used.
// Not for production; functions are bundled once at start (restart to pick up changes).
// Usage: node scripts/dev-server.mjs [--port 8888] [--persist]   (--persist keeps Blobs in .netlify/dev-blobs)
import http from 'node:http';
import { readFile, stat, mkdtemp, rm, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { BlobsServer } from '@netlify/blobs/server';
import { setEnvironmentContext } from '@netlify/blobs';
import { findEntries } from './check-function-imports.mjs';
import { createSupabaseMock, createFetchInterceptor, DEV_USERS } from './dev-mocks.mjs';
import { createGitHubMock, serveGitHubMock } from './dev-mock-github.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const PORT = Number(opt('--port', process.env.PORT ?? 8888));
const ORIGIN = `http://localhost:${PORT}`;
const siteDir = path.join(root, 'site');

// ---------- environment: mock values only ----------
const MOCK_ENV = {
  URL: ORIGIN, DEPLOY_PRIME_URL: ORIGIN, CONTEXT: 'dev', NETLIFY_DEV: 'true', LUMENAI_DEV_SERVER: 'true',
  SUPABASE_URL: ORIGIN, // the mock Supabase answers /auth/v1/* and /rest/v1/* on this origin
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_localdevmock',
  SUPABASE_SECRET_KEY: 'sb_secret_localdevmock_not_a_real_key',
  ANTHROPIC_API_KEY: 'sk-ant-localdevmock', ANTHROPIC_API_KEY_CONSOLE: 'sk-ant-localdevmock-console',
  GITHUB_TOKEN: 'localdevmock', GITHUB_REPO: 'dgordo29/lumenAI-org-designer',
  CONSOLE_ENABLED: 'true',
};
const DEFAULTS = { USER_DAILY_RUNS: '3', GLOBAL_DAILY_RUNS: '15', DIAG_DAILY_SPEND_CAP_USD: '5', DIAG_MONTHLY_SPEND_CAP_USD: '20',
  CONSOLE_DAILY_SPEND_CAP_USD: '3', CONSOLE_MONTHLY_SPEND_CAP_USD: '10' };
for (const k of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_PROFILE', 'NETLIFY_BLOBS_CONTEXT']) delete process.env[k];
Object.assign(process.env, MOCK_ENV);
// Console GitHub target: always the local mock below, whatever the shell says.
delete process.env.GITHUB_API_URL;
Object.assign(process.env, { CONSOLE_REPO: MOCK_ENV.GITHUB_REPO, CONSOLE_BRANCH: 'main' });
for (const [k, v] of Object.entries(DEFAULTS)) process.env[k] ??= v;
globalThis.Netlify = {
  env: { get: (k) => process.env[k], has: (k) => k in process.env, set: (k, v) => { process.env[k] = v; },
    delete: (k) => { delete process.env[k]; }, toObject: () => ({ ...process.env }) },
  context: null,
};

// ---------- Blobs ----------
const persist = argv.includes('--persist');
const blobsDir = persist ? path.join(root, '.netlify/dev-blobs') : await mkdtemp(path.join(tmpdir(), 'lumenai-blobs-'));
await mkdir(blobsDir, { recursive: true });
const blobsToken = randomUUID();
const blobs = new BlobsServer({ directory: blobsDir, token: blobsToken, port: 0 });
const { port: blobsPort } = await blobs.start();
setEnvironmentContext({ siteID: 'lumenai-dev-site', token: blobsToken, edgeURL: `http://localhost:${blobsPort}`, uncachedEdgeURL: `http://localhost:${blobsPort}` });

// ---------- mocks ----------
const supabase = await createSupabaseMock({ baseUrl: ORIGIN });
const github = createGitHubMock({ repo: MOCK_ENV.GITHUB_REPO, branch: 'main', token: MOCK_ENV.GITHUB_TOKEN, root, log: console.log });
const githubServer = await serveGitHubMock(github); // binds 127.0.0.1 only
process.env.GITHUB_API_URL = githubServer.origin;   // _lib/github.ts accepts only api.github.com or localhost
const realFetch = globalThis.fetch;
globalThis.fetch = createFetchInterceptor(async (input, init) => {
  // Calls to the mock Supabase go straight to our handler (no socket round trip).
  const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
  if (url.origin === ORIGIN && isSupabasePath(url.pathname)) {
    const req = input instanceof Request ? input : new Request(url, init);
    return supabase.handle(req, url.pathname);
  }
  if (url.origin === githubServer.origin) { // same mock, in-process (no proxy or socket in the way)
    return github.handle(input instanceof Request ? input : new Request(url, init));
  }
  return realFetch(input, init);
}, { fixturesDir: path.join(root, 'tests/fixtures/dev/claude'), delayMs: Number(process.env.DEV_MOCK_DELAY_MS ?? 600),
  readRepoFile: async (p) => github.readAtHead(p) });

function isSupabasePath(p) { return p.startsWith('/auth/v1/') || p.startsWith('/rest/v1/'); }

// ---------- functions ----------
const outDir = path.join(root, '.netlify/dev-functions');
await rm(outDir, { recursive: true, force: true });
const routes = []; // { name, re, methods, handler, background }
for (const entry of findEntries(path.join(root, 'netlify/functions'))) {
  const name = path.basename(entry).replace(/\.[^.]+$/, '');
  const outfile = path.join(outDir, `${name}.mjs`);
  try {
    await build({ absWorkingDir: root, entryPoints: [entry], outfile, bundle: true, platform: 'node', format: 'esm',
      target: 'node22', packages: 'external', logLevel: 'silent', sourcemap: 'inline' });
    const mod = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
    const cfg = mod.config ?? {};
    if (cfg.schedule) { console.log(`  fn ${name}: scheduled (${cfg.schedule}), not routed`); continue; }
    const paths = [cfg.path ?? `/.netlify/functions/${name}`].flat();
    const methods = cfg.method ? [cfg.method].flat().map((m) => m.toUpperCase()) : null;
    for (const p of paths) routes.push({ name, pattern: p, re: pathToRegExp(p), methods, handler: mod.default, background: Boolean(cfg.background) });
    console.log(`  fn ${name}: ${paths.join(', ')}${methods ? ` [${methods.join(',')}]` : ''}${cfg.background ? ' (background)' : ''}`);
  } catch (err) {
    console.error(`  fn ${name}: FAILED to load: ${err.message?.split('\n')[0]}`);
  }
}

function pathToRegExp(p) {
  const keys = [];
  const src = p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }).replace(/\*/g, '(.*)');
  const re = new RegExp(`^${src}/?$`);
  re.keys = keys;
  return re;
}

// ---------- redirects from netlify.toml ----------
const redirects = [];
const toml = existsSync(path.join(root, 'netlify.toml')) ? readFileSync(path.join(root, 'netlify.toml'), 'utf8') : '';
for (const block of toml.split('[[redirects]]').slice(1)) {
  const get = (k) => block.match(new RegExp(`^\\s*${k}\\s*=\\s*"([^"]*)"`, 'm'))?.[1];
  const status = Number(block.match(/^\s*status\s*=\s*(\d+)/m)?.[1] ?? 301);
  const from = get('from'); const to = get('to');
  if (from && to) redirects.push({ re: pathToRegExp(from), to, status });
}

// ---------- static ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json' };
async function serveStatic(pathname) {
  const rel = decodeURIComponent(pathname).replace(/^\/+/, '');
  const full = path.resolve(siteDir, rel);
  if (!full.startsWith(siteDir) || /(^|\/)_(headers|redirects)$/.test(rel)) return null;
  try {
    const s = await stat(full);
    if (s.isDirectory()) {
      if (!pathname.endsWith('/')) return new Response(null, { status: 301, headers: { location: `${pathname}/` } });
      return await fileResponse(path.join(full, 'index.html'));
    }
    return await fileResponse(full);
  } catch { return null; }
}
async function fileResponse(file, status = 200) {
  try {
    const body = await readFile(file);
    return new Response(body, { status, headers: { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' } });
  } catch { return null; }
}

// ---------- request handling ----------
async function handle(req) {
  const url = new URL(req.url);
  if (isSupabasePath(url.pathname)) return supabase.handle(req, url.pathname);
  if (url.pathname === '/__dev/github' && req.method === 'GET') return Response.json({ apiUrl: githubServer.origin, ...github.state() });
  if (url.pathname.startsWith('/__dev/github/')) {
    if (req.method !== 'POST' || !/^application\/json\b/i.test(req.headers.get('content-type') ?? '')) {
      return Response.json({ error: { code: 'bad_request', message: 'POST with content-type: application/json.' } }, { status: 400 });
    }
    const b = await req.json().catch(() => ({}));
    const action = url.pathname.slice('/__dev/github/'.length);
    if (action === 'move-main') return Response.json(github.moveMain({ paths: b?.paths, unrelated: b?.unrelated === true }));
    if (action === 'race') return Response.json(github.armRace());
    if (action === 'reset') { github.reset(); return Response.json({ reset: true }); }
    return Response.json({ error: { code: 'not_found', message: 'Use move-main, race or reset.' } }, { status: 404 });
  }
  if (url.pathname === '/__dev') {
    return Response.json({ note: 'LumenAI local dev server. All external services are mocked.', users: Object.keys(DEV_USERS),
      routes: routes.map((r) => ({ fn: r.name, path: r.pattern, methods: r.methods })) });
  }
  for (const r of routes) {
    const m = url.pathname.match(r.re);
    if (!m) continue;
    if (r.methods && !r.methods.includes(req.method)) continue;
    const params = Object.fromEntries((r.re.keys ?? []).map((k, i) => [k, m[i + 1]]));
    const pending = [];
    const context = {
      requestId: randomUUID(), ip: '127.0.0.1', geo: { country: { code: 'US', name: 'United States' } }, params,
      waitUntil: (p) => { pending.push(Promise.resolve(p).catch((e) => console.error(`waitUntil error: ${e?.message}`))); },
      site: { id: 'lumenai-dev-site', name: 'lumenai-dev', url: ORIGIN }, deploy: { context: 'dev', id: 'dev', published: false },
      account: { id: 'dev' }, server: { region: 'dev' }, url,
      cookies: { get: () => undefined, set: () => {}, delete: () => {} }, json: (b, i) => Response.json(b, i), log: console.log,
    };
    if (r.background) {
      Promise.resolve().then(() => r.handler(req, context)).catch((e) => console.error(`background ${r.name}: ${e?.message}`));
      return new Response(null, { status: 202 });
    }
    try {
      const res = await r.handler(req, context);
      Promise.allSettled(pending);
      return res instanceof Response ? res : new Response(null, { status: 204 });
    } catch (err) {
      console.error(`fn ${r.name} threw: ${err?.message}`); // handlers should never throw (D-35)
      return Response.json({ error: { code: 'internal', message: 'Function threw (dev server).' } }, { status: 500 });
    }
  }
  if (url.pathname.startsWith('/api/')) return Response.json({ error: { code: 'not_found', message: 'No such API route.' } }, { status: 404 });
  const file = await serveStatic(url.pathname);
  if (file) return file;
  for (const rd of redirects) {
    if (rd.re.test(url.pathname)) return new Response(null, { status: rd.status, headers: { location: rd.to } });
  }
  return (await fileResponse(path.join(siteDir, '404.html'), 404)) ?? new Response('Not found', { status: 404 });
}

const server = http.createServer(async (nodeReq, nodeRes) => {
  const started = Date.now();
  const chunks = [];
  for await (const c of nodeReq) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : null;
  const headers = new Headers();
  for (const [k, v] of Object.entries(nodeReq.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  const req = new Request(`${ORIGIN}${nodeReq.url}`, { method: nodeReq.method, headers,
    body: body && !['GET', 'HEAD'].includes(nodeReq.method ?? 'GET') ? body : undefined });
  let res;
  try { res = await handle(req); } catch (err) { res = new Response(`dev server error: ${err?.message}`, { status: 500 }); }
  const outHeaders = {};
  res.headers.forEach((v, k) => { outHeaders[k] = v; });
  nodeRes.writeHead(res.status, outHeaders);
  if (res.body && nodeReq.method !== 'HEAD') {
    for await (const chunk of res.body) nodeRes.write(chunk); // streams (SSE) flush as they arrive
  }
  nodeRes.end();
  if (!isSupabasePath(nodeReq.url ?? '')) console.log(`${nodeReq.method} ${nodeReq.url} ${res.status} ${Date.now() - started}ms`);
});

server.listen(PORT, '127.0.0.1', () => { // loopback only (W3-07)
  console.log(`\nLumenAI dev server: ${ORIGIN}  (routes: ${ORIGIN}/__dev)`);
  console.log(`Sign in with ${Object.keys(DEV_USERS).join(' or ')} and any password. Claude, Supabase and GitHub are mocked.`);
  console.log(`Blobs: ${persist ? blobsDir : 'temporary (deleted on exit)'}\n`);
});

async function shutdown() {
  server.close();
  await githubServer.close().catch(() => {});
  await blobs.stop?.().catch(() => {});
  if (!persist) await rm(blobsDir, { recursive: true, force: true }).catch(() => {});
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
