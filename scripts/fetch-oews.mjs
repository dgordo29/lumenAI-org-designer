#!/usr/bin/env node
// scripts/fetch-oews.mjs: build the wage snapshot from BLS Public Data API v1 (no key).
//
// Decisions: D-03 (v1, no key, median hourly), D-37 (annual series 13 for any cell with no
// published hourly median; hourly = annual / 2,080, derived), D-04 (monthly = hourly x 173.33
// and annual = hourly x 2,080, labeled derived), D-05/D-29 (run by
// .github/workflows/refresh-wages.yml, monthly and on demand), D-06/D-38 (retries with backoff,
// resume cursor, fallbacks: BLS downloadable OEWS files first, PayCrunch last), D-19 (44
// occupations x 12 areas; national and Florida statewide are both required, D-38).
//
// What it does:
//   1. Reads docs/data/oews-series-plan.json (occupations, areas, release year, API limits).
//   2. Loads data/.oews-cursor.json if a previous run stopped early, and continues from it.
//   3. Spends 1 GET probe to confirm the latest data year (skipped when resuming), then POSTs
//      batches of up to 25 series IDs (startyear = endyear) with a delay between requests.
//   4. Retries HTTP 429/500/502/503/504 and network errors with exponential backoff and jitter
//      (2 s, 4 s, 8 s; at most 4 attempts per request). Every attempt counts against the
//      25-queries-a-day v1 budget. A REQUEST_NOT_PROCESSED body (daily threshold) stops at once.
//   5. For cells with no hourly median, asks for datatype 13 with any spare queries (D-37).
//   6. If the API could not finish (budget spent, threshold, blocked), writes the cursor, then
//      fills the cells still missing from the OEWS downloadable files and, for Florida statewide
//      only, from PayCrunch (lower fidelity). Suppressed cells (footnote 8) stay unpublished:
//      the app falls back to Florida statewide, then national.
//   7. Writes data/wages-snapshot.json and data/wages-snapshot.report.md only when every cell is
//      filled or confirmed unpublished; otherwise it keeps the previous snapshot and the cursor.
//
// Usage:
//   node scripts/fetch-oews.mjs --dry-run         # print batches and query count, no network
//   node scripts/fetch-oews.mjs                   # live run (needs network access to api.bls.gov)
//   node scripts/fetch-oews.mjs --no-fallbacks    # API only; leave the cursor for the next run
// Exit codes: 0 ok (complete, or partial with a cursor written), 1 fatal error.
// Tests: scripts/fetch-oews.test.mjs (fixtures only; no live BLS calls).

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

export const HOURS_PER_MONTH = 173.33;
export const HOURS_PER_YEAR = 2080;
const SERIES_RE = /^OEU([NSM])(\d{7})(\d{6})(\d{6})(\d{2})$/;
const round2 = (n) => Math.round(n * 100) / 100;
const AREA_PRIORITY = { metro: 0, 'statewide-fallback': 1, 'national-benchmark': 2 };
export const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
export const BACKOFF_MS = [2000, 4000, 8000];
const USER_AGENT = 'LumenAI-OrgDesigner-DataBot/1.0';

export class DailyThresholdError extends Error {}
export class BudgetSpentError extends Error {}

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

const isThreshold = (body) => body?.status === 'REQUEST_NOT_PROCESSED'
  || (Array.isArray(body?.message) && body.message.some((m) => /threshold/i.test(String(m))));

