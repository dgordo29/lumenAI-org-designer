// Static reference data the crew reads: the connector catalog (data/connectors.json) and the
// place-hint table (data/place-hints.json). Both are validated with zod on load (validate on
// read). Code, not the model, decides MCP status, prices and high-risk flags (crew/03, D-46).
import { z } from 'zod';
import { STATEWIDE_CODE, VALID_AREA_CODES } from './schemas.ts';

// ---------------------------------------------------------------------------------------------
// Connector catalog
// ---------------------------------------------------------------------------------------------

export const McpStatus = z.enum(['official', 'preview', 'community', 'none', 'unknown']);
export type McpStatus = z.infer<typeof McpStatus>;

const PriceRange = z.object({
  low: z.number().min(0),
  high: z.number().min(0),
  source: z.string().url(),
  checked: z.string(),
});

export const CatalogEntry = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,40}$/),
  name: z.string(),
  aliases: z.array(z.string()).default([]),
  category: z.string(),
  mcp: z.object({ status: McpStatus, source: z.string().url().nullable(), note: z.string().optional() }),
  typicalScopes: z.array(z.string()),
  scopesAreVendorNames: z.boolean().default(false),
  highRiskScopes: z.array(z.string()).default([]),
  highRiskOnWrite: z.boolean().default(false),
  highRiskNote: z.string().optional(),
  monthlyCostRange: PriceRange.nullable(),
  lastVerified: z.string().nullable(),
});
export type CatalogEntry = z.infer<typeof CatalogEntry>;

export const ConnectorCatalog = z.object({
  schemaVersion: z.literal('1'),
  version: z.string(),
  highRiskScopePattern: z.string(),
  connectors: z.array(CatalogEntry),
}).superRefine((c, ctx) => {
  const ids = new Set<string>();
  for (const e of c.connectors) {
    if (ids.has(e.id)) ctx.addIssue({ code: 'custom', message: `duplicate connector id ${e.id}` });
    ids.add(e.id);
    // A status other than unknown must cite a source and a check date.
    if (e.mcp.status !== 'unknown' && (!e.mcp.source || !e.lastVerified)) {
      ctx.addIssue({ code: 'custom', message: `${e.id}: status ${e.mcp.status} needs mcp.source and lastVerified` });
    }
  }
});
export type ConnectorCatalog = z.infer<typeof ConnectorCatalog>;

