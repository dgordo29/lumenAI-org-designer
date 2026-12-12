// Browser-side storage: recent runs (localStorage, ids and labels only, never the description) and the form draft
// (sessionStorage, so Google's redirect and the email flow don't lose what was typed: WCAG 3.3.7).
const RUNS_KEY = 'lumen.runs.v1';
const DRAFT_KEY = 'lumen.draft.v1';

export type RunStatusLocal = 'running' | 'done' | 'failed';
export interface RecentRun { id: string; label: string; at: string; status: RunStatusLocal }
export interface Draft { industry: string; headcount: string; metroAreaCode: string; description: string }

function readJson<T>(store: Storage, key: string): T | null {
  try { const v = store.getItem(key); return v ? (JSON.parse(v) as T) : null; } catch { return null; }
}
function writeJson(store: Storage, key: string, value: unknown): void {
  try { store.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked: the app still works */ }
}

export function recentRuns(): RecentRun[] {
  const v = readJson<RecentRun[]>(localStorage, RUNS_KEY);
  return Array.isArray(v) ? v.filter((r) => r && typeof r.id === 'string') : [];
}
export function rememberRun(run: RecentRun): void {
  const rest = recentRuns().filter((r) => r.id !== run.id);
  writeJson(localStorage, RUNS_KEY, [run, ...rest].slice(0, 10));
}
export function updateRun(id: string, status: RunStatusLocal): void {
  const runs = recentRuns();
  const r = runs.find((x) => x.id === id);
  if (r) { r.status = status; writeJson(localStorage, RUNS_KEY, runs); }
}
export function runLabel(id: string): string | null {
  return recentRuns().find((r) => r.id === id)?.label ?? null;
}

export const loadDraft = (): Draft | null => readJson<Draft>(sessionStorage, DRAFT_KEY);
export const saveDraft = (d: Partial<Draft>): void => writeJson(sessionStorage, DRAFT_KEY, { industry: '', headcount: '', metroAreaCode: '', description: '', ...d });
export function clearDraft(): void { try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ } }
