// 01-fetch-oews-v1.mjs — fetch ONE real OEWS series from BLS Public Data API v1 (no key, D-03)
// and turn it into a wage-snapshot entry with derived monthly/annual figures (D-04).
//
// Default series: OEUM004530000000043303108
//   OE survey | U not seasonally adjusted | M metro | 0045300 Tampa-St. Petersburg-Clearwater, FL
//   | 000000 cross-industry | 433031 Bookkeeping, Accounting, and Auditing Clerks (SOC 43-3031)
//   | 08 Hourly median wage
//   (area code checked in oe.area, occupation in oe.occupation, datatype in oe.datatype, 2026-12-11)
//
// Request: v1 "Single Series" signature, GET https://api.bls.gov/publicAPI/v1/timeseries/data/<ID>
// (https://www.bls.gov/developers/api_signature.htm). No registrationkey, no catalog/calculations/
// annualaverage: those are v2-only. One GET = 1 of the 25 daily v1 queries.
//
// Why it is good:
// - Fails loudly on transport errors (HTTP 4xx/5xx incl. 429) and on any status other than
//   REQUEST_SUCCEEDED, and keeps message[] even on success (BLS reports "No Data Available" and
//   "Invalid Series" inside a REQUEST_SUCCEEDED body — see the API FAQ example).
// - Accepts Results as an array (v1 docs samples) or an object (v2 "latest" sample), so a change in
//   shape does not silently drop data.
// - Treats "not published" as data, not as an error: missing series, empty data[], footnote 8
//   "Estimate not released", or a non-numeric value → published:false with a reason, never a guess.
// - Footnote 5 (">= $115.00/hour") → topCoded:true (value is a lower bound).
// - Monthly = hourly x 173.33 and annual = hourly x 2,080, both listed in derivedFields (D-04).
// - All parsing is pure (parseV1Response, toSnapshotEntry) so tests run offline; fetch is injectable.
//
// Usage: node 01-fetch-oews-v1.mjs [SERIES_ID]
// Verified: see the bottom of this file.

export const V1_ENDPOINT = 'https://api.bls.gov/publicAPI/v1/timeseries/data/';
export const HOURS_PER_MONTH = 173.33; // 2,080 / 12, rounded as fixed by D-04
export const HOURS_PER_YEAR = 2080;

const SERIES_RE = /^OEU([NSM])(\d{7})(\d{6})(\d{6})(\d{2})$/;

export class BlsError extends Error {
  constructor(message, details = {}) { super(message); this.name = 'BlsError'; Object.assign(this, details); }
}

const round2 = (n) => Math.round(n * 100) / 100;

/** Pick the OEWS observation: the one flagged latest, else the newest annual (A01) entry. */
function pickObservation(data) {
  const annual = data.filter((d) => d && d.period === 'A01');
  return annual.find((d) => d.latest === 'true') ?? annual.sort((a, b) => Number(b.year) - Number(a.year))[0];
}

/**
 * Parse a v1 JSON body for one series. Pure; never throws for "no data", only for a failed request.
 * @returns {{published:boolean, reason?:string, value?:number, year?:string, period?:string,
 *            footnoteCodes:string[], topCoded:boolean, messages:string[]}}
 */
export function parseV1Response(body, seriesId) {
  if (!body || typeof body !== 'object') throw new BlsError('BLS response is not a JSON object');
  const messages = Array.isArray(body.message) ? body.message.map(String) : [];
  if (body.status !== 'REQUEST_SUCCEEDED') {
    throw new BlsError(`BLS request failed: status=${body.status ?? 'missing'}`, { status: body.status, messages });
  }
  // v1 samples: Results: [ { series: [...] } ]; v2 "latest" sample: Results: { series: [...] }
  const blocks = Array.isArray(body.Results) ? body.Results : body.Results ? [body.Results] : [];
  const allSeries = blocks.flatMap((b) => (Array.isArray(b?.series) ? b.series : []));
  const series = allSeries.find((s) => s?.seriesID === seriesId);
  const base = { footnoteCodes: [], topCoded: false, messages };

  if (!series) return { ...base, published: false, reason: 'series-missing' };
  const data = Array.isArray(series.data) ? series.data : [];
  if (data.length === 0) {
    const invalid = messages.some((m) => /invalid series|does not exist/i.test(m));
    return { ...base, published: false, reason: invalid ? 'invalid-series' : 'no-data' };
  }
  const obs = pickObservation(data);
  if (!obs) return { ...base, published: false, reason: 'no-annual-observation' };

  const footnoteCodes = (obs.footnotes ?? []).map((f) => f?.code).filter((c) => c != null && c !== '').map(String);
  const topCoded = footnoteCodes.includes('5');
  const value = Number(obs.value);
  const common = { ...base, footnoteCodes, topCoded, year: String(obs.year), period: obs.period };
  if (footnoteCodes.includes('8')) return { ...common, published: false, reason: 'suppressed' };
  if (typeof obs.value !== 'string' || obs.value.trim() === '' || !Number.isFinite(value) || value <= 0) {
    return { ...common, published: false, reason: 'suppressed' }; // e.g. "-" or "" in place of a number
  }
  return { ...common, published: true, value };
}

