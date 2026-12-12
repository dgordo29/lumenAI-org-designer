// Wage lookup with provenance (D-04, D-06, D-31, D-36, D-37). Server-only: the browser gets
// wage figures only inside a report. Loads the bundled snapshot (data/wages-snapshot.json,
// written by scripts/fetch-oews.mjs). Fallback order: metro -> Florida statewide -> national,
// always labeled. Monthly and annual are re-derived here from the hourly median (D-04).
// No imports except the JSON, so Node 22 can run this file directly in tests.
// Type-only import (erased at runtime, so Node can run this file without resolving it).
import type { FallbackLevel, WageStatus, WageResult } from './economics.js';
import bundled from '../../../data/wages-snapshot.json' with { type: 'json' };
import occupationsFile from '../../../data/occupations.json' with { type: 'json' };

export const NATIONAL_AREA = '0000000';
export const FLORIDA_AREA = '1200000';
const HOURS_PER_MONTH = 173.33;
const HOURS_PER_YEAR = 2080;

/** The 12 areas (docs/data/oews-series-plan.json; a test keeps them in lockstep). */
export const AREAS: Record<string, { name: string; type: 'M' | 'S' | 'N' }> = {
  '0033100': { name: 'Miami-Fort Lauderdale-West Palm Beach, FL', type: 'M' },
  '0045300': { name: 'Tampa-St. Petersburg-Clearwater, FL', type: 'M' },
  '0036740': { name: 'Orlando-Kissimmee-Sanford, FL', type: 'M' },
  '0027260': { name: 'Jacksonville, FL', type: 'M' },
  '0035840': { name: 'North Port-Bradenton-Sarasota, FL', type: 'M' },
  '0015980': { name: 'Cape Coral-Fort Myers, FL', type: 'M' },
  '0029460': { name: 'Lakeland-Winter Haven, FL', type: 'M' },
  '0019660': { name: 'Deltona-Daytona Beach-Ormond Beach, FL', type: 'M' },
  '0037340': { name: 'Palm Bay-Melbourne-Titusville, FL', type: 'M' },
  '0038940': { name: 'Port St. Lucie, FL', type: 'M' },
  [FLORIDA_AREA]: { name: 'Florida', type: 'S' },
  [NATIONAL_AREA]: { name: 'National', type: 'N' },
};

export type { FallbackLevel, WageStatus, WageResult };

export interface SnapshotEntry {
  key: string;
  seriesId: string;
  soc: string;
  title?: string;
  areaCode: string;
  areaType?: string;
  areaName?: string;
  source: string;
  fetchedAt?: string;
  dataYear: string | null;
  published: boolean;
  unpublishedReason?: string;
  medianHourly?: number | null;
  medianMonthly?: number | null;
  medianAnnual?: number | null;
  annualOnly?: boolean;
  topCoded?: boolean;
  lowerFidelity?: boolean;
  seed?: boolean;
  [extra: string]: unknown;
}

export interface Snapshot {
  $schemaVersion: number;
  seed?: boolean;
  complete?: boolean;
  generatedAt: string;
  release: { label: string; apiYear: string; [extra: string]: unknown };
  entries: SnapshotEntry[];
  [extra: string]: unknown;
}

export const PENDING_NOTE = 'Local median wage not loaded yet for this occupation.';

const round2 = (x: number): number => (Math.sign(x) * Math.round((Math.abs(x) + Number.EPSILON) * 100)) / 100 || 0;

/** Validate on read (schema-validation skill). Throws with the first problem found. */
export function parseSnapshot(raw: unknown): Snapshot {
  const fail = (m: string): never => { throw new Error(`wages snapshot invalid: ${m}`); };
  if (!raw || typeof raw !== 'object') return fail('not an object');
  const s = raw as Record<string, unknown>;
  if (s.$schemaVersion !== 1) fail(`unsupported $schemaVersion ${String(s.$schemaVersion)}`);
  if (typeof s.generatedAt !== 'string') fail('generatedAt missing');
  const rel = s.release as Record<string, unknown> | undefined;
  if (!rel || typeof rel.apiYear !== 'string' || typeof rel.label !== 'string') fail('release.label / release.apiYear missing');
  if (!Array.isArray(s.entries)) return fail('entries missing');
  const seen = new Set<string>();
  for (const [i, e] of (s.entries as Record<string, unknown>[]).entries()) {
    if (typeof e.soc !== 'string' || !/^\d{2}-\d{4}$/.test(e.soc)) fail(`entries[${i}].soc`);
    if (typeof e.areaCode !== 'string' || !/^\d{7}$/.test(e.areaCode)) fail(`entries[${i}].areaCode`);
    if (typeof e.seriesId !== 'string') fail(`entries[${i}].seriesId`);
    if (typeof e.source !== 'string') fail(`entries[${i}].source`);
    if (typeof e.published !== 'boolean') fail(`entries[${i}].published`);
    if (e.published) {
      const h = e.medianHourly;
      if (typeof h !== 'number' || !Number.isFinite(h) || h <= 0 || h > 1000) fail(`entries[${i}].medianHourly`);
    }
    const k = `${e.soc}|${e.areaCode}`;
    if (seen.has(k)) fail(`duplicate cell ${k}`);
    seen.add(k);
  }
  return raw as Snapshot;
}

