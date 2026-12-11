// 01-fetch-oews-v1.test.mjs — offline tests for 01-fetch-oews-v1.mjs (no network, no key).
//
// DOCUMENTED-FORMAT SAMPLE, NOT REAL DATA. The response objects below are built from the v1 response
// format published at https://www.bls.gov/developers/api_signature.htm (status, responseTime, message[],
// Results[].series[].{seriesID, data[].{year, period, periodName, value, footnotes[]}}) and the
// "latest" flag / A01 "Annual" period shown at https://www.bls.gov/developers/api_signature_v2.htm.
// The wage value "20.00" is a round placeholder chosen to make the math obvious; it is NOT the BLS
// median for Tampa bookkeeping clerks. Footnote codes 5 and 8 come from
// https://download.bls.gov/pub/time.series/oe/oe.footnote. The "No Data Available" and
// "Invalid Series" message forms come from https://www.bls.gov/developers/api_faqs.htm.
//
// Run: node --test knowledge/bls-data-engineer/examples/01-fetch-oews-v1.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseV1Response, toSnapshotEntry, fetchSeriesV1, BlsError } from './01-fetch-oews-v1.mjs';

const ID = 'OEUM004530000000043303108';
const sample = (data, extra = {}) => ({
  status: 'REQUEST_SUCCEEDED',
  responseTime: 16,
  message: [],
  Results: [{ series: [{ seriesID: ID, data }] }],
  ...extra,
});
const obs = (value, footnotes = [{}]) => ({ year: '2025', period: 'A01', periodName: 'Annual', latest: 'true', value, footnotes });

test('success → snapshot entry with derived monthly (x173.33) and annual (x2,080)', () => {
  const parsed = parseV1Response(sample([obs('20.00')]), ID);
  const e = toSnapshotEntry(ID, parsed, { fetchedAt: '2026-12-11T00:00:00Z' });
  assert.equal(e.published, true);
  assert.equal(e.soc, '43-3031');
  assert.equal(e.areaCode, '0045300');
  assert.equal(e.medianHourly, 20);
  assert.equal(e.medianMonthly, 3466.6); // 20 x 173.33
  assert.equal(e.medianAnnual, 41600); // 20 x 2,080
  assert.equal(e.derived, true);
  assert.deepEqual(e.derivedFields, ['medianMonthly', 'medianAnnual']);
  assert.equal(e.dataYear, '2025');
  assert.equal(e.source, 'bls-api-v1');
});

test('Results as an object (v2 "latest" sample shape) is also accepted', () => {
  const body = sample([obs('20.00')]);
  body.Results = body.Results[0];
  assert.equal(parseV1Response(body, ID).value, 20);
});

test('non-success status throws with the messages kept', () => {
  // The docs pages read only show REQUEST_SUCCEEDED; the failure status string below is illustrative.
  // The parser treats ANY status other than REQUEST_SUCCEEDED as a failed query.
  const body = { status: 'REQUEST_NOT_PROCESSED', message: ['(placeholder threshold message)'], Results: {} };
  assert.throws(() => parseV1Response(body, ID), (e) => e instanceof BlsError && e.messages.length === 1);
});

test('missing data: empty data[] with a "No Data Available" message → unpublished, no numbers', () => {
  const body = sample([], { message: [`No Data Available for Series ${ID} Year: 2025`] });
  const e = toSnapshotEntry(ID, parseV1Response(body, ID));
  assert.equal(e.published, false);
  assert.equal(e.unpublishedReason, 'no-data');
  assert.equal(e.medianHourly, null);
  assert.equal(e.medianMonthly, null);
  assert.equal(e.derived, false);
  // series absent altogether
  const none = { status: 'REQUEST_SUCCEEDED', message: [], Results: [{ series: [] }] };
  assert.equal(parseV1Response(none, ID).reason, 'series-missing');
  // invalid ID message form from the API FAQ
  const bad = sample([], { message: [`Invalid Series for Series ${ID}`] });
  assert.equal(parseV1Response(bad, ID).reason, 'invalid-series');
});

test('suppressed: footnote 8 "Estimate not released" or a non-numeric value → unpublished', () => {
  const f8 = parseV1Response(sample([obs('-', [{ code: '8', text: 'Estimate not released.' }])]), ID);
  assert.deepEqual([f8.published, f8.reason], [false, 'suppressed']);
  for (const v of ['-', '', '*']) {
    assert.equal(parseV1Response(sample([obs(v)]), ID).reason, 'suppressed');
  }
});

test('top-coded: footnote 5 keeps the value and flags it as a lower bound', () => {
  const p = parseV1Response(sample([obs('115.00', [{ code: '5', text: 'This wage is equal to or greater than $115.00 per hour or $239,200 per year.' }])]), ID);
  assert.equal(p.published, true);
  assert.equal(p.topCoded, true);
});

test('fetchSeriesV1: HTTP 429 → retryable BlsError; invalid ID never hits the network', async () => {
  const fake429 = async () => new Response('Too Many Requests', { status: 429 });
  await assert.rejects(fetchSeriesV1(ID, { fetchImpl: fake429 }), (e) => e.httpStatus === 429 && e.retryable === true);
  let called = false;
  const spy = async () => { called = true; return new Response('{}'); };
  await assert.rejects(fetchSeriesV1('oeum004530000000043303108', { fetchImpl: spy }), /invalid ID/);
  assert.equal(called, false);
  const ok = async (url) => {
    assert.equal(url, `https://api.bls.gov/publicAPI/v1/timeseries/data/${ID}`);
    return Response.json(sample([obs('20.00')]));
  };
  assert.equal((await fetchSeriesV1(ID, { fetchImpl: ok })).value, 20);
});

// Verified: node --test 01-fetch-oews-v1.test.mjs → 7 passed, 0 failed (Node v22.23.5), 2026-12-11