export function parseCatalog(json: unknown): ConnectorCatalog {
  return ConnectorCatalog.parse(json);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function catalogById(catalog: ConnectorCatalog, id: string | null): CatalogEntry | undefined {
  return id ? catalog.connectors.find((e) => e.id === id) : undefined;
}

/** Find a catalog entry by a system name the model or the owner used ("AppFolio", "QuickBooks"). */
export function catalogByName(catalog: ConnectorCatalog, name: string): CatalogEntry | undefined {
  const n = norm(name);
  if (!n) return undefined;
  return catalog.connectors.find((e) => [e.name, ...e.aliases].some((a) => norm(a) === n));
}

/** What the model sees: no MCP status, no prices (crew/03 inputs). */
export function catalogForPrompt(catalog: ConnectorCatalog) {
  return catalog.connectors.map((e) => ({ id: e.id, name: e.name, category: e.category, typicalScopes: e.typicalScopes }));
}

export interface ConnectorRiskInput {
  catalogId: string | null;
  access: 'read' | 'write' | 'read_write';
  scopes: readonly string[];
}

/** Connectors with write access to payments, payroll, bank data or tenant charges are high risk (crew/03, mistake 6). */
export function isHighRiskConnector(c: ConnectorRiskInput, catalog: ConnectorCatalog): boolean {
  const entry = catalogById(catalog, c.catalogId);
  const pattern = new RegExp(catalog.highRiskScopePattern, 'i');
  if (c.scopes.some((s) => pattern.test(s))) return true;
  if (entry && c.scopes.some((s) => entry.highRiskScopes.includes(s))) return true;
  const writes = c.access !== 'read';
  if (entry && writes && entry.highRiskOnWrite) return true;
  if (entry && writes && ['payments', 'payroll'].includes(entry.category)) return true;
  return false;
}

/** Categories whose high-risk scopes send messages outside the business (gmail.compose, messages:send, campaigns:send). */
export const OUTWARD_MESSAGE_CATEGORIES = new Set(['email', 'email_marketing', 'messaging', 'phone', 'support']);

/** The hard gate a high-risk connector needs (step 4 coverage check). Unknown systems default to money_movement. */
export function hardGateForConnector(catalogId: string | null, catalog: ConnectorCatalog): 'money_movement' | 'public_content' | 'contract_pricing' | 'external_message' {
  const cat = catalogById(catalog, catalogId)?.category;
  if (cat === 'advertising' || cat === 'listings') return 'public_content';
  if (cat === 'e_signature') return 'contract_pricing';
  if (cat && OUTWARD_MESSAGE_CATEGORIES.has(cat)) return 'external_message';
  return 'money_movement';
}

// ---------------------------------------------------------------------------------------------
// Place hints (D-45)
// ---------------------------------------------------------------------------------------------

const HintRow = z.object({
  place: z.string(),
  aliases: z.array(z.string()).default([]),
  areaCode: z.string().refine((c) => VALID_AREA_CODES.has(c), 'unknown area code'),
  verified: z.boolean(),
  ambiguous: z.boolean().default(false),
  county: z.string().optional(),
  note: z.string().optional(),
});

export const PlaceHints = z.object({
  schemaVersion: z.literal('1'),
  statewideCode: z.literal(STATEWIDE_CODE),
  areas: z.record(z.string(), z.string()),
  counties: z.array(HintRow),
  cities: z.array(HintRow),
});
export type PlaceHints = z.infer<typeof PlaceHints>;

export function parsePlaceHints(json: unknown): PlaceHints {
  return PlaceHints.parse(json);
}

/** Compact table for the step-1 prompt. */
export function placeHintsForPrompt(hints: PlaceHints) {
  return [...hints.counties, ...hints.cities].map((r) => ({ place: r.place, areaCode: r.areaCode }));
}

export interface PlaceMatch { place: string; areaCode: string; index: number; verified: boolean }

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Places from the table named in the text, in order of first mention. Longer names win over
 * shorter ones at the same spot ("Miami Beach" over "Miami"). Ambiguous names (also common person
 * names, such as "Stuart") count only when the text mentions Florida or `floridaContext` is true.
 */
export function findPlaces(text: string, hints: PlaceHints, floridaContext = false): PlaceMatch[] {
  const florida = floridaContext || /\bflorida\b|\bFL\b/.test(text);
  const rows = [...hints.counties, ...hints.cities]
    .flatMap((r) => [r.place, ...r.aliases].map((name) => ({ name, r })))
    .sort((a, b) => b.name.length - a.name.length);
  const taken: Array<[number, number]> = [];
  const found: PlaceMatch[] = [];
  for (const { name, r } of rows) {
    if (r.ambiguous && !florida) continue;
    const re = new RegExp(`(?<![A-Za-z])${escapeRe(name)}(?![A-Za-z])`, 'gi');
    for (const m of text.matchAll(re)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (taken.some(([s, e]) => start < e && end > s)) continue;
      taken.push([start, end]);
      found.push({ place: r.place, areaCode: r.areaCode, index: start, verified: r.verified });
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

export interface MetroDecision { code: string | null; note: string | null }

/**
 * Decide business.metroAreaCode (crew/01 rules): the user's dropdown wins; otherwise a place the
 * description names in the table wins over the model's guess; otherwise the model's guess
 * (already validated as one of the 11 codes) stands.
 */
export function decideMetro(args: {
  formCode: string | null;
  modelCode: string | null;
  description: string;
  hints: PlaceHints;
}): MetroDecision {
  const { formCode, modelCode, description, hints } = args;
  if (formCode) {
    return { code: formCode, note: modelCode && modelCode !== formCode ? `Area set from the owner's dropdown choice (${formCode}), not the description.` : null };
  }
  const matches = findPlaces(description, hints, modelCode !== null);
  if (matches.length === 0) return { code: modelCode, note: null };
  const codes = [...new Set(matches.map((m) => m.areaCode))];
  if (modelCode && codes.includes(modelCode)) return { code: modelCode, note: null };
  const first = matches[0]!;
  return {
    code: first.areaCode,
    note: `Area set to ${first.areaCode} from the place named in the description (${first.place}) using LumenAI's place table${modelCode ? `, not the model's guess ${modelCode}` : ''}.`,
  };
}
