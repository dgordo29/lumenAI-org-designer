#!/usr/bin/env node
// scripts/fetch-oews.mjs: build the wage snapshot from BLS Public Data API v1 (no key).
//
// Decisions: D-03 (v1, no key, median hourly only), D-04 (monthly = hourly x 173.33 and
// annual = hourly x 2,080, labeled derived), D-05/D-29 (run by .github/workflows/refresh-wages.yml,
// monthly and on demand), D-19 (44 occupations, fits the v1 daily limit).
//
// What it does:
//   1. Reads docs/data/oews-series-plan.json (occupations, areas, release year, API limits).
//   2. Builds one datatype-08 (hourly median) series ID per occupation x area, required areas first.
//   3. Spends 1 GET probe to confirm the latest data year, then POSTs batches of up to 25 IDs
//      (startyear = endyear) with a delay between requests, never more than 25 queries a day.
//   4. For cells with no hourly median, asks for datatype 13 (annual median) with any spare
//      queries and derives hourly = annual / 2,080 (labeled derived).
//   5. Writes data/wages-snapshot.json and data/wages-snapshot.report.md. Cells it could not
//      fetch this run are carried over from the previous snapshot and marked `carriedOver`.
//
// Not implemented yet (D-06 fallbacks): OEWS downloadable files, then PayCrunch. Cells still
// missing are listed in the report.
//
// Usage:
//   node scripts/fetch-oews.mjs --dry-run     # print batches and query count, no network
//   node scripts/fetch-oews.mjs               # live run (needs network access to api.bls.gov)
// Exit codes: 0 ok (possibly partial), 1 nothing fetched / fatal error.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOURS_PER_MONTH = 173.33;
export const HOURS_PER_YEAR = 2080;
const SERIES_RE = /^OEU([NSM])(\d{7})(\d{6})(\d{6})(\d{2})$/;
const round2 = (n) => Math.round(n * 100) / 100;
const AREA_PRIORITY = { metro: 0, 'statewide-fallback': 1, 'national-benchmark': 2 };

export function seriesId(area, occ, datatype) {
  const id = `OEU${area.areaType}${area.areaCode}000000${occ.oewsOccCode}${datatype}`;
  if (!SERIES_RE.test(id)) throw new Error(`bad series ID ${id}`);
  return id;
}

export function buildSeriesList(plan, datatype = '08') {
  const areas = [...plan.areas].sort((a, b) => (AREA_PRIORITY[a.role] ?? 9) - (AREA_PRIORITY[b.role] ?? 9));
  const out = [];
  for (const area of areas) for (const occ of plan.occupations) {
    out.push({ id: seriesId(area, occ, datatype), soc: occ.soc, title: occ.title, areaCode: area.areaCode, areaType: area.areaType, areaName: area.name, datatype });
  }
  return out;
}

