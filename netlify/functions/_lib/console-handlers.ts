// Request handlers for /api/console/* with injectable dependencies (tests, local dev).
// The .mts files in netlify/functions/ only build production deps and call these.
import { requireRecentSignIn } from './auth.ts';
import {
  HttpError, audit, checkOriginAndJson, errorResponse, guarded, json, readJsonBody, requireConsoleAdmin,
  type ConsoleContext,
} from './console-common.ts';
import { CHAT_LIMITS, parseChatBody, startChat, type ChatDeps } from './console-chat.ts';
import { readConsoleSpend, consoleCaps } from './console-spend.ts';
import {
  ProposalError, approveBodySchema, approveProposal, deployNote, getProposal, listProposals, publicView,
  rejectBodySchema, rejectProposal,
} from './proposals.ts';
import type { GitHubConfig } from './github.ts';
import type { KV } from './console-store.ts';

export interface ConsoleDeps extends ConsoleContext {
  spendKv: KV;
  publicManifest: unknown;
  chat?: Omit<ChatDeps, 'kv' | 'spendKv' | 'now' | 'env'>;      // lazily built in production
  github?: () => GitHubConfig;                                     // throws if not configured
}

const methodNotAllowed = (allow: string) => errorResponse(405, 'method_not_allowed', `Use ${allow}.`);
const now = (d: ConsoleDeps) => d.now?.() ?? new Date();

function proposalErrorResponse(e: unknown): Response | null {
  return e instanceof ProposalError ? errorResponse(e.status, e.code, e.message, e.extra) : null;
}

/** GET /api/console/agents: public manifest (no instructions) + today's console spend. */
export function handleAgents(req: Request, d: ConsoleDeps): Promise<Response> {
  return guarded(req, d, async () => {
    if (req.method !== 'GET') return methodNotAllowed('GET');
    await requireConsoleAdmin(req, d);
    const spend = await readConsoleSpend(d.spendKv, now(d));
    const caps = consoleCaps(d.env ?? process.env);
    return json(200, {
      manifest: d.publicManifest,
      spend: { estimate: true, todayUsd: spend.dayUsd, monthUsd: spend.monthUsd, dayCapUsd: caps.dayUsd, monthCapUsd: caps.monthUsd },
      limits: CHAT_LIMITS,
    });
  });
}

/** POST /api/console/chat: SSE stream of the agent's reply. */
export function handleChat(req: Request, d: ConsoleDeps): Promise<Response> {
  const startedAt = (d.chat?.clock ?? Date.now)(); // the 27 s budget (D-49) counts the sign-in and spend checks too
  return guarded(req, d, async () => {
    if (req.method !== 'POST') return methodNotAllowed('POST');
    checkOriginAndJson(req, d.env ?? process.env);
    const caller = await requireConsoleAdmin(req, d);
    const body = parseChatBody(await readJsonBody(req, CHAT_LIMITS.maxBodyBytes));
    if (!d.chat) throw new HttpError(503, 'misconfigured', 'The console is not configured correctly.');
    return startChat(body, { userId: caller.admin.userId }, {
      ...d.chat, kv: d.kv, spendKv: d.spendKv, startedAt,
      ...(d.now ? { now: d.now } : {}), ...(d.env ? { env: d.env } : {}),
    });
  });
}

/** GET /api/console/proposals (list) or ?id=<uuid> (one, with diffs). */
export function handleProposals(req: Request, d: ConsoleDeps): Promise<Response> {
  return guarded(req, d, async () => {
    if (req.method !== 'GET') return methodNotAllowed('GET');
    await requireConsoleAdmin(req, d);
    const id = new URL(req.url).searchParams.get('id');
    if (id) {
      const r = await getProposal(d.kv, id, now(d));
      if (!r) return errorResponse(404, 'not_found', 'No such proposal.');
      return json(200, { proposal: publicView(r) });
    }
    const list = await listProposals(d.kv, now(d));
    return json(200, {
      proposals: list.map((r) => ({
        id: r.id, agentName: r.agentName, summary: r.summary.split('\n')[0]!.slice(0, 200), status: r.status,
        createdAt: r.createdAt, files: r.files.map((f) => ({ path: f.path, action: f.action, added: f.added, removed: f.removed })),
        highlightCount: r.highlights.length, deploys: r.deploys, ...(r.commitSha ? { commitSha: r.commitSha, commitUrl: r.commitUrl } : {}),
      })),
    });
  });
}

/** POST /api/console/approve { proposalId, contentHash }: sign-in <= 15 min, then one atomic commit. */
export function handleApprove(req: Request, d: ConsoleDeps): Promise<Response> {
  return guarded(req, d, async () => {
    if (req.method !== 'POST') return methodNotAllowed('POST');
    checkOriginAndJson(req, d.env ?? process.env);
    const caller = await requireConsoleAdmin(req, d);
    requireRecentSignIn(caller.admin.claims, { nowS: Math.floor(now(d).getTime() / 1000) }); // D-40: 401 reauth_required
    const parsed = approveBodySchema.safeParse(await readJsonBody(req, 4096));
    if (!parsed.success) return errorResponse(400, 'bad_request', 'Send { proposalId, contentHash }.');
    let github: GitHubConfig;
    try { github = d.github!(); } catch { return errorResponse(503, 'misconfigured', 'Commits are not configured.'); }
    const base = { userId: caller.admin.userId, session: caller.sessionTag, proposalId: parsed.data.proposalId };
    await audit(d.kv, now(d), 'approve_started', base);
    try {
      const r = await approveProposal({ kv: d.kv, github, ...(d.now ? { now: d.now } : {}) }, {
        proposalId: parsed.data.proposalId, contentHash: parsed.data.contentHash,
        approverId: caller.admin.userId, sessionTag: caller.sessionTag,
      });
      await audit(d.kv, now(d), 'committed', { ...base, commitSha: r.commitSha, paths: r.files.map((f) => f.path), deploys: r.deploys });
      return json(200, {
        status: 'committed', proposalId: r.id, commitSha: r.commitSha, commitUrl: r.commitUrl,
        deploy: { expected: r.deploys, note: deployNote(r.deploys), liveNow: false },
      });
    } catch (e) {
      if (e instanceof ProposalError) await audit(d.kv, now(d), e.code === 'stale' ? 'stale' : 'approve_failed', { ...base, code: e.code });
      const res = proposalErrorResponse(e);
      if (res) return res;
      throw e;
    }
  });
}

/** POST /api/console/reject { proposalId }. */
export function handleReject(req: Request, d: ConsoleDeps): Promise<Response> {
  return guarded(req, d, async () => {
    if (req.method !== 'POST') return methodNotAllowed('POST');
    checkOriginAndJson(req, d.env ?? process.env);
    const caller = await requireConsoleAdmin(req, d);
    const parsed = rejectBodySchema.safeParse(await readJsonBody(req, 4096));
    if (!parsed.success) return errorResponse(400, 'bad_request', 'Send { proposalId }.');
    try {
      const r = await rejectProposal(d.kv, parsed.data.proposalId, caller.admin.userId, now(d));
      await audit(d.kv, now(d), 'proposal_rejected', { userId: caller.admin.userId, proposalId: r.id });
      return json(200, { status: 'rejected', proposalId: r.id });
    } catch (e) {
      const res = proposalErrorResponse(e);
      if (res) return res;
      throw e;
    }
  });
}
