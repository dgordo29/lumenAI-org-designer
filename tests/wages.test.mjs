// wages.ts + economics.ts behaviour beyond the golden cases (D-04, D-06, D-16, D-37, D-39).
// Fixtures only: nothing here calls BLS. Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { occupations, isCoveredSoc, createWageLookup, wage as bundledWage, snapshotInfo, AREAS, parseSnapshot, PENDING_NOTE } from '../netlify/functions/_lib/wages.ts';
import { modelCostUsd, estimateAgentMonthly, buildRoleEconomics, humanTaskComparison } from '../netlify/functions/_lib/economics.ts';
import { buildReportEconomics } from '../scripts/apply-economics-lib.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const plan = read('../docs/data/oews-series-plan.json');
const pricing = read('../data/pricing.json');
// The seed snapshot as first shipped (two recorded BLS values, every other cell pending). A fixed copy, so these tests
// keep passing after the wage refresh replaces data/wages-snapshot.json with real data.
const seedLookup = createWageLookup(read('./fixtures/wages/seed-snapshot.json'));
const seedWage = seedLookup.wage;

const entry = (soc, areaCode, over = {}) => ({
  key: `${soc}|${areaCode}`, seriesId: `S${soc}${areaCode}`, soc, title: 't', areaCode, areaType: AREAS[areaCode].type, areaName: AREAS[areaCode].name,
  source: 'bls-api-v1', dataYear: '2025', published: true, medianHourly: 20, topCoded: false, ...over,
});
const snap = (entries, over = {}) => ({ $schemaVersion: 1, generatedAt: '2026-01-01', release: { label: 'May 2025', apiYear: '2025' }, complete: true, entries, ...over });

test('areas in wages.ts match docs/data/oews-series-plan.json', () => {
  assert.deepEqual(Object.keys(AREAS).sort(), plan.areas.map((a) => a.areaCode).sort());
  for (const a of plan.areas) assert.equal(AREAS[a.areaCode].name, a.name);
});

test('seed snapshot: the recorded Miami 43-3031 value exists, with provenance and derived figures (D-39)', () => {
  const w = seedWage('43-3031', '0033100');
  assert.deepEqual([w.hourlyMedian, w.monthlyDerived, w.annualDerived], [24.18, 4191.12, 50294.4]);
  assert.equal(w.seriesId, 'OEUM003310000000043303108');
  assert.equal(w.dataYear, '2025');
  assert.equal(w.fallbackLevel, 'metro');
  assert.equal(w.status, 'published');
  assert.equal(w.derived, true);
  const info = seedLookup.info();
  assert.equal(info.seed, true);
  assert.equal(info.banner, PENDING_NOTE);
  assert.equal(info.publishedCells, 2);
});

test('seed snapshot: Tampa 43-3031 is the second recorded value (BLS API v1, retrieved 2026-12-12)', () => {
  const w = seedWage('43-3031', '0045300');
  assert.equal(w.hourlyMedian, 24.08);
  assert.equal(w.status, 'published');
  assert.equal(w.fallbackLevel, 'metro');
  assert.equal(w.monthlyDerived, 4173.79);  // 24.08 x 173.33 = 4,173.7864 (derived)
  assert.equal(w.annualDerived, 50086.4);   // 24.08 x 2,080 (derived)
  assert.equal(w.seriesId, 'OEUM004530000000043303108');
  assert.equal(w.dataYear, '2025');
});

test('seed snapshot: every other cell is pending, never guessed', () => {
  const w = seedWage('11-1021', '0033100');
  assert.equal(w.status, 'pending');
  assert.equal(w.hourlyMedian, null);
  assert.equal(w.monthlyDerived, null);
  assert.equal(w.seriesId, null);
  assert.match(w.note, /not loaded yet/);
  // The same SOC in Jacksonville must not borrow Miami's value.
  assert.equal(seedWage('43-3031', '0027260').hourlyMedian, null);
});

