// Maps console API errors to copy.json strings (Wren's table in flows-and-copy.md 8.5 and 16).
import { t } from './text';
import { ApiError } from './api';

export type ErrorKind =
  | 'signed-out' | 'forbidden' | 'disabled' | 'reauth' | 'session-timeout' | 'message' ;
export interface Mapped { kind: ErrorKind; message: string }

function monthResetDate(now = new Date()): string {
  // First day of next month in America/New_York (the monthly cap resets then).
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric' }).formatToParts(now);
  const y = Number(parts.find((p) => p.type === 'year')?.value);
  const m = Number(parts.find((p) => p.type === 'month')?.value);
  const next = new Date(Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1, 12));
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' }).format(next);
}

/** `where` says which call failed, because the same code can mean different things on chat and approve. */
export function mapError(e: unknown, where: 'load' | 'chat' | 'approve' | 'reject' | 'proposal'): Mapped {
  if (!(e instanceof ApiError)) return { kind: 'message', message: t('apiErrors.network') };
  const { status, code } = e;
  if (status === 0 || code === 'network') return { kind: 'message', message: t('apiErrors.network') };
  // Netlify ended the function at its time limit: a 502/504 with no JSON error body (D-49).
  if (where === 'chat' && (status === 502 || status === 504) && code === 'server') return { kind: 'message', message: t('console.chat.tooSlow') };
  if (code === 'offline') return { kind: 'message', message: t('apiErrors.offline') };
  if (code === 'reauth_required') return { kind: 'reauth', message: t('console.review.reauth.title') };
  if (code === 'session_expired') return { kind: 'session-timeout', message: t('console.review.idle.title') };
  if (status === 401) return { kind: 'signed-out', message: t('apiErrors.unauthenticated') };
  if (status === 403 && code === 'forbidden') return { kind: 'forbidden', message: t('console.forbidden.title') };
  if (status === 404 && code === 'not_found' && (where === 'load' || where === 'chat')) return { kind: 'disabled', message: t('console.disabled.title') };

  switch (code) {
    case 'message_too_long': return { kind: 'message', message: t('console.chat.tooLong') };
    case 'too_many_turns': return { kind: 'message', message: t('console.chat.turnLimit') };
    case 'conversation_too_long': return { kind: 'message', message: t('console.chat.sizeLimit') };
    case 'spend_cap_reached':
      return { kind: 'message', message: e.extra.cap === 'month'
        ? `${t('console.chat.capMonthTitle')} ${t('console.chat.capMonthBody', { date: monthResetDate() })}`
        : `${t('console.chat.capDayTitle')} ${t('console.chat.capDayBody')}` };
    case 'rate_limited': return { kind: 'message', message: t('apiErrors.rate_limited') };
    case 'unknown_agent': case 'not_found': return { kind: 'message', message: t('apiErrors.not_found') };
    case 'stale': return { kind: 'message', message: t('console.review.stale') };
    case 'expired': return { kind: 'message', message: t('console.review.expired') };
    case 'not_pending': return { kind: 'message', message: t('console.review.alreadyDone') };
    case 'policy_rejected': {
      const paths = Array.isArray(e.extra.problems) ? (e.extra.problems as unknown[]).map(String).join('; ') : e.message;
      return { kind: 'message', message: t('console.review.refusedPaths', { paths }) };
    }
    case 'hash_mismatch':
      return { kind: 'message', message: t('console.review.hashMismatch') };
    case 'github_unavailable': return { kind: 'message', message: t('console.review.approveFailed') };
    case 'busy': case 'misconfigured': return { kind: 'message', message: t('apiErrors.unavailable') };
    default: return { kind: 'message', message: where === 'approve' ? t('console.review.approveFailed') : t('apiErrors.server') };
  }
}