/** Turn a parsed hourly-median (datatype 08) result into a snapshot entry. */
export function toSnapshotEntry(seriesId, parsed, { fetchedAt = new Date().toISOString(), source = 'bls-api-v1' } = {}) {
  const m = SERIES_RE.exec(seriesId);
  if (!m) throw new BlsError(`not an OEWS series ID: ${seriesId}`);
  const [, areaType, areaCode, , occ, datatype] = m;
  if (datatype !== '08') throw new BlsError(`expected datatype 08 (hourly median), got ${datatype}`);
  const entry = {
    seriesId,
    soc: `${occ.slice(0, 2)}-${occ.slice(2)}`,
    areaType,
    areaCode,
    source,
    dataYear: parsed.year ?? null,
    period: parsed.period ?? null,
    fetchedAt,
    published: parsed.published,
    medianHourly: null,
    medianMonthly: null,
    medianAnnual: null,
    derived: false,
    derivedFields: [],
    topCoded: parsed.topCoded,
    footnoteCodes: parsed.footnoteCodes,
  };
  if (!parsed.published) return { ...entry, unpublishedReason: parsed.reason };
  const h = parsed.value;
  return {
    ...entry,
    medianHourly: h,
    medianMonthly: round2(h * HOURS_PER_MONTH), // derived (D-04)
    medianAnnual: Math.round(h * HOURS_PER_YEAR), // derived (D-04); may differ from BLS's own annual by ~±$15
    derived: true,
    derivedFields: ['medianMonthly', 'medianAnnual'],
    formulas: { medianMonthly: 'medianHourly * 173.33', medianAnnual: 'medianHourly * 2080' },
  };
}

/** GET one series from v1. fetchImpl is injectable for tests. Throws BlsError on transport failure. */
export async function fetchSeriesV1(seriesId, { fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  if (!SERIES_RE.test(seriesId)) throw new BlsError(`refusing to spend a query on an invalid ID: ${seriesId}`);
  let res;
  try {
    res = await fetchImpl(V1_ENDPOINT + seriesId, {
      headers: { Accept: 'application/json', 'User-Agent': 'LumenAI-OrgDesigner-DataBot/1.0' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new BlsError(`network error calling api.bls.gov: ${err.cause?.message ?? err.message}`, { cause: err });
  }
  if (!res.ok) {
    // FAQ: 429 = too many requests; 400 syntax; 500 server. Retrying spends more of the 25/day.
    throw new BlsError(`HTTP ${res.status} from api.bls.gov`, { httpStatus: res.status, retryable: res.status === 429 || res.status >= 500 });
  }
  let body;
  try { body = await res.json(); } catch { throw new BlsError('api.bls.gov returned non-JSON'); }
  return parseV1Response(body, seriesId);
}

// CLI
if (import.meta.url === `file://${process.argv[1]}`) {
  const id = process.argv[2] ?? 'OEUM004530000000043303108';
  try {
    const parsed = await fetchSeriesV1(id);
    console.log(JSON.stringify(toSnapshotEntry(id, parsed), null, 2));
    if (parsed.messages.length) console.error('BLS messages:', parsed.messages);
  } catch (err) {
    console.error(`${err.name}: ${err.message}`);
    process.exitCode = 1;
  }
}

// Verified (live): Not run live: api.bls.gov is not allowed by this session's network policy.
//   `node 01-fetch-oews-v1.mjs` → "BlsError: network error calling api.bls.gov: getaddrinfo ENOTFOUND
//   api.bls.gov", exit code 1; `curl` to the same URL → agent proxy "CONNECT tunnel failed, response 403"
//   (host not allowed), 2026-12-11. No proxy workaround or third-party fetcher was used.
// Verified (offline): node --test 01-fetch-oews-v1.test.mjs → 7 passed, 0 failed, 2026-12-11,
//   using a documented-format sample response (NOT real BLS data).