test('bundled snapshot (data/wages-snapshot.json): parses, and every published cell carries provenance and derived figures', () => {
  const raw = read('../data/wages-snapshot.json');
  const parsed = parseSnapshot(raw);
  const info = snapshotInfo();
  assert.ok(info.publishedCells >= 1);
  for (const e of parsed.entries.filter((x) => x.published)) {
    const w = bundledWage(e.soc, e.areaCode);
    assert.equal(w.status, 'published', e.key);
    assert.ok(w.seriesId && w.dataYear, e.key);
    assert.equal(w.monthlyDerived, Math.round(w.hourlyMedian * 173.33 * 100) / 100, e.key);
  }
});

test('fallback: metro -> Florida statewide -> national, each labeled', () => {
  const metroOk = createWageLookup(snap([entry('43-3031', '0033100', { medianHourly: 24.18 }), entry('43-3031', '1200000'), entry('43-3031', '0000000')]));
  assert.equal(metroOk.wage('43-3031', '0033100').fallbackLevel, 'metro');

  const suppressed = createWageLookup(snap([
    entry('43-3031', '0033100', { published: false, medianHourly: undefined, unpublishedReason: 'suppressed' }),
    entry('43-3031', '1200000', { medianHourly: 21 }), entry('43-3031', '0000000', { medianHourly: 22 })]));
  const fl = suppressed.wage('43-3031', '0033100');
  assert.equal(fl.fallbackLevel, 'florida-statewide');
  assert.equal(fl.hourlyMedian, 21);
  assert.equal(fl.areaName, 'Florida');
  assert.equal(fl.requestedAreaCode, '0033100');
  assert.match(fl.note, /not published by BLS.*Florida statewide/);

  const nat = createWageLookup(snap([entry('43-3031', '0033100', { published: false }), entry('43-3031', '1200000', { published: false }), entry('43-3031', '0000000', { medianHourly: 22 })]));
  const n = nat.wage('43-3031', '0033100');
  assert.deepEqual([n.fallbackLevel, n.hourlyMedian, n.areaCode], ['national', 22, '0000000']);
  assert.equal(n.monthlyDerived, 3813.26); // 22 x 173.33 = 3,813.26 (derived)
});

test('no value anywhere: suppressed (BLS says so) or pending (not fetched)', () => {
  const none = createWageLookup(snap([entry('43-3031', '0033100', { published: false }), entry('43-3031', '1200000', { published: false }), entry('43-3031', '0000000', { published: false })]));
  assert.equal(none.wage('43-3031', '0033100').status, 'suppressed');
  assert.equal(none.wage('43-3031', '0033100').fallbackLevel, 'none');
  assert.equal(none.wage('99-9999', '0033100').status, 'pending');
});

test('Florida area asks skip the metro level; unknown area goes straight to national with a note', () => {
  const s = createWageLookup(snap([entry('43-3031', '1200000', { medianHourly: 21 }), entry('43-3031', '0000000', { medianHourly: 22 })]));
  assert.equal(s.wage('43-3031', '1200000').fallbackLevel, 'florida-statewide');
  const u = s.wage('43-3031', '9999999');
  assert.equal(u.fallbackLevel, 'national');
  assert.match(u.note, /not one of the covered Florida areas/);
});

test('annual-only cell (D-37): hourly derived from the annual median and labeled', () => {
  const s = createWageLookup(snap([entry('41-9022', '0033100', { medianHourly: 24.18, medianAnnual: 50300, annualOnly: true })]));
  const w = s.wage('41-9022', '0033100');
  assert.equal(w.hourlyDerivedFromAnnual, true);
  assert.equal(w.annualDerived, 50300);        // the published annual is kept as is (D-37)
  assert.equal(w.monthlyDerived, 4191.59);     // 50,300 / 2,080 x 173.33 = 4,191.59 (unrounded hourly, D-04)
  assert.match(w.note, /annual \/ 2,080/);
});

test('third-party fallback is flagged lower fidelity', () => {
  const s = createWageLookup(snap([entry('43-3031', '1200000', { source: 'paycrunch-state', lowerFidelity: true })]));
  const w = s.wage('43-3031', '1200000');
  assert.equal(w.lowerFidelity, true);
  assert.equal(w.source, 'paycrunch-state');
});

