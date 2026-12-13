// Tests for scripts/fetch-oews.mjs. Offline only (D-38): api.bls.gov, www.bls.gov and paycrunch.co
// are never called. fetch is mocked with bodies in the documented v1 response format (status,
// message[], Results[].series[].data[] with year/period/value/footnotes); OEWS files are tiny
// zip/xlsx fixtures built in memory; PayCrunch uses the shape recorded in docs/02 §8.2.
// Run: node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';
import {
  buildSeriesList, batches, parseBody, toEntry, run, fetchFromApi, makeClient, backoff,
  unzip, xlsxRows, oewsValue, entriesFromOewsRows, entriesFromPaycrunch, report,
  DailyThresholdError, BudgetSpentError,
} from './fetch-oews.mjs';

const plan = JSON.parse(await readFile(new URL('../docs/data/oews-series-plan.json', import.meta.url), 'utf8'));
const noSleep = async () => {};
const quiet = () => {};
const obs = (value, footnotes = [{}]) => ({ year: '2025', period: 'A01', periodName: 'Annual', latest: 'true', value, footnotes });
const ok = (series) => ({ ok: true, status: 200, json: async () => ({ status: 'REQUEST_SUCCEEDED', message: [], Results: [{ series }] }) });
const idsOf = (url, init) => (init.method === 'GET' ? [url.split('/').pop()] : JSON.parse(init.body).seriesid);
/** A mock BLS that answers every series with a published value (annual 52000 for datatype 13). */
const allPublished = (hourly = '20.00') => async (url, init) => ok(idsOf(url, init).map((id) => ({ seriesID: id, data: [obs(id.endsWith('13') ? '52000' : hourly)] })));

// ---------- plan and series IDs ----------

test('D-19/D-38: 44 occupations x 12 required areas = 23 of 25 daily v1 queries', () => {
  assert.equal(plan.occupations.length, 44);
  for (const soc of ['11-9141', '49-9071', '41-9022', '41-9021']) assert.ok(plan.occupations.some((o) => o.soc === soc), soc);
  const cells = buildSeriesList(plan);
  assert.equal(cells.length, 528);
  assert.equal(new Set(cells.map((c) => c.id)).size, 528);
  assert.equal(batches(cells, 25).length + 1, 23);
});

test('D-38: national and Florida statewide are both required (every area is)', () => {
  const national = plan.areas.find((a) => a.areaType === 'N');
  const florida = plan.areas.find((a) => a.areaType === 'S');
  assert.equal(national.required, true);
  assert.equal(florida.required, true);
  assert.ok(plan.areas.every((a) => a.required === true));
  assert.equal(plan.budget.areasRequired, 12);
});

test('metros are fetched first, then Florida, national last', () => {
  const cells = buildSeriesList(plan);
  assert.equal(cells[0].areaType, 'M');
  assert.equal(cells.at(-1).areaType, 'N');
  assert.equal(cells.findIndex((c) => c.areaType === 'S'), 440);
});

test('series IDs follow the OEWS format (Miami 43-3031 hourly median)', () => {
  const miami = buildSeriesList(plan).find((c) => c.areaCode === '0033100' && c.soc === '43-3031');
  assert.equal(miami.id, 'OEUM003310000000043303108');
});

// ---------- parsing and derived math ----------

test('parseBody handles published, suppressed and missing cells; threshold is its own error', () => {
  const m = parseBody({ status: 'REQUEST_SUCCEEDED', message: [], Results: [{ series: [
    { seriesID: 'A', data: [obs('24.18')] },
    { seriesID: 'B', data: [obs('-', [{ code: '8', text: 'Estimate not released' }])] },
    { seriesID: 'C', data: [] },
  ] }] });
  assert.deepEqual([m.get('A').published, m.get('A').value], [true, 24.18]);
  assert.equal(m.get('B').reason, 'suppressed');
  assert.equal(m.get('C').reason, 'no-data');
  assert.throws(() => parseBody({ status: 'REQUEST_NOT_PROCESSED', message: ['daily threshold'] }), DailyThresholdError);
  assert.throws(() => parseBody({ status: 'REQUEST_FAILED', message: ['bad'] }), /failed/);
});

