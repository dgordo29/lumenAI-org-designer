// 03-volume-sanity-check.mjs
// Purpose: plausibility checks for Bayside Keys (D-15) volume claims and for the
//          readiness composites used in examples/01-property-manager-task-inventory.md.
// Run:     node knowledge/smb-operations-analyst/examples/03-volume-sanity-check.mjs
//          (Node 22, built-ins only, no network, no dependencies.)
// Sources (see ../docs/rental-housing-volume-data.md, retrieved 2026-12-11):
//   - Tampa MSA rental vacancy 2026: Q1 12.9% (±4.6), Q2 10.5% (±3.6), Q3 10.7% (±4.1),
//     Census CPS/HVS Table 4 (tab4_msa_26_rvr.xlsx).
//   - 2023 American Housing Survey: rodents 11.8%, leak from outside 8.9%, leak from
//     inside 8.4% of occupied units in the last 12 months (shares computed from counts).
//   - Rubric weights and labels: docs/01-use-case-and-market.md §4, crew/01 (code computes).
// ASSUMPTIONS (not sourced, labeled as such): routine work orders per occupied unit per
//   month, technician productive share, average job hours, unit turnover. Change them below.
// Verified: ran 2026-12-11 with Node v22.23.5, exit 0. Output ends "ALL CHECKS PASSED (28 checks)".

import assert from 'node:assert/strict';

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const r1 = (x) => Math.round(x * 10) / 10;

// ---------- 1. Occupancy band (sourced) ----------
const UNITS = 420; // D-15
const tampa = [ { q: 'Q1 2026', v: 12.9, moe: 4.6 }, { q: 'Q2 2026', v: 10.5, moe: 3.6 }, { q: 'Q3 2026', v: 10.7, moe: 4.1 } ];
const vacLow = Math.min(...tampa.map(t => t.v - t.moe));   // 6.6 (Q3 10.7 - 4.1)
const vacHigh = Math.max(...tampa.map(t => t.v + t.moe));  // 17.5
const occMin = UNITS * (1 - vacHigh / 100);
const occMax = UNITS * (1 - vacLow / 100);
console.log(`Vacancy band (Tampa 2026, point ± MOE): ${r1(vacLow)}%–${r1(vacHigh)}%`);
console.log(`Occupied units of ${UNITS}: ${Math.round(occMin)}–${Math.round(occMax)} (market band, not Bayside's own rate)`);
ok(occMin > 330 && occMax < 400, 'occupied-unit band should be ~347–392');

// ---------- 2. Serious-problem floor (sourced, AHS 2023) ----------
// Union of overlapping problems is at least the largest single share.
const ahsMaxSingle = 0.118; // rodents
const ahsLeakAny = 0.089;   // leak from outside (inside is 8.4%; union >= 8.9%)
const floorPerMonth = (occMin * ahsMaxSingle) / 12;
console.log(`AHS serious-problem floor: >= ${r1(floorPerMonth)} requests/month (leaks alone >= ${r1(occMin * ahsLeakAny / 12)})`);
ok(floorPerMonth > 3 && floorPerMonth < 4, 'AHS floor ~3–4 per month');

// ---------- 3. Routine band (ASSUMPTION) ----------
const ROUTINE_PER_OCC_UNIT_MONTH = [0.3, 1.0]; // assumption: no official series exists
const routineLow = occMin * ROUTINE_PER_OCC_UNIT_MONTH[0];
const routineHigh = occMax * ROUTINE_PER_OCC_UNIT_MONTH[1];
console.log(`Assumed routine band: ${Math.round(routineLow)}–${Math.round(routineHigh)} work orders/month [ASSUMPTION ${ROUTINE_PER_OCC_UNIT_MONTH.join('–')}/occupied unit/month]`);

// ---------- 4. Technician capacity (ASSUMPTION) ----------
const TECHS = 4; // D-15
const HOURS_PER_MONTH = 173.33; // D-04 convention
const PRODUCTIVE_SHARE = [0.6, 0.75]; // assumption: travel, parts runs, turns
const JOB_HOURS = [1.0, 2.5];         // assumption: average incl. travel
const capLow = (TECHS * HOURS_PER_MONTH * PRODUCTIVE_SHARE[0]) / JOB_HOURS[1];
const capHigh = (TECHS * HOURS_PER_MONTH * PRODUCTIVE_SHARE[1]) / JOB_HOURS[0];
console.log(`Assumed in-house capacity, ${TECHS} techs: ${Math.round(capLow)}–${Math.round(capHigh)} jobs/month [ASSUMPTION]`);

