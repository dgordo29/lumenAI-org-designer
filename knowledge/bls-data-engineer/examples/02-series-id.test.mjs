// 02-series-id.test.mjs — node:test suite for 02-series-id.mjs.
// Shows: the builder reproduces the IDs used in the repo, rejects malformed input, and produces
// exactly 528 unique, valid IDs for the 44 SOCs x 12 areas (D-19) in docs/data/oews-series-plan.json.
// Run: node --test knowledge/bls-data-engineer/examples/02-series-id.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildSeriesId, parseSeriesId, isValidSeriesId, toOccCode } from './02-series-id.mjs';

const planUrl = new URL('../../../docs/data/oews-series-plan.json', import.meta.url);

test('Tampa bookkeeping clerks hourly median ID matches the documented layout', () => {
  const id = buildSeriesId({ areaType: 'M', areaCode: '0045300', soc: '43-3031', datatype: '08' });
  assert.equal(id, 'OEUM004530000000043303108');
  assert.equal(id.length, 25);
  const p = parseSeriesId(id);
  assert.deepEqual(
    [p.areaType, p.areaCode, p.industry, p.soc, p.datatype, p.datatypeName],
    ['M', '0045300', '000000', '43-3031', '08', 'Hourly median wage'],
  );
});

test('national and Florida statewide IDs', () => {
  assert.equal(buildSeriesId({ areaType: 'N', areaCode: '0000000', soc: '433031' }), 'OEUN000000000000043303108');
  assert.equal(buildSeriesId({ areaType: 'S', areaCode: '1200000', soc: '43-3031', datatype: '13' }), 'OEUS120000000000043303113');
});

test('rejects malformed input before a query is spent', () => {
  assert.throws(() => buildSeriesId({ areaType: 'X', areaCode: '0045300', soc: '43-3031' }), /areaType/);
  assert.throws(() => buildSeriesId({ areaType: 'M', areaCode: '45300', soc: '43-3031' }), /7 digits/);
  assert.throws(() => buildSeriesId({ areaType: 'N', areaCode: '1200000', soc: '43-3031' }), /0000000/);
  assert.throws(() => buildSeriesId({ areaType: 'M', areaCode: '0045300', soc: '43-3031', industry: '541200' }), /cross-industry/);
  assert.throws(() => buildSeriesId({ areaType: 'M', areaCode: '0045300', soc: '43-3030' }), /not a detailed/);
  assert.throws(() => buildSeriesId({ areaType: 'M', areaCode: '0045300', soc: '43-3031', datatype: '18' }), /datatype/);
  assert.throws(() => toOccCode('43.3031'), /SOC/);
  assert.equal(isValidSeriesId('oeum004530000000043303108'), false); // lower case
  assert.equal(isValidSeriesId('OEUM00453000000004330310'), false); // 24 chars
  assert.equal(isValidSeriesId('LAUCN040010000000005'), false); // another survey
});

test('the repo plan yields 528 unique valid hourly-median IDs (44 SOCs x 12 areas, D-19)', async () => {
  const plan = JSON.parse(await readFile(planUrl, 'utf8'));
  assert.equal(plan.occupations.length, 44);
  // D-19 additions for the D-15 sample company's human roles
  for (const soc of ['11-9141', '49-9071', '41-9022', '41-9021']) {
    assert.ok(plan.occupations.some((o) => o.soc === soc), `${soc} missing from the plan`);
  }
  assert.equal(plan.areas.length, 12);
  const ids = plan.areas.flatMap((a) =>
    plan.occupations.map((o) => buildSeriesId({ areaType: a.areaType, areaCode: a.areaCode, soc: o.soc, datatype: '08' })),
  );
  assert.equal(new Set(ids).size, 528);
  assert.ok(ids.every(isValidSeriesId));
  // the plan's oewsOccCode must equal the SOC without the hyphen
  for (const o of plan.occupations) assert.equal(toOccCode(o.soc), o.oewsOccCode);
});

// Verified: node --test 02-series-id.test.mjs → 4 passed, 0 failed (Node v22.23.5), 2026-12-11 (re-run for the 44-occupation plan, D-19)
