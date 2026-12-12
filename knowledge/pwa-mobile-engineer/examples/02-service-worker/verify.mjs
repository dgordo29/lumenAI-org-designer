// Verification harness for Example 1 (manifest) and Example 2 (service worker).
// Run: NODE_PATH=/opt/node-tools/node_modules node verify.mjs
// Starts a tiny static server on 127.0.0.1 (a secure context, like HTTPS), drives
// headless Chromium with Playwright, and asserts registration, precache contents,
// "/api never cached", offline shell reload, offline.html fallback, offline API 503,
// the user-confirmed update flow, and the manifest against the documented install
// criteria. (CDP Page.getInstallabilityErrors returned [] even for a manifest with no
// icons in headless Chromium, so it is NOT used as evidence; criteria are checked here.)
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = new URL('.', import.meta.url);
const read = (p) => readFileSync(new URL(p, here));

// --- solid-color PNG generator (so icons really have the declared pixel sizes)
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB, opaque
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, Buffer.from([0x0b, 0x1f, 0x3a]))]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

let swVersion = 'v2026-12-11-1';
let apiHits = 0;
const routes = {
  '/': ['text/html', () => read('index.html')],
  '/index.html': ['text/html', () => read('index.html')],
  '/about': ['text/html', () => Buffer.from('<!doctype html><title>About</title><h1>About</h1>')],
  '/offline.html': ['text/html', () => read('offline.html')],
  '/offline.css': ['text/css', () => read('offline.css')],
  '/offline.js': ['text/javascript', () => read('offline.js')],
  '/app.js': ['text/javascript', () => read('app.js')],
  '/sw.js': ['text/javascript', () => Buffer.from(read('sw.js').toString().replace('v2026-12-11-1', swVersion))],
  '/manifest.webmanifest': ['application/manifest+json', () => read('../01-manifest.webmanifest')],
  '/icons/icon-192.png': ['image/png', () => png(192)],
  '/icons/icon-512.png': ['image/png', () => png(512)],
  '/icons/maskable-192.png': ['image/png', () => png(192)],
  '/icons/maskable-512.png': ['image/png', () => png(512)],
};
function handler(req, res) {
  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/api/me') {
    apiHits++;
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ userId: 'test-user', runsLeftToday: 3 }));
  }
  const r = routes[path];
  if (!r) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': r[0], 'Cache-Control': 'no-cache' });
  res.end(r[1]());
}
let server;
const start = (port) => new Promise((ok) => { server = http.createServer(handler); server.listen(port, '127.0.0.1', () => ok(server.address().port)); });
const stop = () => new Promise((ok) => { server.closeAllConnections(); server.close(ok); });

const results = [];
const check = async (name, fn) => { await fn(); results.push(name); console.log('PASS', name); };

