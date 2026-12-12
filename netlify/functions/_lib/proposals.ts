// Agent Console proposals (D-12, D-17, D-32, D-40): create, show, approve, reject.
//
// A proposal is data the model produced via `propose_change`. It is validated against a fresh
// read of `main` when stored, shown to the owner as a server-rendered unified diff with risk
// highlights, and bound to a contentHash. Approve re-checks everything with the SAME validator
// against `main` again, moves the record pending -> committing with a compare-and-swap (so a
// double click or replay can never commit twice), then makes one atomic commit.
//
// Record: console/proposals/{id}. Status: pending -> committing -> committed | stale | failed;
// pending -> rejected | expired. A transient GitHub error during Approve returns the record to
// pending so the owner can try again; the freshness check makes a retry after a partial success
// fail as stale instead of committing twice.
import { createHash, randomUUID } from 'node:crypto';
import { structuredPatch, formatPatch } from 'diff';
import { z } from 'zod';
import { casUpdate, type KV } from './console-store.ts';
import {
  LIMITS, describeProblem, validateProposalFiles, type CurrentFile, type NormalizedFile, type Problem,
} from './policy.ts';
import {
  GitHubError, StaleError, commitUrl, getHead, readFilesAt, writeCommit, type GitHubConfig,
} from './github.ts';

export const PROPOSAL_TTL_MS = 24 * 60 * 60 * 1000;
const ID_RE = /^[0-9a-f-]{36}$/;
const HASH_RE = /^[0-9a-f]{64}$/;

export type ProposalStatus = 'pending' | 'committing' | 'committed' | 'stale' | 'failed' | 'rejected' | 'expired';

export interface RiskHighlight {
  path: string;
  line: number | null;     // line number in the NEW file
  kind: 'external_url' | 'new_external_host' | 'script_tag' | 'fetch_call' | 'service_worker_register'
    | 'inline_handler' | 'html_injection_sink' | 'dynamic_code' | 'iframe' | 'agent_instructions'
    | 'import_attributes';
  excerpt: string;
}

export interface ProposalFile {
  path: string;
  action: 'create' | 'update';
  newContent: string;
  baseBlobSha: string | null;
  diff: string;              // unified diff, rendered on the server
  added: number;
  removed: number;
}

export interface ProposalRecord {
  schemaVersion: 1;
  id: string;
  agentName: string;
  summary: string;
  createdBy: string;         // Supabase user id (sub)
  createdAt: number;         // epoch ms (retention sweep reads this)
  updatedAt: number;
  status: ProposalStatus;
  baseCommitSha: string;
  files: ProposalFile[];
  highlights: RiskHighlight[];
  deploys: boolean;          // false when every path is under docs/, knowledge/, .claude/ or crew/ (D-17)
  contentHash: string;
  commitSha?: string;
  commitUrl?: string;
  error?: string;
  problems?: Problem[];
  decidedBy?: string;
  decidedAt?: number;
}

const toolInputSchema = z.object({
  summary: z.string().min(1).max(LIMITS.maxSummaryChars),
  files: z.array(z.object({ path: z.string().max(LIMITS.maxPathLength * 4), newContent: z.string() }).strict()).min(1).max(LIMITS.maxFiles),
}).strict();

/** D-17: these prefixes don't trigger a production deploy (scripts/netlify-ignore.sh). */
const NO_DEPLOY_PREFIXES = ['docs/', 'knowledge/', '.claude/', 'crew/'];
export function changeDeploys(paths: string[]): boolean {
  return paths.some((p) => !NO_DEPLOY_PREFIXES.some((x) => p.startsWith(x)));
}