test('snapshot is validated on read', () => {
  assert.throws(() => parseSnapshot({}), /invalid/);
  assert.throws(() => parseSnapshot(snap([entry('43-3031', '0033100', { medianHourly: -1 })])), /medianHourly/);
  assert.throws(() => parseSnapshot(snap([entry('43-3031', '0033100'), entry('43-3031', '0033100')])), /duplicate/);
  assert.throws(() => parseSnapshot(snap([entry('4303', '0033100')])), /soc/);
});

// ---- agent cost estimates ----
const workload = (over = {}) => ({
  roleId: 'R1', runtimeModel: 'claude-sonnet-5-5',
  agentTasksPerMonth: { low: 400, expected: 600, high: 800 },
  inputTokensPerTask: { low: 3000, expected: 4500, high: 6000 },
  outputTokensPerTask: { low: 1000, expected: 1750, high: 2500 },
  humanReviewMinutesPerMonth: { low: 120, expected: 180, high: 240 },
  oversightHoursPerMonth: { low: 0, expected: 1, high: 2 },
  assumptions: ['Penny assumption'], ...over,
});
const w25 = createWageLookup(snap([entry('43-3031', '0033100', { medianHourly: 25 })])).wage('43-3031', '0033100');
const pend = seedWage('11-1021', '0033100');

test('agent estimate: low/expected/high from step-5 workload, pricing.json and the approver wage', () => {
  const e = estimateAgentMonthly({ workload: workload(), models: pricing.models, pricingVersion: pricing.version, approverWage: w25 });
  // model: 6.40 / 15.90 (600 x (4,500 x 2 + 1,750 x 10) / 1e6) / 29.60; review: (min/60 + hours) x $25 = 50 / 100 / 150
  assert.deepEqual(e.breakdown.model, { low: 6.4, expected: 15.9, high: 29.6 });
  assert.deepEqual(e.breakdown.review, { low: 50, expected: 100, high: 150 });
  assert.deepEqual([e.low, e.expected, e.high], [56.4, 115.9, 179.6]);
  assert.equal(e.label, 'Estimate');
  assert.equal(e.reviewPriced, true);
  assert.equal(e.platformIncluded, false);
  assert.ok(e.low <= e.expected && e.expected <= e.high);
  assert.ok(e.assumptions.includes('Penny assumption'));
  assert.ok(e.assumptions.some((a) => /not included/.test(a)));
  assert.equal(e.wageSource.seriesId, w25.seriesId);
});

test('agent estimate: approver wage pending -> review left out and said so, never guessed', () => {
  const e = estimateAgentMonthly({ workload: workload(), models: pricing.models, pricingVersion: pricing.version, approverWage: pend });
  assert.equal(e.reviewPriced, false);
  assert.equal(e.breakdown.review, null);
  assert.deepEqual([e.low, e.expected, e.high], [6.4, 15.9, 29.6]);
  assert.ok(e.assumptions.some((a) => /not priced/.test(a)));
});

test('agent estimate: platform range included only when supplied; zero volume costs nothing', () => {
  const e = estimateAgentMonthly({ workload: workload(), models: pricing.models, pricingVersion: pricing.version, approverWage: w25, platformMonthly: { low: 10, high: 30 } });
  assert.deepEqual(e.breakdown.platform, { low: 10, expected: 20, high: 30 });
  assert.deepEqual([e.low, e.expected, e.high], [66.4, 135.9, 209.6]);
  const zero = workload({ agentTasksPerMonth: { low: 0, expected: 0, high: 0 }, humanReviewMinutesPerMonth: { low: 0, expected: 0, high: 0 }, oversightHoursPerMonth: { low: 0, expected: 0, high: 0 } });
  const z = estimateAgentMonthly({ workload: zero, models: pricing.models, pricingVersion: pricing.version, approverWage: w25 });
  assert.deepEqual([z.low, z.expected, z.high], [0, 0, 0]);
});

