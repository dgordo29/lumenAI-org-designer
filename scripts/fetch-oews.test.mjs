// Tests for scripts/fetch-oews.mjs. Offline: fetch is mocked with bodies in the documented v1
// response format (status, message[], Results[].series[].data[] with year/period/value/footnotes).
// Run: node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildSeriesList, batches, parseBody, toEntry, run } from './fetch-oews.mjs';

const plan = JSON.parse(await readFile(new URL('../docs/data/oews-series-plan.json', import.meta.url), 'utf8'));

test('D-19: 44 occupations x 12 areas fit the v1 daily limit', () => {
  assert.equal(plan.occupations.length, 44);
  for (const soc of ['11-9141', '49-9071', '41-9022', '41-9021']) assert.ok(plan.occupations.some((o) => o.soc === soc), soc);
  const cells = buildSeriesList(plan);
  assert.equal(cells.length, 528);
  assert.equal(new Set(cells.map((c) => c.id)).size, 528);
  const queries = batches(cells, 25).length + 1; // + probe
  assert.equal(queries, 23);
  assert.ok(queries <= plan.api.maxQueriesPerDay);
  const required = cells.filter((c) => c.areaType !== 'N');
  assert.equal(batches(required, 25).length + 1, 21);
});

test('required areas are fetched first, national last', () => {
  const cells = buildSeriesList(plan);
  assert.equal(cells.at(-1).areaType, 'N');
  assert.equal(cells[0].areaType, 'M');
});

test('series IDs follow the OEWS format', () => {
  const tampa = buildSeriesList(plan).find((c) => c.areaCode === '0045300' && c.soc === '43-3031');
  assert.equal(tampa.id, 'OEUM004530000000043303108');
});

const obs = (value, footnotes = [{}]) => ({ year: '2025', period: 'A01', periodName: 'Annual', latest: 'true', value, footnotes });

test('parseBody handles published, suppressed and missing cells', () => {
  const m = parseBody({ status: 'REQUEST_SUCCEEDED', message: [], Results: [{ series: [
    { seriesID: 'A', data: [obs('24.36')] },
    { seriesID: 'B', data: [obs('-', [{ code: '8', text: 'Estimate not released' }])] },
    { seriesID: 'C', data: [] },
  ] }] });
  assert.deepEqual([m.get('A').published, m.get('A').value], [true, 24.36]);
  assert.equal(m.get('B').reason, 'suppressed');
  assert.equal(m.get('C').reason, 'no-data');
  assert.throws(() => parseBody({ status: 'REQUEST_NOT_PROCESSED', message: ['daily threshold'] }), /failed/);
});

test('D-04: derived monthly and annual from hourly; annual-only derives hourly', () => {
  const cell = { id: 'X08', soc: '43-3031', title: 't', areaCode: '0045300', areaType: 'M', datatype: '08' };
  const e = toEntry(cell, { published: true, value: 24, year: '2025', footnoteCodes: [] }, { fetchedAt: 'now' });
  assert.equal(e.medianMonthly, 4159.92);
  assert.equal(e.medianAnnual, 49920);
  assert.deepEqual(e.derivedFields, ['medianMonthly', 'medianAnnual']);
  const a = toEntry({ ...cell, datatype: '13' }, { published: true, value: 52000, year: '2025', footnoteCodes: [] }, { fetchedAt: 'now' });
  assert.equal(a.medianHourly, 25);
  assert.deepEqual(a.derivedFields, ['medianHourly', 'medianMonthly']);
});

test('run(): spends at most 25 queries, fills annual-only cells from datatype 13', async () => {
  let calls = 0;
  const fetchImpl = async (url, init) => {
    calls++;
    const ids = init.method === 'GET' ? [url.split('/').pop()] : JSON.parse(init.body).seriesid;
    assert.ok(ids.length <= 25);
    const series = ids.map((id) => {
      const real = id.includes('419022'); // pretend real estate sales agents publish annual only
      if (id.endsWith('08')) return { seriesID: id, data: [real ? obs('-', [{ code: '8' }]) : obs('20.00')] };
      return { seriesID: id, data: [obs('52000')] };
    });
    return { ok: true, json: async () => ({ status: 'REQUEST_SUCCEEDED', message: [], Results: [{ series }] }) };
  };
  const snap = await run({ plan, fetchImpl, delayMs: 0, log: () => {} });
  assert.ok(calls <= 25, `calls=${calls}`);
  assert.equal(snap.queriesUsed, calls);
  assert.equal(snap.entries.length, 528);
  const agent = snap.entries.find((e) => e.soc === '41-9022' && e.areaCode === '0045300');
  assert.equal(agent.annualOnly, true);
  assert.equal(agent.medianHourly, 25);
  assert.equal(snap.complete, true);
});
