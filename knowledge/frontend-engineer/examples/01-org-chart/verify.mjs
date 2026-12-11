// Verification for Example 1. Run:
//   NODE_PATH=/opt/node-tools/node_modules:<scratch>/deps/node_modules node verify.mjs
// (a) node:test-style unit checks of buildTree (orphans, cycles),
// (b) Playwright headless Chromium: nested list structure, accessible names, dialog
//     focus/Esc behavior, no horizontal overflow at 360px, axe-core in light+dark.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { buildTree } from './org-chart.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const pass = (m) => console.log('PASS', m);

// (a) unit checks
{
  const t = buildTree([
    { id: 'a', reportsTo: null }, { id: 'b', reportsTo: 'a' }, { id: 'c', reportsTo: 'zzz' },
    { id: 'x', reportsTo: 'y' }, { id: 'y', reportsTo: 'x' },
  ]);
  assert.deepEqual(t.roots.map((n) => n.id), ['a']);
  assert.deepEqual(t.roots[0].children.map((n) => n.id), ['b']);
  assert.deepEqual(t.orphans.map((n) => n.id).sort(), ['c', 'x']);
  assert.deepEqual(t.orphans.find((n) => n.id === 'x').children.map((n) => n.id), ['y']);
  assert.deepEqual(t.orphans.find((n) => n.id === 'y'), undefined);
  pass('buildTree: roots, orphan with unknown manager, 2-cycle broken once (no infinite loop)');
}

// (b) browser checks
const here = new URL('.', import.meta.url);
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname.replace(/^\/$/, '/index.html');
  try {
    const body = readFileSync(new URL('.' + p, here));
    res.writeHead(200, { 'Content-Type': types[p.slice(p.lastIndexOf('.'))] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
try {
  for (const colorScheme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, colorScheme, reducedMotion: 'reduce' });
    await page.goto(url);
    await page.waitForSelector('.role-card');

    if (colorScheme === 'light') {
      const shape = await page.evaluate(() => {
        const depth = (li) => { let d = 0; for (let e = li.parentElement; e; e = e.parentElement) if (e.tagName === 'UL') d++; return d; };
        return [...document.querySelectorAll('#chart li')].map((li) => [li.querySelector('h3').textContent, depth(li)]);
      });
      assert.deepEqual(shape, [
        ['Owner / Broker', 1], ['Property Manager', 2], ['Leasing Agent', 3], ['Maintenance Coordinator', 3],
        ['Maintenance Technician', 4], ['Bookkeeper', 2], ['Receptionist', 2],
      ]);
      pass('hierarchy rendered as nested <ul>/<li> with correct depth from reportsTo');

      const snap = await page.locator('#chart').ariaSnapshot();
      assert.match(snap, /list/);
      assert.match(snap, /article "Receptionist"/);
      assert.match(snap, /button "Details: Receptionist"/);
      assert.match(snap, /Estimate/);
      pass('accessibility tree: lists, named articles, distinct button names, "Estimate" text');

      const btn = page.getByRole('button', { name: 'Details: Leasing Agent' });
      await btn.focus();
      await page.keyboard.press('Enter');
      await page.waitForSelector('dialog[open]');
      assert.equal(await page.textContent('#role-dialog-title'), 'Leasing Agent');
      assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Close', 'autofocus on Close');
      await page.keyboard.press('Escape');
      await page.waitForSelector('dialog:not([open])', { state: 'attached' });
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Details: Leasing Agent');
      pass('dialog: keyboard opens, focus on Close, Esc closes, focus returns to opener');

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      assert.equal(overflow, false);
      pass('no horizontal scrolling at 360 CSS px wide (WCAG reflow)');
    }

    await page.addScriptTag({ content: axeSource });
    const { violations } = await page.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] }));
    if (violations.length) console.log(JSON.stringify(violations.map((v) => [v.id, v.impact, v.nodes.length]), null, 1));
    assert.equal(violations.length, 0);
    pass(`axe-core ${require('axe-core/package.json').version}: 0 violations (WCAG 2.x A/AA + best-practice), ${colorScheme} scheme`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
