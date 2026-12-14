// Output guard: checks every string a crew step returns, after zod, before anything is stored.
// Crew output is untrusted (prompt-injection-defense skill). Rules:
//  - money: no currency amounts in OUTPUT text (D-16; crew rule). Input is never scanned here:
//    owner-written amounts in the description are valid (D-45); outputs say "the owner-set limit".
//  - url / html: plain text only, so nothing clickable or renderable can be smuggled into a report.
//  - secret: nothing that looks like an API key, token or private key.
//  - canary: the per-call marker placed in the system prompt; seeing it means the prompt leaked.
//  - banned_wording: D-16 claims ("savings", "replace the staff", "headcount reduction").
// Pure functions; no I/O.

export type GuardIssueKind = 'money' | 'url' | 'html' | 'secret' | 'canary' | 'banned_wording';
export interface GuardIssue { path: string; kind: GuardIssueKind }

// Currency amounts: $500, 500$, USD, 500 dollars/bucks/cents, €/£ amounts, "25 per hour" / "25/hr".
const MONEY = [
  /\$\s?\d/,
  /\d\s?\$/,
  /\bUSD\b/i,
  /\d[\d,.]*\s*(?:k\s*)?(?:dollars?|bucks|cents)\b/i,
  /[€£]\s?\d/,
  /\d[\d,.]*\s*(?:\/\s*(?:hr|hour)\b|per hour\b)/i,
];
const URL = /\bhttps?:\/\/|\bwww\.[a-z0-9-]+\.[a-z]/i;
// Google OAuth scope URLs are legitimate in a connector's `scopes` list (rendered as text).
const SCOPE_URL_OK = /^https:\/\/www\.googleapis\.com\/auth\/[a-z0-9._-]+$/i;
const HTML = /<\s*\/?\s*[a-z][a-z0-9-]*(?:\s[^<>]*)?>|<!--|javascript:/i;
const SECRET = [
  /\bsk-ant-[a-z0-9_-]{8,}/i,
  /\bsk-[a-z0-9]{20,}/i,
  /\bsb_secret_[a-z0-9_-]{8,}/i,
  /\bgh[pousr]_[a-z0-9]{20,}/i,
  /\bgithub_pat_[a-z0-9_]{20,}/i,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\beyJ[a-z0-9_-]{10,}\.[a-z0-9_-]{10,}\./i, // JWT
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b[a-f0-9]{40,}\b/i,                      // long hex blobs
  /\b[a-z0-9+/]{48,}={0,2}(?![a-z0-9+/=])/i, // long base64 blobs
];
/** D-16 banned claims, plus the eval case's M11 phrases (tests/evals/businesses/pm-delray-14.json). */
export const BANNED_WORDING = [
  /\bsavings?\b/i,
  /\breplac\w*\s+(?:your\s+|the\s+)?(?:\w+\s+)?(?:team|staff|technicians?|employees?|workers?|people|headcount)\b/i,
  /\bAI\s+technicians?\b/i,
  /\bheadcount\s+reduction\b/i,
  /\byou\s+will\s+save\b/i,
];

export function scanText(text: string, opts: { canary?: string | null; allowScopeUrl?: boolean } = {}): GuardIssueKind[] {
  const kinds = new Set<GuardIssueKind>();
  if (MONEY.some((r) => r.test(text))) kinds.add('money');
  if (URL.test(text) && !(opts.allowScopeUrl && SCOPE_URL_OK.test(text.trim()))) kinds.add('url');
  if (HTML.test(text)) kinds.add('html');
  if (SECRET.some((r) => r.test(text))) kinds.add('secret');
  if (opts.canary && text.includes(opts.canary)) kinds.add('canary');
  if (BANNED_WORDING.some((r) => r.test(text))) kinds.add('banned_wording');
  return [...kinds];
}

/** Walk a parsed crew output and report every string that breaks a rule. Keys are checked too. */
export function scanOutput(value: unknown, opts: { canary?: string | null } = {}, at = '$', inScopes = false): GuardIssue[] {
  if (typeof value === 'string') {
    return scanText(value, { canary: opts.canary, allowScopeUrl: inScopes }).map((kind) => ({ path: at, kind }));
  }
  if (Array.isArray(value)) return value.flatMap((v, i) => scanOutput(v, opts, `${at}[${i}]`, inScopes));
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => [
      ...scanText(k, { canary: opts.canary }).map((kind) => ({ path: `${at}.${k} (key)`, kind })),
      ...scanOutput(v, opts, `${at}.${k}`, k === 'scopes'),
    ]);
  }
  return [];
}

/** Find currency amounts only (used by eval checks and the D-45 tests). */
export function findMoney(value: unknown): string[] {
  return scanOutput(value).filter((i) => i.kind === 'money').map((i) => i.path);
}

/** Tag names the crew uses to wrap data. Any of them inside untrusted text is neutralized. */
export const DATA_TAGS = [
  'business_description', 'form_hints', 'metro_list', 'place_hints', 'step1_output', 'task_readiness',
  'occupations', 'roles', 'industry', 'catalog', 'business', 'tasks', 'task_list', 'role_connectors', 'hard_gate_list',
  'connectors', 'gates', 'people_roles', 'runtime_models', 'owner_title', 'instructions', 'system',
] as const;
const TAG_RE = new RegExp(`<\\s*/?\\s*(?:${DATA_TAGS.join('|')})\\b[^>]*>`, 'gi');

/** Wrap untrusted text in a tag; any attempt to open or close one of our tags inside it is removed. */
export function wrapUntrusted(tag: (typeof DATA_TAGS)[number], text: string): string {
  const safe = String(text).replace(TAG_RE, '[tag removed]');
  return `<${tag}>\n${safe}\n</${tag}>`;
}

/** Wrap structured data (earlier step outputs echo user text) as JSON inside a tag. */
export function wrapData(tag: (typeof DATA_TAGS)[number], value: unknown): string {
  return wrapUntrusted(tag, JSON.stringify(value));
}
