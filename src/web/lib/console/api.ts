// Calls to /api/console/*. Every request goes through authFetch (Bearer token from supabase-js; no cookies,
// no tokens in URLs). Errors become ApiError with the server's code; the page maps codes to copy.json strings
// and never shows raw codes or upstream text.
import { authFetch } from '../../auth';

export interface PublicAgent {
  name: string;
  displayName: string;
  title: string;
  description: string;
  modelAlias: string;
  model: string | null;
  personality: string;
  knowledge: { folder: string; files: { path: string; kind: string; included: boolean }[] };
}
export interface Limits { maxMessageChars: number; maxUserTurns: number; maxTotalChars: number }
export interface AgentsResponse { manifest: { agents: PublicAgent[] }; limits?: Partial<Limits> }

export interface Highlight { path: string; line: number | null; kind: string; excerpt: string }
export interface ProposalFileView { path: string; action: 'create' | 'update'; added: number; removed: number; diff: string }
export interface ProposalView {
  id: string; agentName: string; summary: string; status: string; createdAt: number; contentHash: string;
  deploys: boolean; deployNote: string; highlights: Highlight[]; files: ProposalFileView[];
  commitSha?: string; commitUrl?: string; problems?: string[];
}
export interface ApproveResponse { status: 'committed'; proposalId: string; commitSha: string; commitUrl: string; deploy: { expected: boolean; note: string; liveNow: boolean } }

export type ChatEvent =
  | { type: 'start'; agent: string; model: string }
  | { type: 'text'; text: string }
  | { type: 'proposal'; proposal: ProposalView }
  | { type: 'proposal_rejected'; problems: string[] }
  | { type: 'notice'; code: string; message: string }
  | { type: 'error'; code: string; message: string }
  | { type: 'done'; stopReason: string | null; estimatedCostUsd: number };

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
}

async function toError(res: Response): Promise<ApiError> {
  let code = 'server';
  let message = '';
  let extra: Record<string, unknown> = {};
  try {
    const body = (await res.json()) as { error?: { code?: unknown; message?: unknown } & Record<string, unknown> };
    if (body.error && typeof body.error.code === 'string') code = body.error.code;
    if (body.error && typeof body.error.message === 'string') message = body.error.message;
    if (body.error) extra = body.error;
  } catch { /* not JSON */ }
  if (res.status === 404 && code === 'server') code = 'not_found';
  return new ApiError(res.status, code, message, extra);
}

async function call(path: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try { res = await authFetch(path, init); } catch (e) {
    if ((e as Error)?.name === 'AbortError' || (e as Error)?.name === 'TimeoutError') throw e;
    throw new ApiError(0, 'network', 'network');
  }
  if (res.status === 503 && res.headers.get('content-type')?.includes('json')) {
    const err = await toError(res.clone());
    if (err.code === 'offline') throw err;
  }
  return res;
}

const jsonInit = (method: string, body: unknown, signal?: AbortSignal): RequestInit =>
  ({ method, headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body), ...(signal ? { signal } : {}) });

export async function getAgents(): Promise<AgentsResponse> {
  const res = await call('/api/console/agents', { headers: { accept: 'application/json' } });
  if (!res.ok) throw await toError(res);
  return (await res.json()) as AgentsResponse;
}

export async function getProposal(id: string): Promise<ProposalView> {
  const res = await call(`/api/console/proposals?id=${encodeURIComponent(id)}`, { headers: { accept: 'application/json' } });
  if (!res.ok) throw await toError(res);
  return ((await res.json()) as { proposal: ProposalView }).proposal;
}

export async function approve(proposalId: string, contentHash: string): Promise<ApproveResponse> {
  const res = await call('/api/console/approve', jsonInit('POST', { proposalId, contentHash }));
  if (!res.ok) throw await toError(res);
  return (await res.json()) as ApproveResponse;
}

export async function reject(proposalId: string): Promise<void> {
  const res = await call('/api/console/reject', jsonInit('POST', { proposalId }));
  if (!res.ok) throw await toError(res);
}

/** Starts the chat stream. Resolves with the streaming Response, or throws ApiError for a plain JSON error. */
export async function startChat(agent: string, messages: { role: 'user' | 'assistant'; content: string }[], signal: AbortSignal): Promise<Response> {
  const res = await call('/api/console/chat', { ...jsonInit('POST', { agent, messages }, signal), headers: { 'content-type': 'application/json', accept: 'text/event-stream' } });
  if (!res.ok || !res.body) throw await toError(res);
  return res;
}