test('D-04/D-39: $24.18/h -> $4,191.12/month and $50,294.40/year, both derived', () => {
  const cell = { id: 'OEUM003310000000043303108', soc: '43-3031', title: 't', areaCode: '0033100', areaType: 'M', datatype: '08' };
  const e = toEntry(cell, { published: true, value: 24.18, year: '2025', footnoteCodes: [] }, { fetchedAt: 'now' });
  assert.equal(e.medianMonthly, 4191.12);
  assert.equal(e.medianAnnual, 50294.4);
  assert.deepEqual(e.derivedFields, ['medianMonthly', 'medianAnnual']);
});

test('D-37: annual-only cell derives hourly = annual / 2,080, labeled derived', () => {
  const cell = { id: 'X13', soc: '41-9022', title: 't', areaCode: '0033100', areaType: 'M', datatype: '13' };
  const a = toEntry(cell, { published: true, value: 50300, year: '2025', footnoteCodes: [] }, { fetchedAt: 'now' });
  assert.equal(a.medianHourly, 24.18);
  assert.equal(a.medianAnnual, 50300);
  assert.equal(a.annualOnly, true);
  assert.deepEqual(a.derivedFields, ['medianHourly', 'medianMonthly']);
});

// ---------- retries and backoff (D-38) ----------

test('backoff is 2 s, 4 s, 8 s with at most 25% jitter', () => {
  assert.deepEqual([0, 1, 2].map((i) => backoff(i, () => 0)), [2000, 4000, 8000]);
  assert.deepEqual([0, 1, 2].map((i) => backoff(i, () => 1)), [2500, 5000, 10000]);
});

test('429 then 200: retried after backoff, both attempts count against the budget', async () => {
  const waits = [];
  let n = 0;
  const fetchImpl = async () => (++n === 1 ? { ok: false, status: 429 } : ok([{ seriesID: 'S', data: [obs('10.00')] }]));
  const c = makeClient({ endpoint: 'https://x/', budget: 25, fetchImpl, delayMs: 0, sleep: async (ms) => waits.push(ms), random: () => 0 });
  const m = await c.request({ method: 'GET' });
  assert.equal(m.get('S').value, 10);
  assert.equal(c.used, 2);
  assert.deepEqual(waits, [2000]);
});

test('network errors and 5xx are retried; 4 failed attempts give up', async () => {
  let n = 0;
  const flaky = async () => { n++; if (n === 1) throw new TypeError('fetch failed'); if (n === 2) return { ok: false, status: 503 }; return ok([]); };
  const c1 = makeClient({ endpoint: 'https://x/', budget: 25, fetchImpl: flaky, delayMs: 0, sleep: noSleep });
  await c1.request({ method: 'GET' });
  assert.equal(c1.used, 3);
  const down = makeClient({ endpoint: 'https://x/', budget: 25, fetchImpl: async () => ({ ok: false, status: 502 }), delayMs: 0, sleep: noSleep });
  await assert.rejects(down.request({ method: 'GET' }), /502 from api\.bls\.gov after 4 attempts/);
  assert.equal(down.used, 4);
});

test('a 4xx other than 429 is not retried', async () => {
  let n = 0;
  const c = makeClient({ endpoint: 'https://x/', budget: 25, fetchImpl: async () => { n++; return { ok: false, status: 403 }; }, delayMs: 0, sleep: noSleep });
  await assert.rejects(c.request({ method: 'GET' }), /HTTP 403/);
  assert.equal(n, 1);
});

test('retries never exceed the daily budget', async () => {
  const c = makeClient({ endpoint: 'https://x/', budget: 2, fetchImpl: async () => ({ ok: false, status: 500 }), delayMs: 0, sleep: noSleep });
  await assert.rejects(c.request({ method: 'GET' }), BudgetSpentError);
  assert.equal(c.used, 2);
});