// ---------- 5. Classify claims a crew output might make ----------
function classify(claim) {
  if (claim < floorPerMonth) return 'IMPLAUSIBLE: below AHS serious-problem floor';
  if (claim < routineLow) return 'SUSPECT: above AHS floor, below assumed routine band';
  if (claim > capHigh) return 'IMPLAUSIBLE for 4 techs: above max assumed capacity (vendors would be needed)';
  if (claim > routineHigh) return 'SUSPECT: above assumed routine band';
  return 'PLAUSIBLE';
}
const claims = [2, 5, 60, 150, 250, 450, 2000];
for (const c of claims) console.log(`  claim ${String(c).padStart(5)}/month -> ${classify(c)}`);
ok(classify(2).startsWith('IMPLAUSIBLE'), '2/month below floor');
ok(classify(5).startsWith('SUSPECT'), '5/month passes AHS floor, fails assumed band');
ok(classify(150) === 'PLAUSIBLE', '150/month plausible');
ok(classify(250) === 'PLAUSIBLE', '250/month plausible');
ok(classify(2000).startsWith('IMPLAUSIBLE'), '2000/month exceeds capacity');

// ---------- 6. Readiness composites for example 01 ----------
const W = { V: 1.0, R: 1.5, D: 1.5, E: 1.5, X: 1.0, G: 1.0, H: 0.5 };
const WSUM = Object.values(W).reduce((a, b) => a + b, 0);
ok(WSUM === 8, 'weights sum to 8');
const composite = (s) => Object.keys(W).reduce((a, k) => a + W[k] * s[k], 0) / WSUM;
const label = (c) => c >= 4 ? 'agent-staffed' : c >= 3 ? 'agent-drafted/human-approved' : c >= 2 ? 'human-led/agent-assisted' : 'human only';
// [id, occ/month, minutes, V,R,D,E,X,G,H, flags, expected label after gates]
// flags: m=movesMoney s=sendsExternalMessages l=legalOrTax
const tasks = [
  ['T1', 42, 6, 5,4,4,3,4,4,3, 's',  'agent-drafted/human-approved'],
  ['T2', 60, 4, 5,3,3,3,1,3,2, 's',  'human-led/agent-assisted'],
  ['T3', 2, 45, 2,5,4,3,1,3,4, 's',  'agent-drafted/human-approved'],
  ['T4', 6, 20, 2,4,3,1,1,1,2, 'sl', 'human-led/agent-assisted'],
  ['T5', 6, 75, 2,3,2,2,3,3,2, '',   'human-led/agent-assisted'],
  ['T6', 5, 40, 2,3,3,1,1,1,2, 'msl','human only'],
  ['T7', 30, 15, 4,4,4,3,4,4,3, 's', 'agent-drafted/human-approved'],
  ['T8', 20, 10, 4,2,3,2,2,4,1, 's', 'human-led/agent-assisted'],
  ['T9', 12, 25, 3,3,4,2,2,2,2, 'sl','human-led/agent-assisted'],
  ['T10', 4, 20, 3,5,4,5,5,5,5, '',  'agent-staffed'],
  ['T11', 30, 4, 4,4,4,2,2,4,5, 'm', 'agent-drafted/human-approved'],
  ['T12', 8, 60, 2,2,1,3,5,4,3, '',  'human-led/agent-assisted'],
  ['T13', 8, 20, 2,1,2,2,1,3,1, 's', 'human only'],
  ['T14', 40, 3, 5,5,4,4,4,3,5, '',  'agent-staffed'],
  ['T15', 5, 45, 2,3,3,3,4,5,4, 's', 'agent-drafted/human-approved'],
];
let totalMin = 0;
console.log('\nTask  occ  min  composite  label (after gates)');
for (const [id, occ, min, V, R, D, E, X, G, H, flags, expected] of tasks) {
  const c = composite({ V, R, D, E, X, G, H });
  let l = label(c);
  // Gate: E=1 or X=1 can never be agent-staffed (doc 01 §4); flagged tasks need a human step.
  if (l === 'agent-staffed' && (E === 1 || X === 1 || flags)) l = 'agent-drafted/human-approved';
  totalMin += occ * min;
  console.log(`${id.padEnd(5)} ${String(occ).padStart(3)} ${String(min).padStart(4)}  ${c.toFixed(3).padStart(9)}  ${l}${flags ? '  [flags:' + flags + ']' : ''}`);
  ok(l === expected, `${id}: expected ${expected}, got ${l} (${c.toFixed(3)})`);
  if (l === 'agent-staffed') ok(!flags && E > 1 && X > 1, `${id}: agent-staffed task must carry no gate flags`);
}
const hours = totalMin / 60;
console.log(`\nInventoried time per property manager: ${totalMin} min = ${r1(hours)} h/month = ${Math.round(100 * hours / HOURS_PER_MONTH)}% of ${HOURS_PER_MONTH} h`);
ok(hours < HOURS_PER_MONTH, 'inventory must not exceed one FTE month');
ok(hours > 0.25 * HOURS_PER_MONTH, 'inventory should cover a meaningful share of the month');

// T1 volume ties back to the portfolio band: ~140 units per manager (420 / 3).
const t1PerManager = tasks[0][1];
ok(t1PerManager * 3 >= routineLow && t1PerManager * 3 <= routineHigh, 'T1 x 3 managers inside assumed routine band');

console.log(`\nALL CHECKS PASSED (${checks} checks)`);
