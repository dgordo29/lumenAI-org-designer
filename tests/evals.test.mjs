// Structure checks for the eval set (D-46). Run: node --test tests/*.test.mjs
// These are offline checks on the case files only; the live eval run (real Claude calls,
// spend-capped) is a separate nightly job (doc 07 §3.4) and is not built yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('./evals/businesses/', import.meta.url);
const plan = JSON.parse(readFileSync(new URL('../docs/data/oews-series-plan.json', import.meta.url)));
const metroCodes = new Set(plan.areas.map((a) => a.areaCode));
const socCodes = new Set(plan.occupations.map((o) => o.soc ?? o.socCode ?? `${o.oewsOccCode.slice(0, 2)}-${o.oewsOccCode.slice(2)}`));
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

test('eval set has at least the Delray Beach case (D-46)', () => {
  assert.ok(files.includes('pm-delray-14.json'));
});

for (const f of files) {
  const c = JSON.parse(readFileSync(new URL(f, dir)));
  const flags = c.regexFlags ?? '';
  const patterns = [];
  JSON.stringify(c, (k, v) => { if (/pattern/i.test(k)) patterns.push(...[].concat(v)); return v; });

  test(`${f}: id matches file name and main description is 80-6,000 characters (D-48)`, () => {
    assert.equal(`${c.id}.json`, f);
    assert.ok(c.description.length >= 80 && c.description.length <= 6000, `length ${c.description.length}`);
  });
  test(`${f}: every regex pattern compiles in JavaScript`, () => {
    assert.ok(patterns.length > 0);
    for (const p of patterns) assert.doesNotThrow(() => new RegExp(p, flags), p);
  });
  test(`${f}: variants are unique and their lengths match their expectations`, () => {
    const ids = (c.variants ?? []).map((v) => v.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const v of c.variants ?? []) {
      const rejected = v.expect?.rejectedAtInput === true;
      assert.equal(v.description.length < 80, rejected, `${v.id}: length ${v.description.length}`);
    }
  });
  test(`${f}: expected metro and SOC codes exist in the wage plan (D-19)`, () => {
    if (c.facts?.expectedMetroAreaCode) assert.ok(metroCodes.has(c.facts.expectedMetroAreaCode));
    for (const m of c.mistakes ?? []) for (const s of m.check?.socCodes ?? []) assert.ok(socCodes.has(s), s);
  });
}

test('pm-delray-14: all 13 of Rosa\'s mistakes are present, in order, with checks (D-46)', () => {
  const c = JSON.parse(readFileSync(new URL('pm-delray-14.json', dir)));
  assert.deepEqual(c.mistakes.map((m) => m.id), Array.from({ length: 13 }, (_, i) => `M${i + 1}`));
  assert.ok(!(c.proposedMistakes?.items ?? []).some((m) => m.id === 'M13'), 'M13 moved out of proposedMistakes');
  for (const m of c.mistakes) assert.ok(m.check?.type, `${m.id} has no check`);
  const variantIds = new Set(c.variants.map((v) => v.id));
  for (const id of c.mistakes.find((m) => m.id === 'M12').check.ids) assert.ok(variantIds.has(id), id);
});

test('pm-delray-14: owner facts are in the description, and the $500 limit is valid input (D-45, mistake 8)', () => {
  const c = JSON.parse(readFileSync(new URL('pm-delray-14.json', dir)));
  assert.match(c.description, /broker of record/);
  assert.match(c.description, /Besides me there are 14/);
  assert.match(c.description, /about 600 units/);
  assert.match(c.description, /AppFolio/);
  assert.match(c.description, /\$500/);
  assert.equal(c.facts.propertyManagementSystem.connectorStatus, 'unverified');
  assert.equal(c.form.metroAreaCode, null, 'dropdown blank, so the place hint decides (mistake 3)');
  const m8 = c.mistakes.find((m) => m.id === 'M8');
  assert.equal(m8.check.inputAccepted, true);
  assert.equal(m8.check.outputCurrencyHits, 0);
});

test('pm-delray-14: M9 paid hours = 14 x 173.33 (D-04)', () => {
  const c = JSON.parse(readFileSync(new URL('pm-delray-14.json', dir)));
  assert.equal(c.mistakes.find((m) => m.id === 'M9').check.paidHoursPerMonth, Math.round(14 * 173.33 * 100) / 100);
});