test('a daily-threshold body stops at once, is not retried, and leaves a cursor', async () => {
  let calls = 0;
  const fetchImpl = async (url, init) => {
    calls++;
    if (calls <= 5) return allPublished()(url, init);
    return { ok: true, status: 200, json: async () => ({ status: 'REQUEST_NOT_PROCESSED', message: ['daily threshold for total number of requests reached'] }) };
  };
  const r = await run({ plan, fetchImpl, delayMs: 0, sleep: noSleep, log: quiet });
  assert.equal(calls, 6);
  assert.equal(r.snapshot, null);
  assert.equal(r.stopReason, 'daily-threshold');
  assert.equal(r.cursor.pending.length, 528 - 4 * 25);
  assert.equal(r.cursor.entries.length, 100);
});

// ---------- resume cursor (D-38) ----------

test('budget spent mid-run -> cursor; next UTC day resumes without a probe and completes', async () => {
  const day1 = new Date('2026-12-12T11:17:00Z');
  const tight = { ...plan, api: { ...plan.api, maxQueriesPerDay: 10 } };
  const r1 = await run({ plan: tight, fetchImpl: allPublished(), now: day1, delayMs: 0, sleep: noSleep, log: quiet });
  assert.equal(r1.snapshot, null);
  assert.equal(r1.used, 10);
  assert.equal(r1.cursor.queriesUsed, 10);
  assert.equal(r1.cursor.entries.length, 9 * 25);
  assert.equal(r1.cursor.pending.length, 528 - 225);

  // Same UTC day: the 10 queries already used still count, so nothing more is sent.
  let sameDayCalls = 0;
  const r1b = await run({ plan: tight, cursor: r1.cursor, fetchImpl: async (u, i) => { sameDayCalls++; return allPublished()(u, i); }, now: new Date('2026-12-12T20:00:00Z'), delayMs: 0, sleep: noSleep, log: quiet });
  assert.equal(sameDayCalls, 0);
  assert.equal(r1b.cursor.pending.length, 528 - 225);

  let probes = 0;
  const day2 = async (url, init) => { if (init.method === 'GET') probes++; return allPublished()(url, init); };
  const r2 = await run({ plan: tight, cursor: r1.cursor, fetchImpl: day2, now: new Date('2026-12-13T11:17:00Z'), delayMs: 0, sleep: noSleep, log: quiet });
  assert.equal(r2.snapshot, null);                  // 303 left needs 13 queries > 10
  assert.equal(probes, 0);
  const r3 = await run({ plan: tight, cursor: r2.cursor, fetchImpl: allPublished(), now: new Date('2026-12-14T11:17:00Z'), delayMs: 0, sleep: noSleep, log: quiet });
  assert.ok(r3.snapshot, 'third day completes');
  assert.equal(r3.cursor, null);
  assert.equal(r3.snapshot.entries.length, 528);
  assert.ok(r3.snapshot.entries.every((e) => e.published && e.source === 'bls-api-v1'));
});

test('run(): at most 25 queries; annual-only cells filled from datatype 13 (D-37)', async () => {
  let calls = 0;
  const fetchImpl = async (url, init) => {
    calls++;
    const series = idsOf(url, init).map((id) => {
      const annualOnly = id.includes('419022');
      if (id.endsWith('08')) return { seriesID: id, data: [annualOnly ? obs('-', [{ code: '8' }]) : obs('20.00')] };
      return { seriesID: id, data: [obs('52000')] };
    });
    return ok(series);
  };
  const r = await run({ plan, fetchImpl, delayMs: 0, sleep: noSleep, log: quiet });
  assert.ok(calls <= 25, `calls=${calls}`);
  assert.equal(r.snapshot.queriesUsed, calls);
  const agent = r.snapshot.entries.find((e) => e.soc === '41-9022' && e.areaCode === '0033100');
  assert.equal(agent.annualOnly, true);
  assert.equal(agent.medianHourly, 25);
  assert.equal(r.snapshot.complete, true);
});

