// Diagnose (/diagnose/): the intake form, remaining runs, quota / offline / error states, the sign-in gate and recent runs.
// Validation runs on blur and on submit, never per keystroke. Input is kept on every error (WCAG 3.3.7). Text is from copy.json.
import { clear, focusEl, h } from './lib/dom';
import { failureMessage, startRun, type ApiFailure } from './lib/api';
import { shortDate } from './lib/format';
import { announce, copy, copyArray, getMe, hasStoredSession, mountShell, openSheet, type Me } from './lib/shell';
import { loadDraft, recentRuns, rememberRun, saveDraft } from './lib/store';

const MAX = 6000;
const MIN = 80;
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

interface Values { industry: string; headcount: string; metro: string; description: string }
type FieldKey = 'industry' | 'headcount' | 'metro' | 'description';

export function validate(v: Values): Partial<Record<FieldKey, string>> {
  const e: Partial<Record<FieldKey, string>> = {};
  if (!v.industry) e.industry = copy('diagnose.fields.industry.error');
  const hc = v.headcount.trim();
  if (!hc) e.headcount = copy('diagnose.fields.headcount.errorEmpty');
  else if (!/^\d+$/.test(hc)) e.headcount = copy('diagnose.fields.headcount.errorFormat');
  else if (Number(hc) < 5 || Number(hc) > 50) e.headcount = copy('diagnose.fields.headcount.errorRange');
  if (!v.metro) e.metro = copy('diagnose.fields.metro.error');
  const len = v.description.trim().length;
  if (len === 0) e.description = copy('diagnose.fields.description.errorEmpty');
  else if (len < MIN) e.description = copy('diagnose.fields.description.errorShort', { count: len });
  else if (len > MAX) e.description = copy('diagnose.fields.description.errorOver', { over: (len - MAX).toLocaleString('en-US') });
  return e;
}

function values(): Values {
  return { industry: $<HTMLSelectElement>('industry').value, headcount: $<HTMLInputElement>('headcount').value, metro: $<HTMLSelectElement>('metro').value, description: $<HTMLTextAreaElement>('description').value };
}

function setError(key: FieldKey, msg: string | undefined): void {
  const input = $(key === 'metro' ? 'metro' : key);
  const err = $(`${key}-err`);
  const field = $(`f-${key}`);
  if (msg) {
    err.textContent = msg; err.hidden = false;
    input.setAttribute('aria-invalid', 'true'); field.classList.add('field--invalid');
  } else {
    err.textContent = ''; err.hidden = true;
    input.removeAttribute('aria-invalid'); field.classList.remove('field--invalid');
  }
}

function fillOptions(): void {
  const ind = $<HTMLSelectElement>('industry');
  ind.append(h('option', { value: '' }, copy('diagnose.fields.industry.placeholder')));
  for (const o of copyArray<string>('diagnose.fields.industry.options')) ind.append(h('option', { value: o }, o));
  const metro = $<HTMLSelectElement>('metro');
  metro.append(h('option', { value: '' }, copy('diagnose.fields.metro.placeholder')));
  for (const o of copyArray<{ code: string; label: string }>('diagnose.fields.metro.options')) metro.append(h('option', { value: o.code }, o.label));
}

function updateCounter(): void {
  const len = $<HTMLTextAreaElement>('description').value.length;
  $('description-count').textContent = copy('diagnose.fields.description.counter', { count: len.toLocaleString('en-US') });
  const left = MAX - len;
  const live = $('description-live');
  if (left <= 500) {
    const bucket = left <= 0 ? 0 : left <= 50 ? 50 : left <= 100 ? 100 : left <= 250 ? 250 : 500;
    if (live.dataset.bucket !== String(bucket)) {
      live.dataset.bucket = String(bucket);
      live.textContent = left < 0 ? copy('diagnose.fields.description.errorOver', { over: (-left).toLocaleString('en-US') }) : copy('diagnose.fields.description.counterNearLimit', { left: Math.max(left, 0).toLocaleString('en-US') });
    }
  } else { live.textContent = ''; delete live.dataset.bucket; }
}

// ------------------------------------------------------------------------------------------ states (quota, offline, errors)
type StateKind = 'user' | 'global' | 'spendDay' | 'spendMonth' | 'ledgerDown' | 'tooMany' | 'offline' | 'error';
let blocked: StateKind | null = null;