export function batches(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Parse one v1 body into a Map seriesId -> {published, value, year, footnoteCodes, reason}. */
export function parseBody(body) {
  if (!body || body.status !== 'REQUEST_SUCCEEDED') {
    const msg = Array.isArray(body?.message) ? body.message.join('; ') : '';
    throw new Error(`BLS request failed: status=${body?.status ?? 'missing'} ${msg}`.trim());
  }
  const blocks = Array.isArray(body.Results) ? body.Results : body.Results ? [body.Results] : [];
  const map = new Map();
  for (const s of blocks.flatMap((b) => b?.series ?? [])) {
    const data = (s.data ?? []).filter((d) => d.period === 'A01');
    const obs = data.find((d) => d.latest === 'true') ?? data.sort((a, b) => Number(b.year) - Number(a.year))[0];
    if (!obs) { map.set(s.seriesID, { published: false, reason: 'no-data' }); continue; }
    const footnoteCodes = (obs.footnotes ?? []).map((f) => f?.code).filter(Boolean).map(String);
    const value = Number(obs.value);
    const ok = !footnoteCodes.includes('8') && typeof obs.value === 'string' && Number.isFinite(value) && value > 0;
    map.set(s.seriesID, ok
      ? { published: true, value, year: String(obs.year), footnoteCodes, topCoded: footnoteCodes.includes('5') }
      : { published: false, reason: 'suppressed', year: String(obs.year), footnoteCodes });
  }
  return map;
}

export function toEntry(cell, parsed, { source = 'bls-api-v1', fetchedAt }) {
  const base = { seriesId: cell.id, soc: cell.soc, title: cell.title, areaCode: cell.areaCode, areaType: cell.areaType, source, fetchedAt, dataYear: parsed?.year ?? null };
  if (!parsed?.published) return { ...base, published: false, unpublishedReason: parsed?.reason ?? 'not-returned' };
  if (cell.datatype === '08') {
    const h = parsed.value;
    return { ...base, published: true, medianHourly: h, medianMonthly: round2(h * HOURS_PER_MONTH), medianAnnual: Math.round(h * HOURS_PER_YEAR),
      derivedFields: ['medianMonthly', 'medianAnnual'], topCoded: parsed.topCoded };
  }
  const annual = parsed.value; // datatype 13: annual-only occupation
  const h = round2(annual / HOURS_PER_YEAR);
  return { ...base, published: true, medianHourly: h, medianMonthly: round2(h * HOURS_PER_MONTH), medianAnnual: annual,
    derivedFields: ['medianHourly', 'medianMonthly'], annualOnly: true, topCoded: parsed.topCoded };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function run({ plan, previous = null, fetchImpl = fetch, now = new Date(), delayMs, log = console.log } = {}) {
  const api = plan.api;
  const maxQueries = api.maxQueriesPerDay; // 25 for v1
  const size = api.maxSeriesPerQuery; // 25 for v1
  delayMs ??= api.minDelayMsBetweenRequests ?? 1500;
  const fetchedAt = now.toISOString();
  let used = 0;
  const call = async (init, url = api.endpoint) => {
    if (used >= maxQueries) throw new Error('daily query budget spent');
    if (used > 0 && delayMs) await sleep(delayMs);
    used++;
    const res = await fetchImpl(url, { ...init, headers: { Accept: 'application/json', 'User-Agent': 'LumenAI-OrgDesigner-DataBot/1.0', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} from api.bls.gov`);
    return parseBody(await res.json());
  };

  // 1. Probe the release year with one GET.
  const cells = buildSeriesList(plan, '08');
  let year = plan.release.apiYear;
  const probe = await call({ method: 'GET' }, api.endpoint + cells[0].id);
  const p = probe.get(cells[0].id);
  if (p?.year && Number(p.year) > Number(year)) { log(`newer data year found: ${p.year} (plan says ${year})`); year = p.year; }

  // 2. Batches of hourly medians.
  const results = new Map();
  for (const b of batches(cells, size)) {
    if (used >= maxQueries) break;
    const parsed = await call({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seriesid: b.map((c) => c.id), startyear: year, endyear: year }) });
    for (const c of b) results.set(c.id, toEntry(c, parsed.get(c.id), { fetchedAt }));
  }

  // 3. Annual medians (13) for unpublished hourly cells, with spare queries.
  const need13 = cells.filter((c) => results.get(c.id) && !results.get(c.id).published)
    .map((c) => ({ ...c, id: c.id.slice(0, -2) + '13', datatype: '13', hourlyId: c.id }));
  for (const b of batches(need13, size)) {
    if (used >= maxQueries) break;
    const parsed = await call({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seriesid: b.map((c) => c.id), startyear: year, endyear: year }) });
    for (const c of b) { const e = toEntry(c, parsed.get(c.id), { fetchedAt }); if (e.published) results.set(c.hourlyId, e); }
  }

  // 4. Carry over anything not fetched this run.
  const prev = new Map((previous?.entries ?? []).map((e) => [e.key ?? `${e.soc}|${e.areaCode}`, e]));
  const entries = cells.map((c) => {
    const key = `${c.soc}|${c.areaCode}`;
    const e = results.get(c.id);
    if (e) return { key, ...e };
    const old = prev.get(key);
    return old ? { ...old, key, carriedOver: true } : { key, ...toEntry(c, null, { fetchedAt }), unpublishedReason: 'not-fetched-budget' };
  });
  const snapshot = {
    $schemaVersion: 1,
    generatedAt: fetchedAt,
    source: 'BLS Public Data API v1 (no key), OEWS',
    release: { ...plan.release, apiYear: year },
    formulas: { medianMonthly: 'medianHourly * 173.33 (derived)', medianAnnual: 'medianHourly * 2080 (derived)' },
    queriesUsed: used,
    complete: entries.every((e) => !e.carriedOver && e.unpublishedReason !== 'not-fetched-budget'),
    entries,
  };
  return snapshot;
}

export function report(snapshot, previous) {
  const prev = new Map((previous?.entries ?? []).map((e) => [e.key, e]));
  const changed = snapshot.entries.filter((e) => prev.has(e.key) && prev.get(e.key).medianHourly !== e.medianHourly);
  const unpublished = snapshot.entries.filter((e) => !e.published);
  const lines = [
    '# Wage snapshot report', '',
    `Generated ${snapshot.generatedAt}. Data year ${snapshot.release.apiYear}. Queries used: ${snapshot.queriesUsed} of 25. Complete: ${snapshot.complete ? 'yes' : 'no'}.`, '',
    `- Cells: ${snapshot.entries.length}; published: ${snapshot.entries.length - unpublished.length}; unpublished or missing: ${unpublished.length}; carried over: ${snapshot.entries.filter((e) => e.carriedOver).length}.`,
    `- Changed hourly medians vs previous snapshot: ${changed.length}.`, '',
  ];
  if (changed.length) { lines.push('| SOC | Area | Old | New |', '|---|---|---|---|'); for (const e of changed) lines.push(`| ${e.soc} | ${e.areaCode} | ${prev.get(e.key).medianHourly ?? '—'} | ${e.medianHourly ?? '—'} |`); lines.push(''); }
  if (unpublished.length) { lines.push('## Unpublished or missing cells (D-06 fallbacks not yet implemented)', ''); for (const e of unpublished) lines.push(`- ${e.soc} ${e.title} @ ${e.areaCode}: ${e.unpublishedReason}`); }
  return lines.join('\n') + '\n';
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const plan = JSON.parse(await readFile(path.join(root, 'docs/data/oews-series-plan.json'), 'utf8'));
  if (process.argv.includes('--dry-run')) {
    const cells = buildSeriesList(plan, '08');
    const n = batches(cells, plan.api.maxSeriesPerQuery).length;
    console.log(`${plan.occupations.length} occupations x ${plan.areas.length} areas = ${cells.length} series = ${n} queries + 1 probe = ${n + 1} of ${plan.api.maxQueriesPerDay}`);
    return;
  }
  const outPath = path.join(root, 'data/wages-snapshot.json');
  let previous = null;
  try { previous = JSON.parse(await readFile(outPath, 'utf8')); } catch {}
  const snapshot = await run({ plan, previous });
  if (!snapshot.entries.some((e) => e.published && !e.carriedOver)) throw new Error('nothing fetched');
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, JSON.stringify(snapshot, null, 2) + '\n');
  await writeFile(path.join(root, 'data/wages-snapshot.report.md'), report(snapshot, previous));
  console.log(`wrote ${outPath}: ${snapshot.entries.length} cells, ${snapshot.queriesUsed} queries, complete=${snapshot.complete}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