// ---------- D-06 fallback 1: OEWS downloadable files ----------

/** Build a zip (deflate) from {name: string}. Local headers + central directory, CRC unchecked by unzip(). */
function makeZip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text));
    const nameBuf = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(Buffer.byteLength(text), 22); lh.writeUInt16LE(nameBuf.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(Buffer.byteLength(text), 24); ch.writeUInt16LE(nameBuf.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, nameBuf, data); centrals.push(ch, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** Minimal xlsx: shared strings for text, inline numbers for values. rows: array of arrays. */
function makeXlsx(rows) {
  const strings = [];
  const si = (s) => { let i = strings.indexOf(s); if (i < 0) { strings.push(s); i = strings.length - 1; } return i; };
  const col = (i) => String.fromCharCode(65 + i);
  const sheetRows = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => typeof v === 'number'
    ? `<c r="${col(ci)}${ri + 1}"><v>${v}</v></c>`
    : `<c r="${col(ci)}${ri + 1}" t="s"><v>${si(String(v))}</v></c>`).join('')}</row>`).join('');
  return makeZip({
    'xl/sharedStrings.xml': `<?xml version="1.0"?><sst>${strings.map((s) => `<si><t>${s.replace(/&/g, '&amp;')}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0"?><worksheet><sheetData>${sheetRows}</sheetData></worksheet>`,
  });
}

const HEADER = ['AREA', 'AREA_TITLE', 'NAICS', 'I_GROUP', 'OCC_CODE', 'OCC_TITLE', 'H_MEDIAN', 'A_MEDIAN'];
const cellsFor = (pairs) => buildSeriesList(plan).filter((c) => pairs.some(([soc, area]) => c.soc === soc && c.areaCode === area));

test('unzip + xlsxRows read a workbook; missing headers fail loudly', () => {
  const rows = xlsxRows(unzip(makeXlsx([['Field notes'], HEADER, ['33100', 'Miami', '000000', 'cross-industry', '43-3031', 'Bookkeeping', 24.18, '50,300']])));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].OCC_CODE, '43-3031');
  assert.equal(rows[0].A_MEDIAN, '50,300');
  assert.throws(() => xlsxRows(unzip(makeXlsx([['AREA', 'OCC_CODE', 'H_MEDIAN'], ['33100', '43-3031', 1]]))), /missing the A_MEDIAN column/);
});

test('OEWS special values: * is not available, # is top-coded, commas are stripped', () => {
  assert.deepEqual(oewsValue('*'), { value: null });
  assert.deepEqual(oewsValue('#'), { value: null, topCoded: true });
  assert.deepEqual(oewsValue('50,300'), { value: 50300 });
  assert.deepEqual(oewsValue(''), { value: null });
});

test('OEWS file rows fill metro, state and national cells with source oews-xlsx', () => {
  const cells = cellsFor([['43-3031', '0033100'], ['41-9022', '0033100'], ['43-4171', '0033100'], ['43-3031', '1200000'], ['43-3031', '0000000']]);
  const ma = xlsxRows(unzip(makeXlsx([HEADER,
    ['33100', 'Miami', '000000', 'cross-industry', '43-3031', 'Bookkeeping', 24.18, 50300],
    ['33100', 'Miami', '000000', 'cross-industry', '41-9022', 'RE agents', '*', '61,000'],
    ['33100', 'Miami', '000000', 'cross-industry', '43-4171', 'Receptionists', '*', '*'],
    ['33100', 'Miami', '523000', '4-digit', '43-3031', 'Bookkeeping (industry row)', 99, 99],
  ])));
  const got = entriesFromOewsRows(ma, 'ma', cells, { fetchedAt: 'now', dataYear: '2025' });
  assert.equal(got.get('43-3031|0033100').medianHourly, 24.18);
  assert.equal(got.get('43-3031|0033100').source, 'oews-xlsx');
  assert.equal(got.get('41-9022|0033100').annualOnly, true);
  assert.equal(got.get('41-9022|0033100').medianHourly, round2(61000 / 2080));
  assert.equal(got.get('43-4171|0033100').published, false);
  const st = entriesFromOewsRows([{ AREA: '12', OCC_CODE: '43-3031', H_MEDIAN: '22.50', A_MEDIAN: '46800' }], 'st', cells, { fetchedAt: 'now', dataYear: '2025' });
  assert.equal(st.get('43-3031|1200000').medianHourly, 22.5);
  const nat = entriesFromOewsRows([{ AREA: '99', OCC_CODE: '43-3031', H_MEDIAN: '23.04', A_MEDIAN: '47920' }], 'nat', cells, { fetchedAt: 'now', dataYear: '2025' });
  assert.equal(nat.get('43-3031|0000000').medianHourly, 23.04);
});
const round2 = (n) => Math.round(n * 100) / 100;

