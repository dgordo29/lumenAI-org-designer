// Calls to /api/* with the Bearer token (auth.ts authFetch). Maps every failure to a small typed object so pages
// never show raw codes, status numbers or upstream text (Wren 16). Browser code imports types only from contracts.
import type {
  DiagnosticReportResponse, DiagnosticStartRequest, DiagnosticStartResponse, DiagnosticStepResponse, Report, StepProgress,
} from '../../../netlify/functions/_lib/contracts.ts';
import { copy } from './shell';

export type { Report, StepProgress, DiagnosticReportResponse, DiagnosticStartResponse, DiagnosticStepResponse };

export interface ApiFailure {
  ok: false;
  status: number;            // 0 = no response (network, offline, timeout)
  code: string;              // API error code, or 'network' | 'offline' | 'timeout'
  message: string;           // server message: never matched on and never shown raw (match on code + reason)
  retryable: boolean;
  reason?: 'user_daily' | 'global_daily' | 'spend_daily' | 'spend_monthly';
  retryAfterSeconds?: number;
  resetsAt?: string;
}
export type ApiResult<T> = { ok: true; status: number; data: T } | ApiFailure;

export const RUN_ID_RE = /^\d{4}-\d{2}-\d{2}_[0-9A-HJKMNP-TV-Z]{26}$/;
export const STEP_TIMEOUT_MS = 50_000; // a little over the server's 45 s hard limit (D-09), so the server reports its own timeout

async function request<T>(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<ApiResult<T>> {
  const { timeoutMs = 20_000, ...rest } = init;
  let res: Response;
  try {
    const { authFetch } = await import('../auth');
    res = await authFetch(path, { ...rest, signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json', ...(rest.headers as Record<string, string> | undefined) } });
  } catch (err) {
    const name = (err as { name?: string })?.name;
    if (name === 'TimeoutError' || name === 'AbortError') return { ok: false, status: 0, code: 'timeout', message: '', retryable: true };
    return { ok: false, status: 0, code: navigator.onLine === false ? 'offline' : 'network', message: '', retryable: true };
  }
  let body: unknown = null;
  try { body = await res.json(); } catch { /* empty or non-JSON body */ }
  if (res.ok) return { ok: true, status: res.status, data: body as T };
  const e = (body as { error?: { code?: string; message?: string; retryable?: boolean; retryAfterSeconds?: number; resetsAt?: string; reason?: ApiFailure['reason'] } } | null)?.error ?? {};
  const code = e.code ?? (res.status === 401 ? 'unauthenticated' : res.status === 404 ? 'not_found' : 'internal');
  return {
    ok: false, status: res.status, code, message: e.message ?? '',
    retryable: e.retryable === true, reason: e.reason, retryAfterSeconds: e.retryAfterSeconds, resetsAt: e.resetsAt,
  };
}

export const startRun = (body: DiagnosticStartRequest) =>
  request<DiagnosticStartResponse>('/api/diagnostic/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export const runStep = (runId: string, step: number) =>
  request<DiagnosticStepResponse>('/api/diagnostic/step', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ runId, step }), timeoutMs: STEP_TIMEOUT_MS,
  });

export const getRunReport = (id: string) =>
  request<DiagnosticReportResponse>(`/api/diagnostic/report?id=${encodeURIComponent(id)}`);

/** The public sample report: a static file, no API call and no sign-in (D-15). */
export async function loadSample(): Promise<Report | null> {
  try {
    const res = await fetch('/sample/report.json', { headers: { accept: 'application/json' } });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    return isReport(data) ? data : null;
  } catch { return null; }
}

/** A light structural guard (zod is server-only). Anything missing a list the renderer walks is refused. */
export function isReport(x: unknown): x is Report {
  const r = x as Partial<Report> | null;
  return !!r && r.schemaVersion === 'report/1' && Array.isArray(r.roles) && Array.isArray(r.gates) && Array.isArray(r.connectors)
    && !!r.economics && Array.isArray(r.economics.roles) && Array.isArray(r.ninetyDayPlan) && !!r.business && !!r.scopeSummary;
}

/** User-facing sentence for an API failure (copy.json apiErrors). */
export function failureMessage(f: ApiFailure): string {
  switch (f.code) {
    case 'unauthenticated': return copy('apiErrors.unauthenticated');
    case 'forbidden': return copy('apiErrors.forbidden');
    case 'reauth_required': return copy('apiErrors.reauth_required');
    case 'session_expired': return copy('apiErrors.session_expired');
    case 'offline': return copy('apiErrors.offline');
    case 'rate_limited': return copy('apiErrors.rate_limited');
    case 'payload_too_large': case 'invalid_body': case 'bad_request': return copy('apiErrors.too_long');
    case 'not_found': return copy('apiErrors.not_found');
    case 'ledger_unavailable': case 'upstream_unavailable': case 'bad_config': return copy('apiErrors.unavailable');
    case 'step_failed': case 'run_ended': return copy('apiErrors.server');
    case 'network': case 'timeout': return copy('apiErrors.network');
    case 'quota_exceeded': return f.reason === 'global_daily' ? copy('apiErrors.global_daily_limit') : copy('apiErrors.user_daily_limit');
    case 'spend_cap_reached': return f.reason === 'spend_monthly' ? copy('apiErrors.spend_cap_month') : copy('apiErrors.spend_cap_day');
    default: return f.status >= 500 ? copy('apiErrors.server') : copy('apiErrors.network');
  }
}
