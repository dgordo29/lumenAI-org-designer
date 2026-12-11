// UI check for Example 2 in headless Chromium (Playwright 1.63) + axe-core.
// Run: NODE_PATH=/opt/node-tools/node_modules:<scratch>/deps/node_modules node verify-ui.mjs
// The API is mocked with page.route (no Netlify Function exists yet): one slow response
// to exercise Cancel, one 202 to exercise success.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = new URL('.', import.meta.url);
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  const file = p === '/' ? 'intake.html' : p.slice(1);
  try { const body = readFileSync(new URL(file, here)); res.writeHead(200, { 'Content-Type': file.endsWith('.mjs') ? 'text/javascript' : 'text/html' }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const pass = (m) => console.log('PASS', m);
try {
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.getByRole('button', { name: 'Run diagnostic' }).click();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'desc');
  assert.equal(await page.getAttribute('#desc', 'aria-invalid'), 'true');
  assert.match(await page.textContent('#desc-error'), /Describe your business/);
  assert.equal(await page.isVisible('#summary'), true);
  pass('empty submit: inline + summary error, aria-invalid, focus moved to the field');

  const box = page.getByRole('textbox', { name: 'What does your business do?' });
  await box.fill('We run a small bakery.');
  assert.equal(await page.textContent('#desc-count'), '22 of 2,000 characters');
  await page.getByRole('button', { name: 'Run diagnostic' }).click();
  assert.match(await page.textContent('#desc-error'), /at least 80 characters \(you have 22\)/);
  pass('label gives the textbox its name; live counter; too-short message says how to fix');

  await page.addScriptTag({ content: readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8') });
  const { violations } = await page.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] }));
  assert.deepEqual(violations.map((v) => v.id), []);
  pass('axe-core: 0 violations with the error state showing');

  const long = 'We are a 14-person property management company. Phones, leasing inquiries and work orders take most of our week.';
  await box.fill(long);
  let release;
  await page.route('**/api/diagnostic/start', async (route) => { await new Promise((r) => (release = r)); await route.fulfill({ status: 202, body: '{}' }).catch(() => {}); });
  await page.getByRole('button', { name: 'Run diagnostic' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Cancelled'));
  release();
  pass('Cancel aborts the in-flight request and shows "Cancelled. Nothing was run."');

  await page.unroute('**/api/diagnostic/start');
  await page.route('**/api/diagnostic/start', (route) => route.fulfill({ status: 202, contentType: 'application/json', body: '{"runId":"run_1"}' }));
  await page.getByRole('button', { name: 'Run diagnostic' }).click();
  await page.waitForFunction(() => document.getElementById('status').textContent === 'Diagnostic started.');
  pass('mocked 202 -> "Diagnostic started."');
} finally { await browser.close(); server.close(); }