/** sha256 over canonical JSON of exactly what the owner reviews and what gets committed. */
export function proposalHash(p: Pick<ProposalRecord, 'agentName' | 'summary' | 'baseCommitSha'> & { files: Pick<ProposalFile, 'path' | 'newContent' | 'baseBlobSha'>[] }): string {
  const files = [...p.files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((f) => [f.path, f.baseBlobSha, f.newContent]);
  const canonical = JSON.stringify(['lumenai-console-proposal-v1', p.agentName, p.summary, p.baseCommitSha, files]);
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

// ---------------------------------------------------------------- diff and highlights

const URL_RE = /\bhttps?:\/\/[^\s"'`<>)\]]+/gi;
const RISK_PATTERNS: Array<{ kind: RiskHighlight['kind']; re: RegExp }> = [
  { kind: 'script_tag', re: /<script\b/i },
  { kind: 'service_worker_register', re: /serviceWorker\s*\.\s*register\s*\(/ },
  { kind: 'iframe', re: /<iframe\b/i },
  { kind: 'inline_handler', re: /\son[a-z]+\s*=\s*["']/i },
  { kind: 'html_injection_sink', re: /\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/ },
  { kind: 'dynamic_code', re: /\beval\s*\(|\bnew\s+Function\s*\(|\bimport\s*\(\s*["'`]https?:/ },
  // Import attributes (`with { type: "json" }`, legacy `assert { ... }`) load non-JS modules such as JSON or CSS.
  // Highlight only (Rook, W3 review): the reviewer should see them; the path guard decides what can be committed.
  { kind: 'import_attributes', re: /\b(?:with|assert)\s*\{\s*["']?type["']?\s*:/ },
];

function hostsIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(URL_RE)) { try { out.add(new URL(m[0]).hostname.toLowerCase()); } catch { /* not a URL */ } }
  return out;
}

const clip = (s: string) => (s.length > 160 ? `${s.slice(0, 157)}...` : s).trim();

export function renderFileDiff(path: string, oldText: string | null, newText: string): { diff: string; added: number; removed: number; highlights: RiskHighlight[] } {
  const patch = structuredPatch(oldText === null ? '/dev/null' : `a/${path}`, `b/${path}`, oldText ?? '', newText, '', '', { context: 3 });
  const oldHosts = hostsIn(oldText ?? '');
  const highlights: RiskHighlight[] = [];
  let added = 0, removed = 0;
  for (const h of patch.hunks) {
    let newLine = h.newStart;
    for (const line of h.lines) {
      if (line.startsWith('-')) { removed++; continue; }
      if (line.startsWith('\\')) continue;
      if (line.startsWith('+')) {
        added++;
        const text = line.slice(1);
        for (const m of text.matchAll(URL_RE)) {
          let host = '';
          try { host = new URL(m[0]).hostname.toLowerCase(); } catch { continue; }
          highlights.push({ path, line: newLine, kind: oldHosts.has(host) ? 'external_url' : 'new_external_host', excerpt: clip(text) });
        }
        if (/\bfetch\s*\(/.test(text)) highlights.push({ path, line: newLine, kind: 'fetch_call', excerpt: clip(text) });
        for (const r of RISK_PATTERNS) if (r.re.test(text)) highlights.push({ path, line: newLine, kind: r.kind, excerpt: clip(text) });
      }
      newLine++;
    }
  }
  if (path.toLowerCase().startsWith('.claude/agents/') || path.toLowerCase().startsWith('.claude/skills/')) {
    highlights.unshift({ path, line: null, kind: 'agent_instructions', excerpt: 'Changes the instructions a build agent follows.' });
  }
  const diff = formatPatch(patch);
  return { diff, added, removed, highlights };
}

// ---------------------------------------------------------------- create (called from chat)

export type CreateResult =
  | { ok: true; record: ProposalRecord }
  | { ok: false; problems: Problem[]; message: string };

export interface ProposalDeps { kv: KV; github: GitHubConfig; now?: () => Date }

/**
 * Validates a `propose_change` tool input against current `main` and stores a pending proposal.
 * Never touches the branch. Returns problems (for the agent and the owner) when refused.
 */
export async function createProposal(deps: ProposalDeps, args: { agentName: string; createdBy: string; input: unknown }): Promise<CreateResult> {
  const parsed = toolInputSchema.safeParse(args.input);
  if (!parsed.success) return { ok: false, problems: [{ reason: 'not_text' }], message: 'The proposal did not match the propose_change schema.' };
  const { summary } = parsed.data;
  const pre = validateProposalFiles(parsed.data.files, new Map(parsed.data.files.map((f) => [f.path, null] as const)));
  // Stateless checks first (no GitHub call for a path that can never be committed).
  if (!pre.ok && pre.problems.some((p) => p.reason !== 'body_only_tree_no_new_files')) {
    const problems = pre.problems.filter((p) => p.reason !== 'body_only_tree_no_new_files');
    return { ok: false, problems, message: problems.map(describeProblem).join('; ') };
  }
  const head = await getHead(deps.github);
  const paths = parsed.data.files.map((f) => f.path.normalize('NFC'));
  const current = await readFilesAt(deps.github, paths, head.commitSha);
  const v = validateProposalFiles(parsed.data.files, current);
  if (!v.ok) return { ok: false, problems: v.problems, message: v.problems.map(describeProblem).join('; ') };

  const files: ProposalFile[] = [];
  const highlights: RiskHighlight[] = [];
  for (const f of v.files) {
    const cur = current.get(f.path) ?? null;
    const d = renderFileDiff(f.path, cur?.text ?? null, f.newContent);
    highlights.push(...d.highlights);
    files.push({ path: f.path, action: cur ? 'update' : 'create', newContent: f.newContent, baseBlobSha: cur?.sha ?? null, diff: d.diff, added: d.added, removed: d.removed });
  }
  const nowMs = (deps.now?.() ?? new Date()).getTime();
  const base = { agentName: args.agentName, summary, baseCommitSha: head.commitSha, files };
  const record: ProposalRecord = {
    schemaVersion: 1, id: randomUUID(), agentName: args.agentName, summary, createdBy: args.createdBy,
    createdAt: nowMs, updatedAt: nowMs, status: 'pending', baseCommitSha: head.commitSha, files, highlights,
    deploys: changeDeploys(files.map((f) => f.path)), contentHash: proposalHash(base),
  };
  const w = await deps.kv.set(`proposals/${record.id}`, record, { onlyIfNew: true });
  if (!w.modified) throw new Error('proposal id collision');
  return { ok: true, record };
}

// ---------------------------------------------------------------- read

export function publicView(r: ProposalRecord, opts: { withContent?: boolean } = {}) {
  return {
    id: r.id, agentName: r.agentName, summary: r.summary, status: r.status, createdAt: r.createdAt,
    updatedAt: r.updatedAt, baseCommitSha: r.baseCommitSha, contentHash: r.contentHash, deploys: r.deploys,
    deployNote: deployNote(r.deploys),
    highlights: r.highlights,
    files: r.files.map((f) => ({
      path: f.path, action: f.action, added: f.added, removed: f.removed, diff: f.diff,
      ...(opts.withContent ? { newContent: f.newContent } : {}),
    })),
    ...(r.commitSha ? { commitSha: r.commitSha, commitUrl: r.commitUrl } : {}),
    ...(r.error ? { error: r.error } : {}),
    ...(r.problems ? { problems: r.problems.map(describeProblem) } : {}),
  };
}

export function deployNote(deploys: boolean): string {
  return deploys
    ? 'Approving commits to main and starts a Netlify production deploy (about 15 build credits).'
    // D-17: docs/, knowledge/, .claude/ and crew/ commits don't deploy. Owner-facing text: plain words, no decision IDs.
    : 'Only documentation, agent or crew files changed, so no deploy runs. The change is saved now and goes live with the next deploy, or when you start one in Netlify.';
}

export async function getProposal(kv: KV, id: string, now: Date): Promise<ProposalRecord | null> {
  if (!ID_RE.test(id)) return null;
  const e = await kv.get<ProposalRecord>(`proposals/${id}`);
  if (!e) return null;
  const r = e.value;
  if (r.status === 'pending' && now.getTime() - r.createdAt > PROPOSAL_TTL_MS) return { ...r, status: 'expired' };
  return r;
}

export async function listProposals(kv: KV, now: Date, limit = 50): Promise<ProposalRecord[]> {
  const keys = await kv.list('proposals/');
  const recs: ProposalRecord[] = [];
  for (const k of keys) {
    const r = await getProposal(kv, k.slice('proposals/'.length), now);
    if (r) recs.push(r);
  }
  return recs.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
}

// ---------------------------------------------------------------- approve / reject

export class ProposalError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
}

export const approveBodySchema = z.object({
  proposalId: z.string().regex(ID_RE),
  contentHash: z.string().regex(HASH_RE),
}).strict();

export interface ApproveArgs { proposalId: string; contentHash: string; approverId: string; sessionTag: string }

function commitMessage(r: ProposalRecord, a: ApproveArgs, at: Date): string {
  const first = r.summary.split('\n')[0]!.replace(/\s+/g, ' ').trim().slice(0, 60) || 'agent change';
  return [
    `console: ${first} (proposal ${r.id.slice(0, 8)})`,
    '',
    r.summary.slice(0, 2000),
    '',
    `Proposed-by-agent: ${r.agentName}`,
    `Approved-at: ${at.toISOString()}`,
    `Approved-session: ${a.sessionTag}`,
    `Console-Proposal: ${r.id}`,
    `Content-Hash: sha256:${r.contentHash}`,
  ].join('\n');
}

async function setStatus(kv: KV, id: string, from: ProposalStatus, patch: Partial<ProposalRecord>): Promise<ProposalRecord | null> {
  const r = await casUpdate<ProposalRecord>(kv, `proposals/${id}`, (cur) => (cur && cur.status === from ? { ...cur, ...patch } : undefined));
  return r.ok ? r.value : null;
}

/**
 * Approve: the caller has already checked super_admin + sign-in <= 15 min (D-40), Origin and JSON.
 * Returns the committed record, or throws ProposalError with a status and code.
 */
export async function approveProposal(deps: ProposalDeps, a: ApproveArgs): Promise<ProposalRecord> {
  const now = deps.now?.() ?? new Date();
  const key = `proposals/${a.proposalId}`;
  const entry = await deps.kv.get<ProposalRecord>(key);
  if (!entry) throw new ProposalError(404, 'not_found', 'No such proposal.');
  const r = entry.value;
  if (r.status !== 'pending') throw new ProposalError(409, 'not_pending', `This proposal is ${r.status}.`, { status: r.status });
  if (now.getTime() - r.createdAt > PROPOSAL_TTL_MS) {
    await setStatus(deps.kv, r.id, 'pending', { status: 'expired', updatedAt: now.getTime() });
    throw new ProposalError(409, 'expired', 'This proposal is older than 24 hours. Ask the agent to propose it again.');
  }
  if (a.contentHash !== r.contentHash) throw new ProposalError(409, 'hash_mismatch', 'The change you reviewed is not the stored change. Reload it and review again.');
  // Integrity of the stored record itself.
  if (proposalHash(r) !== r.contentHash) throw new ProposalError(409, 'hash_mismatch', 'The stored proposal does not match its hash.');

  // pending -> committing, exactly once.
  const claimed = await deps.kv.set(key, { ...r, status: 'committing', updatedAt: now.getTime(), decidedBy: a.approverId, decidedAt: now.getTime() }, { onlyIfMatch: entry.etag });
  if (!claimed.modified) throw new ProposalError(409, 'not_pending', 'This proposal is already being handled.');

  const fail = async (status: ProposalStatus, patch: Partial<ProposalRecord>) =>
    setStatus(deps.kv, r.id, 'committing', { status, updatedAt: Date.now(), ...patch });

  try {
    const head = await getHead(deps.github);
    const paths = r.files.map((f) => f.path);
    const current = await readFilesAt(deps.github, paths, head.commitSha);
    // Freshness: every touched file must still be exactly what the owner reviewed.
    for (const f of r.files) {
      const cur = current.get(f.path) ?? null;
      if ((cur?.sha ?? null) !== f.baseBlobSha) throw new StaleError(`${f.path} changed on ${deps.github.branch} since the proposal was made`);
    }
    // Same validator as at proposal time, against main as it is now.
    const v = validateProposalFiles(r.files.map((f) => ({ path: f.path, newContent: f.newContent })), current as Map<string, CurrentFile | null>);
    if (!v.ok) {
      await fail('failed', { error: 'policy', problems: v.problems });
      throw new ProposalError(422, 'policy_rejected', v.problems.map(describeProblem).join('; '), { problems: v.problems.map(describeProblem) });
    }
    const sha = await writeCommit(deps.github, { head, files: v.files as NormalizedFile[], message: commitMessage(r, a, now) });
    const done = await setStatus(deps.kv, r.id, 'committing', { status: 'committed', commitSha: sha, commitUrl: commitUrl(deps.github, sha), updatedAt: Date.now() });
    return done ?? { ...r, status: 'committed', commitSha: sha, commitUrl: commitUrl(deps.github, sha) };
  } catch (e) {
    if (e instanceof ProposalError) throw e;
    if (e instanceof StaleError) {
      await fail('stale', { error: 'stale' });
      throw new ProposalError(409, 'stale', 'main changed since this proposal was made. Ask the agent to propose it again.');
    }
    // Transient (GitHub 403/429/5xx, network): back to pending so the owner can retry later. Never loop.
    await setStatus(deps.kv, r.id, 'committing', { status: 'pending', updatedAt: Date.now() });
    const status = e instanceof GitHubError ? e.status : 0;
    throw new ProposalError(502, 'github_unavailable', 'GitHub did not accept the commit. Nothing changed on main; try again in a minute.', { upstreamStatus: status });
  }
}

export const rejectBodySchema = z.object({ proposalId: z.string().regex(ID_RE) }).strict();

export async function rejectProposal(kv: KV, id: string, by: string, now: Date): Promise<ProposalRecord> {
  const r = await casUpdate<ProposalRecord>(kv, `proposals/${id}`, (cur) =>
    cur && cur.status === 'pending' ? { ...cur, status: 'rejected', decidedBy: by, decidedAt: now.getTime(), updatedAt: now.getTime() } : undefined);
  if (r.ok) return r.value;
  if (!r.current) throw new ProposalError(404, 'not_found', 'No such proposal.');
  throw new ProposalError(409, 'not_pending', `This proposal is ${r.current.status}.`, { status: r.current.status });
}