function showState(kind: StateKind | null, message?: string, focus = false, resetsAt?: string): void {
  const host = $('state-host');
  clear(host);
  blocked = kind && kind !== 'error' && kind !== 'ledgerDown' && kind !== 'tooMany' ? kind : null;
  const run = $<HTMLButtonElement>('run-btn');
  const reason = $('run-reason');
  if (!kind) { run.removeAttribute('aria-disabled'); reason.hidden = true; return; }
  let title = ''; let body = '';
  const q = (k: string) => copy(`diagnose.quota.${k}`);
  switch (kind) {
    case 'user': title = q('userTitle'); body = q('userBody'); break;
    case 'global': title = q('globalTitle'); body = q('globalBody'); break;
    case 'spendDay': title = q('spendDayTitle'); body = q('spendDayBody'); break;
    case 'spendMonth': title = q('spendMonthTitle'); body = copy('diagnose.quota.spendMonthBody', { date: resetDate(resetsAt) }); break;
    case 'ledgerDown': title = q('ledgerDownTitle'); body = q('ledgerDownBody'); break;
    case 'tooMany': title = q('tooManyTitle'); body = q('tooManyBody'); break;
    case 'offline': title = copy('diagnose.offline.title'); body = copy('diagnose.offline.body'); break;
    case 'error': title = message ?? ''; break;
  }
  const box = h('div', { class: `banner ${kind === 'error' ? 'banner--error' : 'banner--warn'}`, role: kind === 'error' ? 'alert' : 'status', tabindex: '-1', id: 'state-box' },
    h('div', { class: 'banner__body stack stack--sm' }, h('p', {}, h('strong', {}, title)), body ? h('p', {}, body) : null,
      h('a', { href: '/sample/' }, copy('diagnose.btn.seeSample'))));
  host.append(box);
  if (kind === 'offline') { reason.textContent = copy('diagnose.offline.runDisabledReason'); reason.hidden = false; } else reason.hidden = true;
  if (blocked) run.setAttribute('aria-disabled', 'true'); else run.removeAttribute('aria-disabled');
  if (focus) focusEl(box);
}

function resetDate(resetsAt?: string): string {
  const d = resetsAt ? new Date(resetsAt) : null;
  if (d && !Number.isNaN(d.getTime())) return new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'America/New_York' }).format(d);
  return firstOfNextMonth();
}

function firstOfNextMonth(): string {
  const d = new Date();
  return new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'America/New_York' }).format(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 12)));
}

function stateForFailure(f: ApiFailure): StateKind {
  switch (f.code) {
    case 'quota_exceeded': return f.reason === 'global_daily' ? 'global' : 'user';
    case 'spend_cap_reached': return f.reason === 'spend_monthly' ? 'spendMonth' : 'spendDay';
    case 'rate_limited': return 'tooMany';
    case 'ledger_unavailable': case 'upstream_unavailable': case 'bad_config': return 'ledgerDown'; // the claim is refunded
    case 'offline': return 'offline';
    default: return 'error';
  }
}

function runsLeftLine(me: Me | null): void {
  const el = $('runs-left');
  if (!me) { el.textContent = copy('diagnose.needsAccount'); return; }
  const { remaining, limit } = me.runs;
  el.textContent = remaining !== null && limit !== null ? copy('diagnose.runsLeft', { left: remaining, limit }) : '';
}

// ------------------------------------------------------------------------------------------ errors summary
function showSummary(errors: Partial<Record<FieldKey, string>>): void {
  const box = $('error-summary');
  clear(box);
  const entries = (Object.entries(errors) as Array<[FieldKey, string]>);
  if (!entries.length) { box.hidden = true; return; }
  box.append(h('div', { class: 'banner__body' },
    h('p', {}, h('strong', {}, entries.length === 1 ? copy('diagnose.errorSummary.one') : copy('diagnose.errorSummary.many', { n: entries.length }))),
    h('ul', {}, ...entries.map(([k, m]) => {
      const a = h('a', { href: `#${k}` }, m);
      a.addEventListener('click', (ev) => { ev.preventDefault(); focusEl($(k)); });
      return h('li', {}, a);
    }))));
  box.hidden = false;
  focusEl(box);
}

// ------------------------------------------------------------------------------------------ sign-in gate
function openGate(opener: HTMLElement): void {
  const google = h('button', { class: 'btn btn--primary btn--block', type: 'button' }, copy('diagnose.gate.btn.google'));
  const email = h('a', { class: 'btn btn--block', href: `/signin/?next=${encodeURIComponent('/diagnose/')}` }, copy('diagnose.gate.btn.email'));
  const status = h('p', { class: 'field__error', role: 'alert', hidden: true });
  const body = h('div', { class: 'stack' }, h('p', {}, copy('diagnose.gate.body')), google, email, status);
  const dlg = openSheet({ title: copy('diagnose.gate.title'), body, closeLabel: copy('global.btn.cancel'), onClose: () => opener.focus() });
  google.addEventListener('click', async () => {
    google.setAttribute('aria-busy', 'true');
    try {
      const { continueWithGoogle } = await import('./auth');
      const r = await continueWithGoogle('/diagnose/');
      if (!r.ok) { status.textContent = copy('signin.google.failed'); status.hidden = false; google.removeAttribute('aria-busy'); }
    } catch { status.textContent = copy('signin.serviceDown'); status.hidden = false; google.removeAttribute('aria-busy'); }
  });
  void dlg;
}