// ---------- D-06 fallback 2 (last): PayCrunch, Florida statewide only ----------

const paycrunch = (extra = {}) => ({ source_release: 'BLS OEWS May 2025', last_updated: '2026-10-10', license: 'CC-BY-4.0', attribution: 'Data: PayCrunch',
  occupations: [
    { soc: '43-3031', bls_title: 'Bookkeeping', areas: [{ area: 'Georgia', median: 47000 }, { area: 'Florida', median: 46800, p90: 64000, employment: 70000 }] },
    { soc: '43-4171', areas: [{ area: 'Florida', median: 38000, estimated: true }] },
  ], ...extra });

test('PayCrunch fills Florida statewide only, derived and labeled lower fidelity', () => {
  const cells = cellsFor([['43-3031', '1200000'], ['43-3031', '0033100'], ['43-4171', '1200000']]);
  const got = entriesFromPaycrunch(paycrunch(), cells, { fetchedAt: 'now', releaseLabel: 'May 2025' });
  assert.equal(got.size, 1);
  const e = got.get('43-3031|1200000');
  assert.equal(e.source, 'paycrunch-state');
  assert.equal(e.lowerFidelity, true);
  assert.equal(e.medianHourly, 22.5);
  assert.deepEqual(e.derivedFields, ['medianHourly', 'medianMonthly']);
  assert.ok(!got.has('43-3031|0033100'), 'never fills metro cells');
  assert.ok(!got.has('43-4171|1200000'), 'estimated rows refused');
});

test('PayCrunch from an older release or marked as estimates is refused', () => {
  const cells = cellsFor([['43-3031', '1200000']]);
  assert.throws(() => entriesFromPaycrunch(paycrunch({ source_release: 'BLS OEWS May 2024' }), cells, { fetchedAt: 'now', releaseLabel: 'May 2025' }), /not May 2025/);
  assert.throws(() => entriesFromPaycrunch(paycrunch({ source_release: 'PayCrunch estimate' }), cells, { fetchedAt: 'now', releaseLabel: 'May 2025' }), /estimated/);
});

// ---------- end to end with the API blocked ----------

test('API blocked (403): OEWS files then PayCrunch complete the snapshot; report names the sources', async () => {
  const header = HEADER;
  const rowsFor = (area, kind) => plan.occupations.filter((o) => !(kind === 'st' && o.soc === '43-3031'))
    .map((o) => [area, 'x', '000000', 'cross-industry', o.soc, o.title, 20, 41600]);
  const maRows = plan.areas.filter((a) => a.areaType === 'M').flatMap((a) => rowsFor(a.cbsa, 'ma'));
  const fallbacks = {
    oewsFiles: async () => [
      { kind: 'ma', buffer: makeXlsx([header, ...maRows]) },
      { kind: 'st', buffer: makeXlsx([header, ...rowsFor('12', 'st')]) },
      { kind: 'nat', buffer: makeXlsx([header, ...rowsFor('99', 'nat')]) },
    ],
    paycrunch: async () => paycrunch(),
  };
  const r = await run({ plan, fetchImpl: async () => ({ ok: false, status: 403 }), delayMs: 0, sleep: noSleep, log: quiet, fallbacks });
  assert.ok(r.snapshot, 'complete from fallbacks');
  assert.equal(r.used, 1);
  assert.equal(r.sources.oewsFiles, 527);
  assert.equal(r.sources.paycrunch, 1);
  const fl = r.snapshot.entries.find((e) => e.key === '43-3031|1200000');
  assert.equal(fl.source, 'paycrunch-state');
  const md = report(r.snapshot, null);
  assert.match(md, /oews-xlsx 527/);
  assert.match(md, /lower fidelity/);
});

