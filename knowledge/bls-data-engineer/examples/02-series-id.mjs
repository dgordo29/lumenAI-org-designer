// 02-series-id.mjs — build, parse and validate OEWS series IDs (BLS survey "OE").
//
// What it shows: the 25-character OEWS series ID as documented in
// https://download.bls.gov/pub/time.series/oe/oe.txt (Section 4):
//   OE | U | areatype(1) | area_code(7) | industry_code(6) | occupation_code(6) | datatype_code(2)
// Area types come from oe.areatype (N national, S state, M metro/nonmetro), datatypes from
// oe.datatype (08 = Hourly median wage, 13 = Annual median wage).
//
// Why it is good:
// - One pure function per direction (build / parse), no I/O, so CI can test it without the network.
// - It rejects what the API docs say is invalid (lower case, special characters) before a query is
//   spent: BLS counts a query even when every series in it is malformed, and v1 allows only 25/day.
// - It refuses industry codes other than 000000 for state/metro areas (cross-industry is the only
//   industry published below national level, per oe.txt "Summary Data Available").
// - It accepts SOC as "43-3031" or "433031" and always emits the hyphen-free 6-digit OEWS code.
//
// Verified: node --test 02-series-id.test.mjs → see the Verified line in that file.

export const AREA_TYPES = Object.freeze({ N: 'National', S: 'State', M: 'Metropolitan or nonmetropolitan area' });

// Subset of oe.datatype used by LumenAI (full list in docs/oews-series-id-format.md).
export const DATATYPES = Object.freeze({
  '01': 'Employment',
  '03': 'Hourly mean wage',
  '04': 'Annual mean wage',
  '08': 'Hourly median wage',
  '13': 'Annual median wage',
});

export const SERIES_ID_RE = /^OEU([NSM])(\d{7})(\d{6})(\d{6})(\d{2})$/;

/** "43-3031" | "433031" -> "433031". Throws on anything else. */
export function toOccCode(soc) {
  const s = String(soc).trim();
  const m = /^(\d{2})-?(\d{4})$/.exec(s);
  if (!m) throw new TypeError(`SOC must look like 43-3031 or 433031, got ${JSON.stringify(soc)}`);
  return m[1] + m[2];
}

/** "433031" -> "43-3031" */
export function toSoc(occCode) {
  if (!/^\d{6}$/.test(occCode)) throw new TypeError(`occupation code must be 6 digits, got ${occCode}`);
  return `${occCode.slice(0, 2)}-${occCode.slice(2)}`;
}

/**
 * Build an OEWS series ID.
 * @param {{areaType:'N'|'S'|'M', areaCode:string, soc:string, datatype?:string, industry?:string}} p
 */
export function buildSeriesId({ areaType, areaCode, soc, datatype = '08', industry = '000000' }) {
  if (!(areaType in AREA_TYPES)) throw new RangeError(`areaType must be N, S or M, got ${areaType}`);
  if (!/^\d{7}$/.test(areaCode)) throw new RangeError(`areaCode must be 7 digits, got ${areaCode}`);
  if (areaType === 'N' && areaCode !== '0000000') throw new RangeError('national areaCode is 0000000');
  if (areaType === 'S' && !/^\d{2}00000$/.test(areaCode)) throw new RangeError('state areaCode is FIPS + 00000, e.g. 1200000');
  if (!/^\d{6}$/.test(industry)) throw new RangeError(`industry must be 6 digits, got ${industry}`);
  if (areaType !== 'N' && industry !== '000000') {
    throw new RangeError('state and metro OEWS data are cross-industry only (industry 000000)');
  }
  if (!/^\d{2}$/.test(datatype) || Number(datatype) < 1 || Number(datatype) > 17) {
    throw new RangeError(`datatype must be 01..17, got ${datatype}`);
  }
  const occ = toOccCode(soc);
  if (occ.endsWith('0') && occ !== '000000') {
    // 2018 SOC: detailed occupations end in a digit other than 0; codes ending in 0 are broad groups.
    // OEWS does publish some aggregates, but LumenAI only maps roles to detailed occupations.
    throw new RangeError(`${toSoc(occ)} is not a detailed SOC occupation (ends in 0)`);
  }
  return `OEU${areaType}${areaCode}${industry}${occ}${datatype}`;
}

/** Parse an OEWS series ID into its parts. Throws if it is not a valid 25-char OE ID. */
export function parseSeriesId(id) {
  if (typeof id !== 'string') throw new TypeError('series ID must be a string');
  if (id !== id.toUpperCase()) throw new RangeError('series IDs must be upper case (BLS API signatures page)');
  const m = SERIES_ID_RE.exec(id);
  if (!m) throw new RangeError(`not a 25-character OEWS series ID: ${id}`);
  const [, areaType, areaCode, industry, occ, datatype] = m;
  return {
    survey: 'OE',
    seasonal: 'U',
    areaType,
    areaTypeName: AREA_TYPES[areaType],
    areaCode,
    industry,
    occupationCode: occ,
    soc: toSoc(occ),
    datatype,
    datatypeName: DATATYPES[datatype] ?? `datatype ${datatype}`,
  };
}

export function isValidSeriesId(id) {
  try { parseSeriesId(id); return true; } catch { return false; }
}

// CLI: node 02-series-id.mjs OEUM004530000000043303108
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const id of process.argv.slice(2)) console.log(id, parseSeriesId(id));
}