export interface SnapshotInfo {
  seed: boolean;
  complete: boolean;
  generatedAt: string;
  dataYear: string;
  period: string;
  cells: number;
  publishedCells: number;
  banner: string | null;   // text for the UI when the snapshot is only a seed
}

export function createWageLookup(snapshotRaw: unknown) {
  const snap = parseSnapshot(snapshotRaw);
  const cells = new Map(snap.entries.map((e) => [`${e.soc}|${e.areaCode}`, e]));
  const period = snap.release.label;

  const info = (): SnapshotInfo => ({
    seed: snap.seed === true,
    complete: snap.complete === true,
    generatedAt: snap.generatedAt,
    dataYear: snap.release.apiYear,
    period,
    cells: snap.entries.length,
    publishedCells: snap.entries.filter((e) => e.published).length,
    banner: snap.seed === true ? PENDING_NOTE : null,
  });

  const nameOf = (code: string, e?: SnapshotEntry): string | null => e?.areaName ?? AREAS[code]?.name ?? null;

  function fromEntry(soc: string, requested: string, e: SnapshotEntry, level: FallbackLevel, note: string | null): WageResult {
    const hourly = e.medianHourly as number;
    // D-37: for an annual-only cell the published annual is kept as annualDerived's source and monthly is
    // derived from the UNROUNDED hourly (annual / 2,080); only the display values are rounded.
    const annual = e.annualOnly === true && typeof e.medianAnnual === 'number' && e.medianAnnual > 0 ? e.medianAnnual : null;
    const exactHourly = annual !== null ? annual / HOURS_PER_YEAR : hourly;
    const fidelity = e.lowerFidelity === true || e.source === 'paycrunch-state';
    const extra = [
      e.annualOnly ? 'Hourly figure derived from the published annual median (annual / 2,080).' : null,
      fidelity ? 'Lower-fidelity third-party copy of BLS data.' : null,
      e.topCoded ? 'Top-coded: BLS reports this as a lower bound.' : null,
    ].filter(Boolean) as string[];
    return {
      soc, requestedAreaCode: requested, areaCode: e.areaCode, areaName: nameOf(e.areaCode, e), fallbackLevel: level, status: 'published',
      hourlyMedian: hourly, monthlyDerived: round2(exactHourly * HOURS_PER_MONTH), annualDerived: annual !== null ? round2(annual) : round2(hourly * HOURS_PER_YEAR), derived: true,
      hourlyDerivedFromAnnual: e.annualOnly === true, seriesId: e.seriesId, dataYear: e.dataYear ?? snap.release.apiYear, period, source: e.source,
      lowerFidelity: fidelity, topCoded: e.topCoded === true,
      note: [note, ...extra].filter(Boolean).join(' ') || null,
    };
  }

  /** wage(soc, areaCode): metro -> Florida statewide -> national. Never throws for a missing cell. */
  function wage(soc: string, areaCode: string): WageResult {
    const levels: [string, FallbackLevel][] = [];
    const known = AREAS[areaCode];
    if (known?.type === 'M') levels.push([areaCode, 'metro']);
    if (known?.type === 'M' || areaCode === FLORIDA_AREA) levels.push([FLORIDA_AREA, 'florida-statewide']);
    levels.push([NATIONAL_AREA, 'national']);
    const requestedName = nameOf(areaCode) ?? areaCode;

    let allUnpublished = true;   // every level tried has a cell and BLS published none
    const skipped: string[] = [];
    if (!known) skipped.push(`Area ${areaCode} is not one of the covered Florida areas`);
    for (const [code, level] of levels) {
      const e = cells.get(`${soc}|${code}`);
      if (e?.published && typeof e.medianHourly === 'number') {
        const why = skipped.length ? `${skipped.join('; ')}; showing the ${level === 'florida-statewide' ? 'Florida statewide' : 'national'} median instead.` : null;
        return fromEntry(soc, areaCode, e, level, why);
      }
      if (e && !e.published) { skipped.push(`${nameOf(code, e)} median not published by BLS`); }
      else { allUnpublished = false; skipped.push(`${nameOf(code) ?? code} wage pending`); }
    }
    const status: WageStatus = allUnpublished && !snap.seed ? 'suppressed' : 'pending';
    return {
      soc, requestedAreaCode: areaCode, areaCode: null, areaName: requestedName, fallbackLevel: 'none', status,
      hourlyMedian: null, monthlyDerived: null, annualDerived: null, derived: true, hourlyDerivedFromAnnual: false,
      seriesId: null, dataYear: null, period: null, source: null, lowerFidelity: false, topCoded: false,
      note: status === 'suppressed' ? `BLS does not publish a median for ${soc} in ${requestedName}, Florida or nationally.` : PENDING_NOTE,
    };
  }

  return { wage, info };
}

const bundledLookup = createWageLookup(bundled);
export const wage = bundledLookup.wage;
export const snapshotInfo = bundledLookup.info;

export interface Occupation { soc: string; title: string; group?: string }
const OCCUPATIONS: readonly Occupation[] = occupationsFile.occupations;
const COVERED = new Set(OCCUPATIONS.map((o) => o.soc));
/** The 44 D-19 occupations (2018 SOC + official title), from data/occupations.json. */
export const occupations = (): readonly Occupation[] => OCCUPATIONS;
export const isCoveredSoc = (soc: string): boolean => COVERED.has(soc);