test('agent estimate: unknown model is refused (D-33); negative inputs are refused', () => {
  assert.throws(() => estimateAgentMonthly({ workload: workload({ runtimeModel: 'claude-fable-5' }), models: pricing.models, pricingVersion: 'x', approverWage: w25 }), /not in pricing/);
  assert.throws(() => estimateAgentMonthly({ workload: workload({ agentTasksPerMonth: { low: -1, expected: 1, high: 2 } }), models: pricing.models, pricingVersion: 'x', approverWage: w25 }), /tasks/);
});

test('human task comparison: hours x median hourly; pending wage gives null, not a guess', () => {
  const tasks = [{ occurrencesPerMonth: 120, minutesPerOccurrence: 15 }, { occurrencesPerMonth: 60, minutesPerOccurrence: 30 }];
  const w = createWageLookup(snap([entry('43-3031', '0033100', { medianHourly: 24.18 })])).wage('43-3031', '0033100');
  const c = humanTaskComparison(tasks, w);
  assert.deepEqual([c.hoursPerMonth, c.monthly, c.fullTimeMonthlyDerived, c.annualDerived], [60, 1450.8, 4191.12, 50294.4]);
  const p = humanTaskComparison(tasks, pend);
  assert.deepEqual([p.monthly, p.fullTimeMonthlyDerived], [null, null]);
});

test('no banned copy (D-16) in generated labels and assumptions', () => {
  const e = estimateAgentMonthly({ workload: workload(), models: pricing.models, pricingVersion: pricing.version, approverWage: w25 });
  const text = JSON.stringify([e, humanTaskComparison([], w25), PENDING_NOTE]);
  assert.doesNotMatch(text, /\bsav(e|es|ing|ings)\b|replace your staff|headcount reduction/i);
});

