// Tests for netlify/functions/retention-sweep.mts (docs/06 section 5). Uses Node's built-in TypeScript
// stripping (Node 22.18+) and an in-memory fake store; no Netlify, no network. Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyTime, valueTime, sweep, RULES } from '../netlify/functions/retention-sweep.mts';

const NOW = Date.UTC(2026, 11, 12, 6, 0, 0); // 2026-12-12 06:00 UTC
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString();
const ymd = (daysAgo) => iso(daysAgo).slice(0, 10);

function fakeStore(entries, { pageSize = 3, failDelete = new Set() } = {}) {
  const m = new Map(Object.entries(entries));
  return {
    m,
    async *list({ prefix = '' } = {}) {
      const keys = [...m.keys()].filter((k) => k.startsWith(prefix));
      for (let i = 0; i < keys.length; i += pageSize) yield { blobs: keys.slice(i, i + pageSize).map((key) => ({ key })) };
    },
    async get(k) { return m.get(k) ?? null; },
    async delete(k) { if (failDelete.has(k)) throw new Error('boom'); m.delete(k); },
  };
}
const run = (stores, extra = {}) => sweep({ openStore: (n) => stores[n] ?? fakeStore({}), now: () => NOW, ...extra });

test('keyTime reads run dates, ISO dates, epoch ms and month keys; rejects junk', () => {
  assert.equal(keyTime('2026-11-01/01HZ/meta'), Date.UTC(2026, 10, 1));
  assert.equal(keyTime('2026-11-01_01HZ/step-1'), Date.UTC(2026, 10, 1));
  assert.equal(keyTime('audit/1765500000000-abc'), 1765500000000);
  assert.equal(keyTime('audit/2026-01-05T10:00:00.000Z-abc'), Date.UTC(2026, 0, 5));
  assert.equal(keyTime('diag/month-2026-02'), Date.UTC(2026, 2, 1) - 1);
  assert.equal(keyTime('diag/2026-02-30'), null, 'not a real day');
  assert.equal(keyTime('diag/month-2026-13'), null);
  assert.equal(keyTime('proposals/abc'), null);
});

test('valueTime reads ISO strings, seconds and milliseconds, and ignores junk', () => {
  assert.equal(valueTime({ lastSeen: '2026-12-01T00:00:00Z' }, ['lastSeen']), Date.UTC(2026, 11, 1));
  assert.equal(valueTime({ lastSeen: 1765000000 }, ['lastSeen']), 1765000000000);
  assert.equal(valueTime({ lastSeen: 1765000000000 }, ['lastSeen']), 1765000000000);
  assert.equal(valueTime({ lastSeen: 'nope' }, ['lastSeen']), null);
  assert.equal(valueTime(null, ['lastSeen']), null);
  assert.equal(valueTime('str', ['lastSeen']), null);
});

test('runs older than 30 days are deleted; newer ones and the boundary day stay', async () => {
  const runs = fakeStore({
    [`${ymd(45)}/a/meta`]: {}, [`${ymd(45)}/a/step-1`]: {}, [`${ymd(31)}/b/report`]: {},
    [`${ymd(29)}/c/meta`]: {}, [`${ymd(0)}/d/meta`]: {},
  });
  const { results, incomplete } = await run({ runs });
  assert.deepEqual([...runs.m.keys()].sort(), [`${ymd(0)}/d/meta`, `${ymd(29)}/c/meta`].sort());
  const r = results.find((x) => x.store === 'runs');
  assert.equal(r.deleted, 3); assert.equal(r.kept, 2); assert.equal(incomplete, false);
});

test('console: sessions 7 d, proposals 90 d, audit 13 months; unreadable records are kept', async () => {
  const consoleStore = fakeStore({
    'sessions/old': { lastSeen: iso(8) }, 'sessions/new': { lastSeen: iso(1) }, 'sessions/bad': { nothing: 1 },
    'proposals/old': { createdAt: iso(120) }, 'proposals/new': { createdAt: iso(10) },
    [`audit/${Date.parse(iso(400))}-x`]: {}, [`audit/${Date.parse(iso(30))}-y`]: {},
  });
  const { results } = await run({ console: consoleStore });
  assert.deepEqual([...consoleStore.m.keys()].sort(), ['proposals/new', 'sessions/bad', 'sessions/new', `audit/${Date.parse(iso(30))}-y`].sort());
  assert.equal(results.filter((x) => x.store === 'console').reduce((n, x) => n + x.unreadable, 0), 1);
});

test('spend ledgers: keeps recent days and months, deletes anything past 13 months', async () => {
  const spend = fakeStore({
    'diag/2025-01-10': {}, 'diag/month-2025-01': {}, 'console/2025-01-10': {},
    [`diag/${ymd(2)}`]: {}, 'diag/month-2026-12': {}, 'console/month-2026-11': {},
  });
  await run({ spend });
  assert.deepEqual([...spend.m.keys()].sort(), [`diag/${ymd(2)}`, 'diag/month-2026-12', 'console/month-2026-11'].sort());
});

test('a failing delete is counted, the rest still go, and nothing throws', async () => {
  const bad = `${ymd(40)}/a/meta`;
  const runs = fakeStore({ [bad]: {}, [`${ymd(40)}/b/meta`]: {}, [`${ymd(41)}/c/meta`]: {} }, { failDelete: new Set([bad]) });
  const { results } = await run({ runs });
  const r = results.find((x) => x.store === 'runs');
  assert.equal(r.errors, 1); assert.equal(r.deleted, 2); assert.ok(runs.m.has(bad));
});

test('a store that throws while listing is isolated: later rules still run', async () => {
  const broken = { async *list() { throw new Error('down'); }, get: async () => null, delete: async () => {} };
  const attempts = fakeStore({ [`${ymd(50)}/x/step-1/1`]: {} });
  const { results } = await run({ runs: broken, attempts });
  assert.equal(results.find((x) => x.store === 'runs').errors, 1);
  assert.equal(attempts.m.size, 0);
});

test('stops inside the time budget and reports incomplete', async () => {
  let t = NOW;
  const entries = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`${ymd(60)}/r${i}/meta`, {}]));
  const runs = fakeStore(entries, { pageSize: 50 });
  const orig = runs.delete;
  runs.delete = async (k) => { t += 6_000; return orig(k); }; // each batch of 10 "takes" 6 s of fake clock
  const res = await sweep({ openStore: (n) => (n === 'runs' ? runs : fakeStore({})), now: () => t, budgetMs: 25_000 });
  assert.equal(res.incomplete, true);
  assert.ok(runs.m.size > 0 && runs.m.size < 50, `left ${runs.m.size}`);
});

test('the rules cover the stores in the retention table and use the documented ages', () => {
  const by = (s, p = '') => RULES.find((r) => r.store === s && (r.prefix ?? '') === p);
  assert.equal(by('runs').maxAgeDays, 30);
  assert.equal(by('attempts').maxAgeDays, 30);
  assert.equal(by('console', 'sessions/').maxAgeDays, 7);
  assert.equal(by('console', 'proposals/').maxAgeDays, 90);
  assert.ok(by('console', 'audit/').maxAgeDays >= 365);
  assert.ok(by('spend').maxAgeDays >= 395);
});