// ------------------------------------------------------------------------------------------ recent runs
function renderRecent(): void {
  const host = $('recent-list');
  clear(host);
  const runs = recentRuns();
  $('recent-empty').hidden = runs.length > 0;
  for (const r of runs) {
    const href = r.status === 'done' ? `/report/?id=${encodeURIComponent(r.id)}` : `/run/?id=${encodeURIComponent(r.id)}`;
    const statusKey = r.status === 'done' ? 'statusDone' : r.status === 'failed' ? 'statusFailed' : 'statusRunning';
    const cls = r.status === 'done' ? 'status--ok' : r.status === 'failed' ? 'status--error' : 'status--busy';
    host.append(h('li', {}, h('div', { class: 'card card--flat cluster cluster--between' },
      h('a', { href }, copy('diagnose.recent.item', { business: r.label, date: shortDate(r.at) })),
      h('span', { class: `status ${cls}` }, copy(`diagnose.recent.${statusKey}`)))));
  }
}

// ------------------------------------------------------------------------------------------ main
async function main(): Promise<void> {
  let me: Me | null = await mountShell({ page: 'diagnose' });
  fillOptions();
  const form = $<HTMLFormElement>('intake');
  const run = $<HTMLButtonElement>('run-btn');

  const draft = loadDraft();
  if (draft) {
    $<HTMLSelectElement>('industry').value = draft.industry;
    $<HTMLInputElement>('headcount').value = draft.headcount;
    $<HTMLSelectElement>('metro').value = draft.metroAreaCode;
    $<HTMLTextAreaElement>('description').value = draft.description;
  }
  updateCounter();
  runsLeftLine(me);
  renderRecent();
  if (me && me.runs.remaining === 0) showState('user');
  if (navigator.onLine === false) showState('offline');

  const keep = () => saveDraft({ industry: values().industry, headcount: values().headcount, metroAreaCode: values().metro, description: values().description });
  form.addEventListener('input', (e) => {
    keep();
    if ((e.target as HTMLElement).id === 'description') updateCounter();
    const k = (e.target as HTMLElement).id as FieldKey;
    if (['industry', 'headcount', 'metro', 'description'].includes(k) && $(`${k}-err`).hidden === false) setError(k, validate(values())[k]);
  });
  form.addEventListener('change', keep);
  $('clear-desc').addEventListener('click', () => {
    const ta = $<HTMLTextAreaElement>('description');
    ta.value = '';
    setError('description', undefined);
    saveDraft({ industry: values().industry, headcount: values().headcount, metroAreaCode: values().metro, description: '' });
    updateCounter();
    focusEl(ta); // no confirmation (Wren 4.7)
  });
  for (const k of ['industry', 'headcount', 'metro', 'description'] as FieldKey[]) {
    $(k).addEventListener('blur', () => setError(k, validate(values())[k]));
  }
  window.addEventListener('offline', () => showState('offline'));
  window.addEventListener('online', () => { if (me && me.runs.remaining === 0) showState('user'); else showState(null); announce(copy('global.banners.backOnline')); });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (run.getAttribute('aria-disabled') === 'true' || run.disabled) return;
    const errors = validate(values());
    (['industry', 'headcount', 'metro', 'description'] as FieldKey[]).forEach((k) => setError(k, errors[k]));
    showSummary(errors);
    if (Object.keys(errors).length) return;
    keep();
    if (!me && !hasStoredSession()) { openGate(run); return; }
    if (!me) me = await getMe(true);
    if (!me) { openGate(run); return; }

    const label = run.textContent ?? '';
    run.setAttribute('aria-busy', 'true'); run.setAttribute('aria-disabled', 'true'); run.textContent = copy('run.statuses.working');
    const v = values();
    const res = await startRun({ industry: v.industry, headcount: Number(v.headcount.trim()), metroAreaCode: v.metro as never, description: v.description.trim(), consent: true });
    run.removeAttribute('aria-busy'); run.textContent = label;
    if (res.ok) {
      rememberRun({ id: res.data.runId, label: v.industry, at: new Date().toISOString(), status: 'running' });
      location.assign(`/run/?id=${encodeURIComponent(res.data.runId)}`);
      return;
    }
    run.removeAttribute('aria-disabled');
    if (res.status === 401 || res.code === 'unauthenticated') { me = null; openGate(run); return; }
    const kind = stateForFailure(res);
    if (kind === 'error') showState('error', failureMessage(res), true);
    else showState(kind, undefined, true, res.resetsAt);
    if (blocked) run.setAttribute('aria-disabled', 'true');
    if (kind === 'user' && me) me = { ...me, runs: { ...me.runs, remaining: 0 } };
    runsLeftLine(me);
  });
}
void main();