test('pricing.json: sourced, and holds every crew and console model', () => {
  assert.match(pricing.source, /^https:\/\/platform\.claude\.com\//);
  assert.ok(pricing.retrievedOn);
  for (const m of ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5']) {
    assert.ok(pricing.models[m].inPerM > 0 && pricing.models[m].outPerM > pricing.models[m].inPerM, m);
  }
  assert.ok(!Object.keys(pricing.models).some((k) => /fable/i.test(k)), 'no fable model (D-10)');
});

test('buildRoleEconomics + buildReportEconomics fill the economics section from fixtures', async () => {
  const fixtureSnap = snap([entry('43-3031', '0033100', { medianHourly: 24.18 })], { seed: true });
  const report = { economicsInputs: {
    areaCode: '0033100',
    step5: { roleEstimates: [workload()] },
    roles: [{ roleId: 'R1', soc: '43-3031', tasks: [{ occurrencesPerMonth: 120, minutesPerOccurrence: 15 }] }],
  } };
  const out = await buildReportEconomics(report, new URL('..', import.meta.url).pathname, { snapshot: fixtureSnap, pricing });
  assert.equal(out.roles[0].wage.seriesId, 'S43-30310033100');
  assert.equal(out.roles[0].wage.monthlyDerived, 4191.12);
  assert.equal(out.roles[0].agentMonthlyEstimate.label, 'Estimate');
  assert.equal(out.wageSnapshot.seed, true);
  assert.equal(out.pricingVersion, pricing.version);
  await assert.rejects(buildReportEconomics({ economicsInputs: { ...report.economicsInputs, step5: { roleEstimates: [] } } }, '.', { snapshot: fixtureSnap, pricing }), /no step-5 estimate/);
});

test('occupations(): exactly the 44 D-19 SOCs of the plan, unique, titles match', () => {
  const list = occupations();
  assert.equal(list.length, 44);
  assert.equal(new Set(list.map((o) => o.soc)).size, 44);
  assert.deepEqual(list.map((o) => [o.soc, o.title]), plan.occupations.map((o) => [o.soc, o.title]));
  assert.equal(isCoveredSoc('43-3031'), true);
  assert.equal(isCoveredSoc('99-9999'), false);
});

test('D-37 annual-only $50,000: annual shows 50,000.00; monthly is derived from the unrounded hourly (50,000 / 2,080 x 173.33)', () => {
  const s = createWageLookup(snap([entry('41-9022', '0033100', { medianHourly: 24.04, medianAnnual: 50000, annualOnly: true })]));
  const w = s.wage('41-9022', '0033100');
  assert.equal(w.annualDerived, 50000);
  assert.equal(w.monthlyDerived, 4166.59);
  assert.equal(w.hourlyMedian, 24.04);
});

test('status: suppressed only when every level tried is unpublished; a mix with absent cells is pending', () => {
  const mixed = createWageLookup(snap([entry('43-3031', '0033100', { published: false })]));
  const m = mixed.wage('43-3031', '0033100');
  assert.equal(m.status, 'pending');
  assert.match(m.note, /not loaded yet/);
  assert.doesNotMatch(m.note, /does not publish/);
  const all = createWageLookup(snap([entry('43-3031', '0033100', { published: false }), entry('43-3031', '1200000', { published: false }), entry('43-3031', '0000000', { published: false })]));
  assert.equal(all.wage('43-3031', '0033100').status, 'suppressed');
});

test('long-context tier (Haiku 5.5): a task whose input is over 100,000 tokens is priced at the higher rate, per task', () => {
  const haiku = pricing.models['claude-haiku-5-5'];
  assert.deepEqual([haiku.longContext.thresholdInputTokens, haiku.longContext.inPerM, haiku.longContext.outPerM], [100000, 0.5, 2.5]);
  // 100,000 is not over the threshold: 1,000 x (100,000 x 0.10 + 1,000 x 0.50) / 1e6 = 10.50
  assert.equal(modelCostUsd({ tasks: 1000, inTok: 100000, outTok: 1000 }, haiku), 10.5);
  // 100,001 is over: 1,000 x (100,001 x 0.50 + 1,000 x 2.50) / 1e6 = 52.50 (to the cent)
  assert.equal(modelCostUsd({ tasks: 1000, inTok: 100001, outTok: 1000 }, haiku), 52.5);
  // 200,000 in, 4,000 out, 10 tasks: 10 x (200,000 x 0.50 + 4,000 x 2.50) / 1e6 = 1.10
  assert.equal(modelCostUsd({ tasks: 10, inTok: 200000, outTok: 4000 }, haiku), 1.1);
  // A model without a tier is unchanged.
  assert.equal(modelCostUsd({ tasks: 10, inTok: 200000, outTok: 4000 }, pricing.models['claude-sonnet-5-5']), 4.4);
  const e = estimateAgentMonthly({ workload: workload({ runtimeModel: 'claude-haiku-5-5', inputTokensPerTask: { low: 3000, expected: 50000, high: 150000 } }), models: pricing.models, pricingVersion: pricing.version, approverWage: w25 });
  assert.ok(e.assumptions.some((a) => /long-context rate/.test(a)));
});

test('assumptions state the review minutes and oversight hours; singular units read correctly', () => {
  const e = estimateAgentMonthly({ workload: workload({ agentTasksPerMonth: { low: 1, expected: 1, high: 1 }, humanReviewMinutesPerMonth: { low: 1, expected: 1, high: 5 }, oversightHoursPerMonth: { low: 1, expected: 1, high: 2 } }), models: pricing.models, pricingVersion: pricing.version, approverWage: w25 });
  assert.ok(e.assumptions.some((a) => a.startsWith('Model usage: 1 task a month')));
  assert.ok(e.assumptions.some((a) => /about 1 review minute and 1 oversight hour a month/.test(a)));
  const f = estimateAgentMonthly({ workload: workload(), models: pricing.models, pricingVersion: pricing.version, approverWage: w25 });
  assert.ok(f.assumptions.some((a) => /about 180 review minutes and 1 oversight hour a month \(expected; low 120 min and 0 h, high 240 min and 2 h\)/.test(a)));
});