test('with no fallbacks and the API down, the snapshot is not replaced and a cursor is kept', async () => {
  const r = await run({ plan, fetchImpl: async () => ({ ok: false, status: 503 }), delayMs: 0, sleep: noSleep, log: quiet });
  assert.equal(r.snapshot, null);
  assert.equal(r.used, 4);
  assert.match(r.stopReason, /503/);
  assert.equal(r.cursor.pending.length, 528);
});

test('fetchFromApi skips the probe when resuming', async () => {
  const methods = [];
  const cursor = { dataYear: '2025', utcDay: '2026-12-11', queriesUsed: 5, pending: buildSeriesList(plan).slice(0, 25).map((c) => c.id), need13: [], entries: [] };
  await fetchFromApi({ plan, cursor, now: new Date('2026-12-12T00:00:00Z'), fetchImpl: async (u, i) => { methods.push(i.method); return allPublished()(u, i); }, delayMs: 0, sleep: noSleep });
  assert.deepEqual(methods, ['POST']);
});

// ---------- one schema for the script and the app (data/wages-snapshot.json, wages.ts) ----------

test('script output is read by wages.ts: seed false, areaName on every entry, all 528 cells resolve at metro level', async () => {
  const { createWageLookup } = await import('../netlify/functions/_lib/wages.ts');
  const r = await run({ plan, fetchImpl: allPublished('20.00'), delayMs: 0, sleep: noSleep, log: quiet });
  assert.equal(r.snapshot.seed, false);
  assert.ok(r.snapshot.entries.every((e) => typeof e.areaName === 'string' && e.areaName.length > 0));
  const lookup = createWageLookup(r.snapshot);
  assert.equal(lookup.info().seed, false);
  for (const area of plan.areas) for (const occ of plan.occupations.slice(0, 3)) {
    const w = lookup.wage(occ.soc, area.areaCode);
    assert.equal(w.hourlyMedian, 20);
    assert.equal(w.monthlyDerived, 3466.6);   // 20 x 173.33 (derived)
    assert.equal(w.fallbackLevel, area.areaType === 'M' ? 'metro' : area.areaType === 'S' ? 'florida-statewide' : 'national');
  }
});

// Reads the fixed copy of the first shipped seed (tests/fixtures/wages/), not data/wages-snapshot.json, which the refresh replaces.
test('the seed snapshot as first shipped is valid, marked seed, holds only the two recorded values (Miami, Tampa), and works as "previous" in report()', async () => {
  const { parseSnapshot } = await import('../netlify/functions/_lib/wages.ts');
  const seed = parseSnapshot(JSON.parse(await readFile(new URL('../tests/fixtures/wages/seed-snapshot.json', import.meta.url), 'utf8')));
  assert.equal(seed.seed, true);
  assert.equal(seed.complete, false);
  assert.deepEqual(seed.entries.map((e) => [e.seriesId, e.medianHourly]), [['OEUM003310000000043303108', 24.18], ['OEUM004530000000043303108', 24.08]]);
  const r = await run({ plan, previous: seed, fetchImpl: allPublished('24.18'), delayMs: 0, sleep: noSleep, log: quiet });
  assert.ok(r.snapshot, 'a seed never blocks the first real refresh');   // mock answers 24.18 everywhere, so only Tampa (24.08) differs
  assert.match(report(r.snapshot, seed), /Changed hourly medians vs previous snapshot: 1/);
});
