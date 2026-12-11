// Tests for intake.mjs using node:test, a REAL local HTTP server and Node 22's fetch
// (AbortSignal.timeout / AbortSignal.any are the same web APIs as in browsers).
// Run: node --test intake.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { counterText, validateDescription, submitDescription, MAX_CHARS } from './intake.mjs';

const GOOD = 'We are a 14-person property management company in Tampa. Three property managers, a leasing agent, a bookkeeper and four maintenance techs. Phones and work orders eat our week.';
let server, base, lastBody, lastAuth;
before(async () => {
  server = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    lastBody = body; lastAuth = req.headers.authorization;
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/slow') { setTimeout(() => { if (!res.destroyed) { res.writeHead(202); res.end('{}'); } }, 2000); return; }
    if (path === '/quota') { res.writeHead(429, { 'Content-Type': 'application/json' }); return res.end('{"error":"quota"}'); }
    res.writeHead(202, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ runId: 'run_123' }));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

test('counter uses UTF-16 length like maxlength, and reports overage', () => {
  assert.equal(counterText('abc'), '3 of 2,000 characters');
  assert.equal(counterText('😀'), '2 of 2,000 characters', 'emoji = 2 code units');
  assert.equal(counterText('x'.repeat(MAX_CHARS + 5)), '5 characters over the limit');
});

test('validation messages explain how to fix', () => {
  assert.match(validateDescription('   ').message, /Describe your business/);
  assert.match(validateDescription('short text').message, /at least 80 characters \(you have 10\)/);
  assert.match(validateDescription('x'.repeat(2001)).message, /2,000 characters or fewer/);
  assert.deepEqual(validateDescription(`  ${GOOD}  `), { ok: true, value: GOOD });
});

test('ok: posts trimmed JSON with bearer token and returns data', async () => {
  const r = await submitDescription({ text: ` ${GOOD} `, token: 'tok', endpoint: `${base}/start` });
  assert.deepEqual(r, { kind: 'ok', data: { runId: 'run_123' } });
  assert.deepEqual(JSON.parse(lastBody), { description: GOOD });
  assert.equal(lastAuth, 'Bearer tok');
});

test('invalid input never calls fetch', async () => {
  let called = false;
  const r = await submitDescription({ text: 'hi', token: 't', fetchImpl: () => { called = true; } });
  assert.equal(r.kind, 'invalid'); assert.equal(called, false);
});

test('timeout -> TimeoutError mapped to kind "timeout"', async () => {
  const t0 = Date.now();
  const r = await submitDescription({ text: GOOD, token: 't', endpoint: `${base}/slow`, timeoutMs: 150 });
  assert.equal(r.kind, 'timeout');
  assert.ok(Date.now() - t0 < 1500, 'did not wait for the slow server');
});

test('user cancel -> AbortError mapped to kind "cancelled"', async () => {
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 100);
  const r = await submitDescription({ text: GOOD, token: 't', endpoint: `${base}/slow`, signal: ac.signal });
  assert.equal(r.kind, 'cancelled');
});

test('HTTP 429 resolves (fetch does not throw) and maps to the quota message', async () => {
  const r = await submitDescription({ text: GOOD, token: 't', endpoint: `${base}/quota` });
  assert.equal(r.kind, 'http'); assert.equal(r.status, 429);
  assert.match(r.message, /Resets at midnight Eastern/);
});

test('network failure (connection refused) -> kind "network"', async () => {
  const r = await submitDescription({ text: GOOD, token: 't', endpoint: 'http://127.0.0.1:9/' });
  assert.equal(r.kind, 'network');
});