/** Parse one v1 body into a Map seriesId -> {published, value, year, footnoteCodes, reason}. */
export function parseBody(body) {
  if (isThreshold(body)) throw new DailyThresholdError(`BLS daily threshold: ${(body.message ?? []).join('; ')}`.trim());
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

/** Build a snapshot entry. datatype '08' = hourly published; '13' = annual only (D-37). */
export function toEntry(cell, parsed, { source = 'bls-api-v1', fetchedAt, extra = {} }) {
  const base = { seriesId: cell.id, soc: cell.soc, title: cell.title, areaCode: cell.areaCode, areaType: cell.areaType, areaName: cell.areaName, source, fetchedAt, dataYear: parsed?.year ?? null };
  if (!parsed?.published) return { ...base, published: false, unpublishedReason: parsed?.reason ?? 'not-returned' };
  if (cell.datatype === '08') {
    const h = parsed.value;
    return { ...base, published: true, medianHourly: h, medianMonthly: round2(h * HOURS_PER_MONTH), medianAnnual: round2(h * HOURS_PER_YEAR),
      derivedFields: ['medianMonthly', 'medianAnnual'], topCoded: Boolean(parsed.topCoded), ...extra };
  }
  const annual = parsed.value;
  const h = round2(annual / HOURS_PER_YEAR);
  return { ...base, published: true, medianHourly: h, medianMonthly: round2(h * HOURS_PER_MONTH), medianAnnual: annual,
    derivedFields: ['medianHourly', 'medianMonthly'], annualOnly: true, topCoded: Boolean(parsed.topCoded), ...extra };
}

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const utcDay = (d) => d.toISOString().slice(0, 10);
const keyOf = (c) => `${c.soc}|${c.areaCode}`;

/**
 * A request client that counts every HTTP attempt against the daily budget and retries
 * 429/5xx and network errors with backoff + jitter. Throws BudgetSpentError when the budget
 * is gone and DailyThresholdError on a REQUEST_NOT_PROCESSED body (never retried).
 */
export function makeClient({ endpoint, budget, usedAtStart = 0, fetchImpl = fetch, delayMs = 1500, sleep = realSleep, random = Math.random, log = () => {} }) {
  let used = usedAtStart;
  let sent = 0;
  async function request(init, url = endpoint) {
    for (let attempt = 0; ; attempt++) {
      if (used >= budget) throw new BudgetSpentError('daily query budget spent');
      if (sent > 0 && delayMs) await sleep(delayMs);
      used++; sent++;
      let res;
      try {
        res = await fetchImpl(url, { ...init, headers: { Accept: 'application/json', 'User-Agent': USER_AGENT, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(30000) });
      } catch (err) {
        if (attempt < BACKOFF_MS.length) { const w = backoff(attempt, random); log(`network error (${err.message}); retry in ${w} ms`); await sleep(w); continue; }
        throw err;
      }
      if (RETRY_STATUSES.has(res.status)) {
        if (attempt < BACKOFF_MS.length) { const w = backoff(attempt, random); log(`HTTP ${res.status}; retry in ${w} ms`); await sleep(w); continue; }
        throw new Error(`HTTP ${res.status} from api.bls.gov after ${attempt + 1} attempts`);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} from api.bls.gov`);
      return parseBody(await res.json());
    }
  }
  return { request, get used() { return used; } };
}

/** Exponential backoff with up to 25% jitter: 2 s, 4 s, 8 s. */
export function backoff(attempt, random = Math.random) {
  const base = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
  return Math.round(base * (1 + 0.25 * random()));
}

/**
 * API phase. Returns { results: Map key -> entry, pending: cells not answered, year, used, stopReason }.
 * cursor (optional): { dataYear, utcDay, queriesUsed, pending: [seriesId], need13: [seriesId], entries: [...] }
 */
export async function fetchFromApi({ plan, cursor = null, fetchImpl = fetch, now = new Date(), delayMs, sleep = realSleep, random = Math.random, log = () => {} }) {
  const api = plan.api;
  const today = utcDay(now);
  const usedAtStart = cursor && cursor.utcDay === today ? cursor.queriesUsed ?? 0 : 0;
  const client = makeClient({ endpoint: api.endpoint, budget: api.maxQueriesPerDay, usedAtStart, fetchImpl, delayMs: delayMs ?? api.minDelayMsBetweenRequests ?? 1500, sleep, random, log });
  const fetchedAt = now.toISOString();
  const all08 = buildSeriesList(plan, '08');
  const byId = new Map(all08.map((c) => [c.id, c]));
  const results = new Map((cursor?.entries ?? []).map((e) => [keyOf(e), e]));
  let queue08 = cursor ? (cursor.pending ?? []).map((id) => byId.get(id)).filter(Boolean) : all08;
  let need13 = cursor ? (cursor.need13 ?? []).map((id) => byId.get(id)).filter(Boolean) : [];
  let year = cursor?.dataYear ?? plan.release.apiYear;
  let stopReason = null;
  const post = (ids) => client.request({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seriesid: ids, startyear: year, endyear: year }) });

  try {
    if (!cursor) {
      const probe = await client.request({ method: 'GET' }, api.endpoint + all08[0].id);
      const p = probe.get(all08[0].id);
      if (p?.year && Number(p.year) > Number(year)) { log(`newer data year found: ${p.year} (plan says ${year})`); year = p.year; }
    }
    while (queue08.length) {
      const b = queue08.slice(0, api.maxSeriesPerQuery);
      const parsed = await post(b.map((c) => c.id));
      for (const c of b) {
        const e = toEntry(c, parsed.get(c.id), { fetchedAt });
        results.set(keyOf(c), e);
        if (!e.published) need13.push(c);
      }
      queue08 = queue08.slice(b.length);
    }
    while (need13.length) {
      const b = need13.slice(0, api.maxSeriesPerQuery);
      const cells13 = b.map((c) => ({ ...c, id: c.id.slice(0, -2) + '13', datatype: '13' }));
      const parsed = await post(cells13.map((c) => c.id));
      for (const c of cells13) { const e = toEntry(c, parsed.get(c.id), { fetchedAt }); if (e.published) results.set(keyOf(c), e); }
      need13 = need13.slice(b.length);
    }
  } catch (err) {
    if (err instanceof BudgetSpentError || err instanceof DailyThresholdError) stopReason = err instanceof DailyThresholdError ? 'daily-threshold' : 'budget-spent';
    else { stopReason = `error: ${err.message}`; log(`API phase stopped: ${err.message}`); }
  }
  return { results, pendingCells: queue08, need13Cells: need13, year, used: client.used, stopReason, utcDay: today };
}

// ---------- D-06 fallback 1: BLS OEWS downloadable files (zip of xlsx) ----------

/** Minimal ZIP reader (central directory; methods 0 stored and 8 deflate). Returns Map name -> Buffer. */
export function unzip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip central directory');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    out.set(name, method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw) : (() => { throw new Error(`zip method ${method}`); })());
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

const xmlText = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const colIndex = (ref) => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** Rows of the first worksheet whose header row contains OCC_CODE, as objects keyed by upper-case header. */
export function xlsxRows(files) {
  const shared = [];
  const ss = files.get('xl/sharedStrings.xml');
  if (ss) for (const m of ss.toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(xmlText(m[1]));
  const sheets = [...files.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort();
  for (const name of sheets) {
    const rows = [];
    for (const r of files.get(name).toString('utf8').matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const c of r[1].matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1], body = c[2] ?? '';
        const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1];
        const type = /t="([^"]+)"/.exec(attrs)?.[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        const val = type === 's' ? shared[Number(v)] : type === 'inlineStr' ? xmlText(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '') : v === undefined ? '' : xmlText(v);
        row[ref ? colIndex(ref) : row.length] = val;
      }
      rows.push(row);
    }
    const h = rows.findIndex((r) => r.some((x) => String(x ?? '').toUpperCase() === 'OCC_CODE'));
    if (h < 0) continue;
    const header = rows[h].map((x) => String(x ?? '').trim().toUpperCase());
    for (const need of ['AREA', 'OCC_CODE', 'H_MEDIAN', 'A_MEDIAN']) if (!header.includes(need)) throw new Error(`OEWS file is missing the ${need} column (check its Field Descriptions sheet)`);
    return rows.slice(h + 1).filter((r) => r.length).map((r) => Object.fromEntries(header.map((k, i) => [k, r[i] ?? ''])));
  }
  throw new Error('no worksheet with an OCC_CODE header');
}

/** Parse an OEWS wage cell: '*' -> null, '#' -> top-coded, '1,234.5' -> number. */
export function oewsValue(v) {
  const s = String(v ?? '').trim();
  if (s === '' || s === '*' || s === '**' || s === '~') return { value: null };
  if (s === '#') return { value: null, topCoded: true };
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? { value: n } : { value: null };
}

/** OEWS file rows -> entries for the requested cells. kind: 'ma' | 'st' | 'nat'. */
export function entriesFromOewsRows(rows, kind, cells, { fetchedAt, dataYear }) {
  const toAreaCode = (row) => kind === 'nat' ? '0000000' : kind === 'st' ? String(row.AREA).padStart(2, '0') + '00000' : String(row.AREA).padStart(7, '0');
  const crossIndustry = (row) => (!('NAICS' in row) || ['000000', ''].includes(String(row.NAICS))) && (!('I_GROUP' in row) || /cross-industry/i.test(row.I_GROUP) || row.I_GROUP === '');
  const want = new Map(cells.map((c) => [keyOf(c), c]));
  const out = new Map();
  for (const row of rows) {
    if (!crossIndustry(row)) continue;
    const cell = want.get(`${String(row.OCC_CODE).trim()}|${toAreaCode(row)}`);
    if (!cell) continue;
    const h = oewsValue(row.H_MEDIAN), a = oewsValue(row.A_MEDIAN);
    const extra = { sourceFile: `oesm-${kind}` };
    let e;
    if (h.value) e = toEntry({ ...cell, datatype: '08' }, { published: true, value: h.value, year: dataYear }, { source: 'oews-xlsx', fetchedAt, extra });
    else if (a.value) e = toEntry({ ...cell, datatype: '13' }, { published: true, value: a.value, year: dataYear }, { source: 'oews-xlsx', fetchedAt, extra });
    else if (h.topCoded) e = toEntry({ ...cell, datatype: '08' }, { published: true, value: 115, year: dataYear, topCoded: true }, { source: 'oews-xlsx', fetchedAt, extra });
    else e = toEntry(cell, { published: false, reason: 'suppressed', year: dataYear }, { source: 'oews-xlsx', fetchedAt });
    out.set(keyOf(cell), e);
  }
  return out;
}

// ---------- D-06 fallback 2 (last): PayCrunch state JSON, Florida statewide only ----------

/** PayCrunch state-wages.json -> Florida statewide entries (lower fidelity, derived hourly). */
export function entriesFromPaycrunch(json, cells, { fetchedAt, releaseLabel }) {
  if (!json || !Array.isArray(json.occupations)) throw new Error('PayCrunch: unexpected shape');
  if (json.estimated === true || /estimate/i.test(String(json.source_release ?? ''))) throw new Error('PayCrunch: estimated data refused');
  if (releaseLabel && !String(json.source_release ?? '').includes(releaseLabel)) throw new Error(`PayCrunch release "${json.source_release}" is not ${releaseLabel}`);
  const florida = new Map(cells.filter((c) => c.areaCode === '1200000').map((c) => [c.soc, c]));
  const out = new Map();
  for (const occ of json.occupations) {
    const cell = florida.get(occ?.soc);
    if (!cell || occ.estimated === true) continue;
    const fl = (occ.areas ?? []).find((a) => a?.area === 'Florida' && a.estimated !== true);
    const annual = Number(fl?.median);
    if (!Number.isFinite(annual) || annual <= 0) continue;
    out.set(keyOf(cell), toEntry({ ...cell, datatype: '13' }, { published: true, value: annual, year: String(json.source_release).match(/\d{4}/)?.[0] ?? null },
      { source: 'paycrunch-state', fetchedAt, extra: { lowerFidelity: true, attribution: json.attribution ?? 'PayCrunch (CC BY 4.0), https://paycrunch.co' } }));
  }
  return out;
}

/**
 * Full run. fallbacks = { oewsFiles: async () => [{kind, buffer}], paycrunch: async () => json } (optional).
 * Returns { snapshot | null, cursor | null, used, stopReason, sources }.
 */
export async function run({ plan, previous = null, cursor = null, fetchImpl = fetch, now = new Date(), delayMs, sleep = realSleep, random = Math.random, log = console.log, fallbacks = null } = {}) {
  const fetchedAt = now.toISOString();
  const api = await fetchFromApi({ plan, cursor, fetchImpl, now, delayMs, sleep, random, log });
  const cells = buildSeriesList(plan, '08');
  const results = api.results;
  // Missing = never answered, or answered "no hourly" with the annual (13) request still pending.
  const pending13 = new Set(api.need13Cells.map(keyOf));
  const missing = () => cells.filter((c) => !results.has(keyOf(c)) || (pending13.has(keyOf(c)) && !results.get(keyOf(c)).published));
  const sources = { api: results.size };

  if (missing().length && fallbacks?.oewsFiles) {
    try {
      for (const { kind, buffer } of await fallbacks.oewsFiles()) {
        const got = entriesFromOewsRows(xlsxRows(unzip(buffer)), kind, missing(), { fetchedAt, dataYear: api.year });
        for (const [k, e] of got) results.set(k, e);
        sources.oewsFiles = (sources.oewsFiles ?? 0) + got.size;
      }
    } catch (err) { log(`OEWS file fallback failed: ${err.message}`); }
  }
  if (missing().length && fallbacks?.paycrunch) {
    try {
      const got = entriesFromPaycrunch(await fallbacks.paycrunch(), missing(), { fetchedAt, releaseLabel: plan.release.label });
      for (const [k, e] of got) results.set(k, e);
      sources.paycrunch = got.size;
    } catch (err) { log(`PayCrunch fallback failed: ${err.message}`); }
  }

  const stillMissing = missing();
  const cursorOut = stillMissing.length
    ? { $schemaVersion: 1, dataYear: api.year, utcDay: api.utcDay, startedAt: cursor?.startedAt ?? fetchedAt, queriesUsed: api.used,
        stopReason: api.stopReason, pending: api.pendingCells.map((c) => c.id), need13: api.need13Cells.map((c) => c.id),
        entries: [...results.values()].filter((e) => e.source === 'bls-api-v1') }
    : null;
  if (stillMissing.length) return { snapshot: null, cursor: cursorOut, used: api.used, stopReason: api.stopReason, sources, missing: stillMissing.length };

  const entries = cells.map((c) => ({ key: keyOf(c), ...results.get(keyOf(c)) }));
  const snapshot = {
    $schemaVersion: 1,
    seed: false,                 // data/wages-snapshot.json ships as a seed (seed: true) until a refresh replaces it
    generatedAt: fetchedAt,
    source: 'BLS Public Data API v1 (no key), OEWS; fallbacks per D-06 where marked',
    release: { ...plan.release, apiYear: api.year },
    formulas: { medianMonthly: 'medianHourly * 173.33 (derived)', medianAnnual: 'medianHourly * 2080 (derived)', annualOnly: 'medianHourly = medianAnnual / 2080 (derived, D-37)' },
    queriesUsed: api.used,
    sources,
    complete: true,
    entries,
  };
  return { snapshot, cursor: null, used: api.used, stopReason: api.stopReason, sources, missing: 0, previousYear: previous?.release?.apiYear ?? null };
}

export function report(snapshot, previous) {
  const prev = new Map((previous?.entries ?? []).map((e) => [e.key, e]));
  const changed = snapshot.entries.filter((e) => prev.has(e.key) && prev.get(e.key).medianHourly !== e.medianHourly);
  const unpublished = snapshot.entries.filter((e) => !e.published);
  const bySource = snapshot.entries.reduce((m, e) => ({ ...m, [e.source]: (m[e.source] ?? 0) + 1 }), {});
  const lines = [
    '# Wage snapshot report', '',
    `Generated ${snapshot.generatedAt}. Data year ${snapshot.release.apiYear}. Queries used today: ${snapshot.queriesUsed} of 25.`, '',
    `- Cells: ${snapshot.entries.length}; published: ${snapshot.entries.length - unpublished.length}; unpublished (suppressed by BLS): ${unpublished.length}.`,
    `- Sources: ${Object.entries(bySource).map(([k, v]) => `${k} ${v}`).join(', ')}.${bySource['paycrunch-state'] ? ' PayCrunch figures are lower fidelity (third-party copy of BLS data).' : ''}`,
    `- Annual-only cells (hourly derived = annual / 2,080, D-37): ${snapshot.entries.filter((e) => e.annualOnly).length}.`,
    `- Changed hourly medians vs previous snapshot: ${changed.length}.`, '',
  ];
  if (changed.length) { lines.push('| SOC | Area | Old | New |', '|---|---|---|---|'); for (const e of changed) lines.push(`| ${e.soc} | ${e.areaCode} | ${prev.get(e.key).medianHourly ?? '—'} | ${e.medianHourly ?? '—'} |`); lines.push(''); }
  if (unpublished.length) { lines.push('## Unpublished cells (the app falls back to Florida statewide, then national)', ''); for (const e of unpublished) lines.push(`- ${e.soc} ${e.title} @ ${e.areaCode}: ${e.unpublishedReason}`); }
  return lines.join('\n') + '\n';
}

async function writeAtomic(file, text) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file + '.tmp', text);
  await rename(file + '.tmp', file);
}

async function download(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res;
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
  const cursorPath = path.join(root, 'data/.oews-cursor.json');
  const readJson = async (p) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return null; } };
  const previous = await readJson(outPath);
  const saved = await readJson(cursorPath);
  const cursor = saved && !saved.done ? saved : null;   // a "done" marker means the last run completed
  const yy = String(plan.release.apiYear).slice(-2);
  const fallbacks = process.argv.includes('--no-fallbacks') ? null : {
    oewsFiles: async () => Promise.all(['ma', 'st', 'nat'].map(async (kind) => ({ kind, buffer: Buffer.from(await (await download(`https://www.bls.gov/oes/special-requests/oesm${yy}${kind}.zip`)).arrayBuffer()) }))),
    paycrunch: async () => (await download('https://paycrunch.co/api/v1/state-wages.json')).json(),
  };
  const r = await run({ plan, previous, cursor, fallbacks });
  if (r.cursor) { await writeAtomic(cursorPath, JSON.stringify(r.cursor, null, 2) + '\n'); console.log(`cursor written (${r.stopReason ?? 'incomplete'}): ${r.cursor.pending.length} pending, ${r.missing} cells missing`); }
  if (!r.snapshot) { console.log('snapshot not replaced: not every cell is filled or confirmed unpublished yet'); return; }
  if (previous && Number(r.snapshot.release.apiYear) < Number(previous.release?.apiYear ?? 0)) throw new Error('refusing to downgrade the data year');
  await writeAtomic(outPath, JSON.stringify(r.snapshot, null, 2) + '\n');
  await writeAtomic(path.join(root, 'data/wages-snapshot.report.md'), report(r.snapshot, previous));
  // Replace any cursor with a "done" marker: the Actions cache keeps the newest file, so an old
  // partial cursor must never be restored after a complete run (refresh-wages.yml).
  if (cursor || saved) await writeAtomic(cursorPath, JSON.stringify({ $schemaVersion: 1, done: true, completedAt: r.snapshot.generatedAt }) + '\n');
  console.log(`wrote ${outPath}: ${r.snapshot.entries.length} cells, ${r.used} queries, sources ${JSON.stringify(r.sources)}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