const port = await start(0);
const origin = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
try {
  await page.goto(origin + '/');
  await check('SW registers and controls the page (clients.claim)', async () => {
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 10000 });
  });
  await check('precache holds shell + offline page under versioned name', async () => {
    const info = await page.evaluate(async () => {
      const keys = await caches.keys();
      const c = await caches.open(keys.find((k) => k.startsWith('precache-')));
      return { keys, urls: (await c.keys()).map((r) => new URL(r.url).pathname) };
    });
    assert.deepEqual(info.keys.filter((k) => k.startsWith('precache-')), ['precache-v2026-12-11-1']);
    for (const p of ['/', '/offline.html', '/app.js', '/manifest.webmanifest']) assert.ok(info.urls.includes(p), p);
  });
  await check('/api/* responses are fetched from network and never cached', async () => {
    const body = await page.evaluate(async () => (await fetch('/api/me')).json());
    assert.equal(body.userId, 'test-user');
    await page.evaluate(async () => (await fetch('/api/me')).json());
    assert.equal(apiHits, 2, 'both calls reached the server');
    const cachedApi = await page.evaluate(async () => {
      const out = [];
      for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (new URL(r.url).pathname.startsWith('/api/')) out.push(r.url);
      return out;
    });
    assert.deepEqual(cachedApi, []);
  });
  await check('manifest meets documented Chromium install criteria (icons really 192/512 px)', async () => {
    // Criteria from MDN "Making PWAs installable" + web.dev "install-criteria".
    const m = await page.evaluate(async () => (await fetch('/manifest.webmanifest')).json());
    assert.ok(m.name || m.short_name, 'name or short_name');
    assert.ok(m.start_url, 'start_url');
    assert.ok(['fullscreen', 'standalone', 'minimal-ui', 'window-controls-overlay'].includes(m.display), 'display');
    assert.ok(m.prefer_related_applications !== true, 'prefer_related_applications');
    assert.ok(m.id, 'id (recommended)');
    const scope = new URL(m.scope, origin).pathname;
    assert.ok(scope.endsWith('/') && new URL(m.start_url, origin).pathname.startsWith(scope), 'start_url inside scope');
    for (const want of [192, 512]) {
      const icon = m.icons.find((i) => i.sizes === `${want}x${want}` && (i.purpose ?? 'any').split(' ').includes('any'));
      assert.ok(icon, `any-purpose ${want} icon`);
      const buf = await page.evaluate(async (src) => Array.from(new Uint8Array(await (await fetch(src)).arrayBuffer()).slice(16, 24)), icon.src);
      const dv = new DataView(Uint8Array.from(buf).buffer); // PNG IHDR width/height
      assert.deepEqual([dv.getUint32(0), dv.getUint32(4)], [want, want], `${icon.src} pixel size`);
    }
  });
  await check('manifest: Chromium fetches and parses it with no errors', async () => {
    const cdp = await context.newCDPSession(page);
    const man = await cdp.send('Page.getAppManifest');
    assert.deepEqual(man.errors, [], JSON.stringify(man.errors));
    assert.ok(man.url.endsWith('/manifest.webmanifest'));
  });

  await stop(); // the network is gone: connection refused
  await check('offline: reload serves cached shell', async () => {
    await page.reload();
    assert.equal(await page.textContent('#title'), 'LumenAI Org Designer');
  });
  await check('offline: start_url with ?source=pwa served from cache (ignoreSearch)', async () => {
    await page.goto(origin + '/?source=pwa');
    assert.equal(await page.textContent('#title'), 'LumenAI Org Designer');
  });
  await check('offline: uncached page falls back to offline.html', async () => {
    await page.goto(origin + '/about');
    assert.equal(await page.textContent('h1'), "You're offline");
    // no inline CSS/JS: the stylesheet and script come from the precache
    assert.equal(await page.evaluate(() => document.querySelectorAll('style, script:not([src]), [style]').length), 0);
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).maxWidth), '640px');
  });
  await check('offline: /api/* returns 503 {"error":{"code":"offline",...}} (D-44)', async () => {
    const r = await page.evaluate(async () => { const res = await fetch('/api/me'); return { s: res.status, b: await res.json() }; });
    assert.equal(r.s, 503);
    assert.equal(r.b.error.code, 'offline');
    assert.equal(typeof r.b.error.message, 'string');
  });

  swVersion = 'v2026-12-11-2'; // deploy a new build
  await start(port);
  await check('update: new SW waits, Reload prompt appears, click activates it and old cache is deleted', async () => {
    await page.goto(origin + '/');
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
    await page.waitForSelector('#update:not([hidden])', { timeout: 10000 });
    const waiting = await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting);
    assert.ok(waiting, 'new worker is waiting (no skipWaiting in install)');
    await Promise.all([page.waitForEvent('load'), page.click('#reload')]);
    await page.waitForFunction(async () => (await caches.keys()).includes('precache-v2026-12-11-2'));
    const keys = await page.evaluate(() => caches.keys());
    assert.ok(!keys.includes('precache-v2026-12-11-1'), 'old precache removed: ' + keys);
  });
} finally {
  await browser.close();
  if (server.listening) await stop();
}
console.log(`\n${results.length} checks passed`);
