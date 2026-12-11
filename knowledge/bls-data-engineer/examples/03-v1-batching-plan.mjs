// 03-v1-batching-plan.mjs — how the 44 SOCs (D-19) x the planned areas fit BLS API v1 limits
// (25 queries/day, 25 series/query; https://www.bls.gov/developers/api_faqs.htm).
//
// What it shows: the query count depends on HOW series are packed, not just how many there are.
// Packing all series into one flat list and slicing every 25 uses ceil(N/25) queries. Batching per
// area (each area's 44 SOCs = 25 + 19) wastes 6 slots per area and costs 2 queries per area.
// It also prints the D-03 plan (datatype 08 only) vs. the rejected "08 + 13" plan.
//
// Why it is good: the numbers are computed from the repo's own plan file, so if someone adds an
// occupation or area the budget check fails in code review instead of on the day of the run.
//
// Run: node 03-v1-batching-plan.mjs
// Verified: node 03-v1-batching-plan.mjs → output pasted at the bottom of this file, 2026-12-11 (re-run for 44 occupations, D-19).
import { readFile } from 'node:fs/promises';
import { buildSeriesId } from './02-series-id.mjs';

const V1 = { queriesPerDay: 25, seriesPerQuery: 25 };
const plan = JSON.parse(await readFile(new URL('../../../docs/data/oews-series-plan.json', import.meta.url), 'utf8'));
const metros = plan.areas.filter((a) => a.role === 'metro');
const national = plan.areas.filter((a) => a.role === 'national-benchmark');
const florida = plan.areas.filter((a) => a.role === 'statewide-fallback');
const socs = plan.occupations.map((o) => o.soc);

const ids = (areas, dts = ['08']) =>
  areas.flatMap((a) => socs.flatMap((soc) => dts.map((datatype) => buildSeriesId({ ...a, soc, datatype }))));
const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
const flatQueries = (list) => chunk(list, V1.seriesPerQuery).length;
const perAreaQueries = (areas, dts = ['08']) => areas.reduce((q, a) => q + flatQueries(ids([a], dts)), 0);

const PROBE = 1; // one GET of a sentinel series to see whether a new data year exists
const rows = [
  ['08: 10 metros + national (11 areas)', ids([...metros, ...national])],
  ['08: 10 metros + Florida statewide (11 areas)', ids([...metros, ...florida])],
  ['08: all 12 areas (D-19 plan)', ids([...metros, ...national, ...florida])],
  ['08 + 13: 10 metros + national', ids([...metros, ...national], ['08', '13'])],
  ['08 + 13: all 12 areas', ids([...metros, ...national, ...florida], ['08', '13'])],
];

console.log(`occupations=${socs.length} metros=${metros.length} national=${national.length} florida=${florida.length}`);
console.log('scenario | series | flat-packed queries | per-area queries | fits 25/day with probe?');
for (const [name, list] of rows) {
  const q = flatQueries(list);
  console.log(`${name} | ${list.length} | ${q} (${(list.length / V1.seriesPerQuery).toFixed(1)}) | - | ${q + PROBE <= V1.queriesPerDay ? 'yes' : 'NO'} (${q + PROBE})`);
}
const all12 = [...metros, ...national, ...florida];
console.log(`per-area batching, 12 areas, 08 only: ${perAreaQueries(all12)} queries (vs ${flatQueries(ids(all12))} flat)`);

// The recommended day: probe + one flat list of all 528 hourly-median IDs (D-19).
const day = ids(all12);
const batches = chunk(day, V1.seriesPerQuery);
const used = PROBE + batches.length;
console.log(`recommended day: 1 probe + ${batches.length} POSTs = ${used} queries; ${V1.queriesPerDay - used} left for retries/13 fallbacks`);
console.log(`last batch size: ${batches.at(-1).length}; empty slots in last batch: ${V1.seriesPerQuery - batches.at(-1).length}`);
console.log(`adding Pensacola (${socs.length} more): ${flatQueries([...day, ...ids([{ areaType: 'M', areaCode: '0037860' }])])} POSTs + 1 probe`);


/* Verified output (node 03-v1-batching-plan.mjs, Node v22.23.5, 2026-12-11, 44 occupations per D-19):
occupations=44 metros=10 national=1 florida=1
scenario | series | flat-packed queries | per-area queries | fits 25/day with probe?
08: 10 metros + national (11 areas) | 484 | 20 (19.4) | - | yes (21)
08: 10 metros + Florida statewide (11 areas) | 484 | 20 (19.4) | - | yes (21)
08: all 12 areas (D-19 plan) | 528 | 22 (21.1) | - | yes (23)
08 + 13: 10 metros + national | 968 | 39 (38.7) | - | NO (40)
08 + 13: all 12 areas | 1056 | 43 (42.2) | - | NO (44)
per-area batching, 12 areas, 08 only: 24 queries (vs 22 flat)
recommended day: 1 probe + 22 POSTs = 23 queries; 2 left for retries/13 fallbacks
last batch size: 3; empty slots in last batch: 22
adding Pensacola (44 more): 23 POSTs + 1 probe
*/
