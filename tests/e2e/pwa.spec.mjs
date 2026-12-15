// PWA end-to-end checks (@playwright/test): manifest, icons, service worker, caching rules, offline
// behavior and the update toast. Run with `npm run e2e` (projects: chromium + Pixel 7 = Android emulation,
// D-44; the webServer is the local dev server). iPhone behavior (Add to Home Screen, standalone) is the
// owner's real-device check (D-44).
// Page list: every page the build produces under site/ (discovered from disk).
import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync, statSync, mkdtempSync, cpSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Lets context.route() see service-worker script requests (needed to fake a new sw.js version).
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const siteDir = path.join(root, 'site');
const OFFLINE_MSG = "You're offline. Live diagnostics need a connection.";

function htmlPages() {
  const out = [];
  (function walk(dir) {
    for (const n of readdirSync(dir)) {
      const f = path.join(dir, n);
      if (statSync(f).isDirectory()) walk(f);
      else if (n.endsWith('.html')) {
        const rel = '/' + path.relative(siteDir, f).split(path.sep).join('/');
        out.push(rel.endsWith('/index.html') ? rel.slice(0, -'index.html'.length) : rel);
      }
    }
  })(siteDir);
  return out.sort();
}
const pngSize = (buf) => ({ w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });

async function control(page) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
}
const caches_ = (page) => page.evaluate(async () => {
  const out = {};
  for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname);
  return out;
});
// offline.html reloads itself when the connection returns: leave the page first.
async function goOnline(page, context) {
  await page.goto('about:blank');
  await context.setOffline(false);
}

test.describe('manifest and icons', () => {
  test('manifest is linked from every page and valid', async ({ request }) => {
    const pages = htmlPages();
    expect(pages.length).toBeGreaterThan(0);
    for (const p of pages) {
      const html = await (await request.get(p)).text();
      expect(html, `${p} links the manifest`).toMatch(/<link[^>]+rel="manifest"[^>]+href="\/manifest\.webmanifest"/);
      expect(html, `${p} has theme-color`).toMatch(/<meta[^>]+name="theme-color"/);
    }
    const res = await request.get('/manifest.webmanifest');
    expect(res.headers()['content-type'] ?? '').toMatch(/json/); // Netlify serves application/manifest+json via _headers
    const m = await res.json();
    expect(m).toMatchObject({ id: '/', name: 'LumenAI Blueprint', short_name: 'LumenAI Blueprint', start_url: '/?source=pwa', scope: '/', display: 'standalone' });
    expect(m.short_name).toBeTruthy();
    expect(m.prefer_related_applications).not.toBe(true);
    expect(JSON.stringify(m.shortcuts ?? [])).not.toMatch(/console/i);
  });

  test('icons exist with the pixel sizes they declare', async ({ request }) => {
    const m = await (await request.get('/manifest.webmanifest')).json();
    const seen = new Set();
    for (const icon of m.icons) {
      const res = await request.get(icon.src);
      expect(res.status(), icon.src).toBe(200);
      const { w, h } = pngSize(await res.body());
      expect(`${w}x${h}`, icon.src).toBe(icon.sizes);
      seen.add(`${icon.sizes}/${icon.purpose}`);
    }
    for (const k of ['192x192/any', '512x512/any', '192x192/maskable', '512x512/maskable']) expect(seen.has(k), k).toBe(true);
    expect(pngSize(await (await request.get('/icons/apple-touch-icon.png')).body())).toEqual({ w: 180, h: 180 });
  });
});

test.describe('service worker', () => {
  test('registers, controls the page, precaches shell + sample, never api/console/wages', async ({ page }) => {
    await page.goto('/');
    await control(page);
    const dump = await caches_(page);
    expect(Object.keys(dump).some((n) => /^lumen-precache-/.test(n))).toBe(true);
    const all = Object.values(dump).flat();
    expect(all).toEqual(expect.arrayContaining(['/offline.html', '/sample/report.json']));
    expect(all.some((u) => u === '/sample/' || u === '/sample')).toBe(true);
    for (const u of all) {
      expect(u, u).not.toMatch(/^\/(api|\.netlify|console)(\/|$)/);
      expect(u, u).not.toMatch(/wage|snapshot/i);
    }
  });

  test('/api/*, POST, /console* and /.netlify/* are never cached', async ({ page }) => {
    await page.goto('/');
    await control(page);
    await page.evaluate(async () => {
      await fetch('/api/diagnostic/report?id=x').catch(() => null);
      await fetch('/api/diagnostic/start', { method: 'POST', body: '{}' }).catch(() => null);
      await fetch('/console/').catch(() => null);
      await fetch('/.netlify/functions/nope').catch(() => null);
    });
    for (const u of Object.values(await caches_(page)).flat()) expect(u, u).not.toMatch(/^\/(api|\.netlify|console)/);
  });
});

test.describe('offline', () => {
  test('shell and sample report load from the precache; unknown pages get offline.html', async ({ page, context }) => {
    await page.goto('/');
    await control(page);
    await context.setOffline(true);
    try {
      expect((await page.goto('/?source=pwa'))?.status()).toBe(200);
      const sample = await page.goto('/sample/');
      expect(sample?.status()).toBe(200);
      await expect(page.locator('main')).toHaveCount(1);
      expect(await page.evaluate(async () => (await fetch('/sample/report.json')).ok)).toBe(true);
      await page.goto('/not-a-precached-page/');
      await expect(page.locator('h1')).toContainText(/offline/i);
      await expect(page.locator('a[href="/sample/"]')).not.toHaveCount(0);
    } finally {
      await goOnline(page, context);
    }
  });

  test('/api/* returns the D-44 503 body', async ({ page, context }) => {
    await page.goto('/');
    await control(page);
    await context.setOffline(true);
    try {
      const out = await page.evaluate(async () => {
        const res = await fetch('/api/diagnostic/report?id=abc');
        return { status: res.status, type: res.headers.get('content-type'), json: await res.json() };
      });
      expect(out.status).toBe(503);
      expect(out.type).toMatch(/application\/json/);
      expect(out.json).toEqual({ error: { code: 'offline', message: OFFLINE_MSG } });
    } finally {
      await goOnline(page, context);
    }
  });

  test('/console is never served from a cache', async ({ page, context }) => {
    await page.goto('/');
    await control(page);
    await context.setOffline(true);
    try {
      await page.goto('/console/');
      await expect(page.locator('h1')).toContainText(/offline/i);
    } finally {
      await goOnline(page, context);
    }
  });

  test('live run page: run action disabled and offline message shown', async ({ page, context }) => {
    await page.goto('/diagnose/');
    await control(page);
    await page.waitForFunction(() => Boolean(window.lumenPwa));
    await page.locator('[data-offline-banner]').waitFor({ state: 'attached' }); // shell rendered
    await context.setOffline(true);
    try {
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await expect(page.locator('html')).toHaveAttribute('data-offline', 'true');
      const btn = page.locator('[data-requires-online]').first();
      if (await btn.count()) await expect(btn).toBeDisabled();
      expect(await page.evaluate(() => window.lumenPwa.offlineRunMessage())).toBe(OFFLINE_MSG);
      await expect(page.locator('[data-offline-banner]')).toBeVisible();
      await expect(page.locator('[data-offline-banner]')).toContainText(/offline/i);
    } finally {
      await goOnline(page, context);
    }
  });
});

test.describe('built site', () => {
  test('the sample report renders fully offline on first install (stamped service worker)', async ({ page, context }) => {
    await page.goto('/');
    await control(page);
    const version = await page.evaluate(() => new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = (e) => resolve(e.data.version);
      navigator.serviceWorker.controller.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
    }));
    test.skip(version === 'dev', 'unstamped dev service worker: run `npm run build` first');
    await context.setOffline(true);
    try {
      await page.goto('/sample/');
      await expect(page.locator('main')).toContainText(/hypothetical/i);
      for (const p of ['/crew/', '/how-it-works/', '/resources/', '/guide/', '/diagnose/']) {
        expect((await page.goto(p))?.status(), p).toBe(200);
        await expect(page.locator('h1')).not.toContainText(/not found/i);
        await expect(page.locator('h1')).toBeVisible();
      }
    } finally {
      await goOnline(page, context);
    }
  });
});

test.describe('updates', () => {
  test('a new version shows the Reload toast; only Reload activates it', async ({ page, context }) => {
    // Serve a byte-different sw.js (VERSION bumped) once `bump` is set.
    let bump = false;
    await context.route('**/sw.js*', async (route) => {
      const res = await route.fetch();
      let body = await res.text();
      if (bump) body = body.replace(/const VERSION = '[^']*';/, "const VERSION = 'e2e-bumped';");
      await route.fulfill({ response: res, body });
    });
    await page.goto('/');
    await control(page);
    await page.waitForFunction(() => Boolean(window.lumenPwa));
    const version = () => page.evaluate(() => new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = (e) => resolve(e.data.version);
      navigator.serviceWorker.controller.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
    }));
    const before = await version();
    bump = true;
    // Playwright does not route the browser's own update checks, so trigger the update by registering
    // a different script URL for the same scope: the registration sees a new worker, as in a real deploy.
    await page.evaluate(() => navigator.serviceWorker.register('/sw.js?bump=1', { scope: '/' }));
    const toast = page.locator('.pwa-toast');
    await expect(toast).toBeVisible({ timeout: 15_000 });
    await expect(toast).toContainText(/new version/i);
    expect(await version(), 'no silent skipWaiting').toBe(before);
    await Promise.all([page.waitForNavigation(), toast.getByRole('button', { name: /reload/i }).click()]);
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    expect(await version()).toBe('e2e-bumped');
    for (const n of Object.keys(await caches_(page))) expect(n).not.toContain(before);
  });
});

test.describe('service worker blocked', () => {
  test.use({ serviceWorkers: 'block' });
  test('pages load and do not throw when registration is blocked', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.lumenPwa));
    expect(await page.evaluate(() => window.lumenPwa.registerServiceWorker().then((r) => r ?? null))).toBeNull();
    await page.evaluate(() => Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true }));
    expect(await page.evaluate(() => window.lumenPwa.registerServiceWorker().then((r) => r ?? null))).toBeNull();
    expect(errors).toEqual([]);
  });
});

test('stamp-sw rewrites VERSION and the precache list, and keeps unsafe paths out', () => {
  test.skip(!existsSync(path.join(siteDir, 'sample', 'report.json')), 'no sample report yet');
  const tmp = mkdtempSync(path.join(tmpdir(), 'stamp-'));
  const site = path.join(tmp, 'site');
  cpSync(siteDir, site, { recursive: true });
  const run = (...a) => execFileSync('node', [path.join(root, 'scripts', 'stamp-sw.mjs'), '--site', site, ...a], { encoding: 'utf8' });
  expect(run()).toMatch(/VERSION [0-9a-f]{12}/);
  const sw = readFileSync(path.join(site, 'sw.js'), 'utf8');
  const block = sw.match(/\/\/ STAMP:START\n[\s\S]*?\/\/ STAMP:END/)[0];
  expect(block).toMatch(/const VERSION = '[0-9a-f]{12}'/);
  expect(block).not.toMatch(/"\/(console|api|\.netlify)|wage|snapshot|assets\/js\/console/i);
  for (const need of ['/assets/team.public.json', '/content/copy.json', '/assets/css/app.css', '/assets/js/sample.js', '/assets/brand/logo-mark.svg',
    '/', '/sample/', '/crew/', '/how-it-works/', '/resources/', '/guide/', '/offline.html', '/sample/report.json']) expect(block, need).toContain(`"${need}"`);
  expect(block).not.toContain('"/console/"');
  expect(block).not.toContain('"/404.html"');
  // The Supabase auth chunk stays out of the precache (sign-in needs a connection anyway).
  const chunkDir = path.join(siteDir, 'assets', 'js', 'chunks');
  const supabaseChunks = existsSync(chunkDir) ? readdirSync(chunkDir).filter((f) => /@supabase\/(supabase-js|auth-js)|GoTrueClient/.test(readFileSync(path.join(chunkDir, f), 'utf8'))) : [];
  expect(supabaseChunks.length, 'expected a Supabase chunk in the build').toBeGreaterThan(0);
  for (const f of supabaseChunks) expect(block).not.toContain(f);
  run('--check');
});
