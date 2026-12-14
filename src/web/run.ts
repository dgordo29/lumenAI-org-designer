// Live run (/run/?id=): the browser drives the five crew steps in order (doc 04 §3, client-orchestrated).
// POST /api/diagnostic/step for steps 1..5; a failed step is retried as a NEW call, up to 2 retries (3 tries), which
// is free (D-27). Leaving the page pauses the run: reopening it reads GET /api/diagnostic/report and continues at the
// first unfinished step. Progress text comes from progress[] (public crew names and a short hand-off line, never money).
// Steps 1 and 4 are two short calls each (D-49, D-51): the first answer is status 'continue', and the same step is called once more.
// "You went offline" is shown only when the browser says it is offline; a step that ran out of time on the server
// (our own step_timeout, or Netlify ending the function at 30 s) says "This step took too long" instead.
import { clear, focusEl, h } from './lib/dom';
import { failureMessage, getRunReport, isServerTimeout, RUN_ID_RE, runStep, type ApiFailure, type StepProgress } from './lib/api';
import { announce, announceAlert, copy, copyArray, mountShell, signInHref } from './lib/shell';
import { clearDraft, runLabel, updateRun } from './lib/store';

interface StepDef { n: number; crew: string; job: string; label: string; doing: string; explain: string; handoff: string; handoffPlain: string }
type UiState = 'waiting' | 'working' | 'retrying' | 'done' | 'failed';

const CREW_IDS = ['margo', 'felix', 'bridget', 'grace', 'penny'];
const MAX_TRIES = 3;
const MAX_RATE_WAITS = 6; // 429 waits per step call; Netlify's longest rate-limit window is 180 s
const SLOW_MS = 18_000; // a step call ends on the server by about 27 s (D-49)

let runId = '';
let defs: StepDef[] = [];
const rows: Array<{ li: HTMLElement; status: HTMLElement; note: HTMLElement }> = [];
let bar: HTMLProgressElement;
let resultHost: HTMLElement;
let noticeHost: HTMLElement;
let leaving = false;

const root = (): HTMLElement => document.getElementById('run-root') as HTMLElement;

function setState(step: number, state: UiState, attempt = 1): void {
  const row = rows[step - 1];
  if (!row) return;
  const dataState = state === 'failed' ? 'error' : state === 'retrying' ? 'working' : state;
  row.li.dataset.state = dataState;
  const words: Record<UiState, string> = {
    waiting: copy('run.statuses.waiting'), working: copy('run.statuses.working'),
    retrying: copy('run.statuses.retrying', { attempt }), done: copy('run.statuses.done'), failed: copy('run.statuses.failed'),
  };
  row.status.textContent = words[state];
  if (state === 'working' || state === 'retrying') row.li.setAttribute('aria-current', 'step'); else row.li.removeAttribute('aria-current');
  const d = defs[step - 1];
  if (d && (state === 'working' || state === 'retrying')) row.note.textContent = state === 'retrying' ? copy('run.retryNote') : d.doing;
  if (state === 'waiting') row.note.textContent = '';
}

function markDone(step: number, handoff: string | null): void {
  const d = defs[step - 1];
  setState(step, 'done');
  const line = handoff && handoff.trim() ? handoff : d?.handoffPlain ?? '';
  rows[step - 1]!.note.textContent = line;
  rows[step - 1]!.li.dataset.state = 'handoff';
  window.setTimeout(() => { const li = rows[step - 1]!.li; if (li.dataset.state === 'handoff') li.dataset.state = 'done'; }, 1000);
  setNotice(null);
  const done = rows.filter((r) => r.li.dataset.state === 'done' || r.li.dataset.state === 'handoff').length;
  bar.value = done;
  bar.textContent = `${done} / 5`;
  announce(copy('run.announce.stepDone', { step, label: d?.label ?? '', handoff: line }));
}

function setNotice(text: string | null): void {
  clear(noticeHost);
  if (text) noticeHost.append(h('div', { class: 'banner banner--warn', role: 'status' }, h('div', { class: 'banner__body' }, text)));
}

// ------------------------------------------------------------------------------------------ screens
function screen(title: string, body: string, buttons: HTMLElement[], error = false): void {
  clear(root());
  root().append(h('div', { class: `state${error ? ' state--error' : ''}` },
    h('span', { class: 'state__icon' }, h('span', { class: `icon icon--${error ? 'alert' : 'info'} icon--lg`, 'aria-hidden': 'true' })),
    h('h1', { class: 'state__title', id: 'page-title', tabindex: '-1' }, title),
    h('p', { class: 'state__text' }, body),
    h('div', { class: 'cta-row' }, ...buttons)));
  focusEl(document.getElementById('page-title'));
}

const backToDiagnose = (primary = false) => h('a', { class: `btn${primary ? ' btn--primary' : ''}`, href: '/diagnose/' }, copy('run.btn.backToDiagnose'));
const signInBtn = () => h('a', { class: 'btn btn--primary', href: signInHref() }, copy('run.btn.signIn'));

function buildList(): void {
  clear(root());
  defs = copyArray<StepDef>('run.steps');
  rows.length = 0;
  const label = runLabel(runId);
  bar = h('progress', { class: 'progress', max: '5', value: '0', 'aria-label': copy('run.listLabel') }, '0 / 5');
  noticeHost = h('div', { id: 'run-notice' });
  resultHost = h('div', { id: 'run-result' });
  const list = h('ol', { class: 'crew-steps', 'aria-label': copy('run.listLabel') });
  defs.forEach((d, i) => {
    const status = h('span', { class: 'crew-step__status' });
    const note = h('span', { class: 'crew-step__note' });
    const li = h('li', { class: 'crew-step', 'data-state': 'waiting' },
      h('span', { class: 'crew-step__avatar' }, h('img', { src: `/assets/brand/crew/${CREW_IDS[i]}.svg`, alt: '', width: '56', height: '56' })),
      h('span', { class: 'crew-step__name' }, d.crew),
      h('span', { class: 'crew-step__body' },
        h('span', { class: 'crew-step__role' }, `${copy('run.stepLine', { step: d.n, label: d.label })} · ${d.job}`), status, note));
    rows.push({ li, status, note });
    list.append(li);
    setState(d.n, 'waiting');
  });
  const wait = h('details', { class: 'disclosure' }, h('summary', {}, copy('run.whileYouWait')),
    h('div', { class: 'disclosure__body' }, h('ol', {}, ...defs.map((d) => h('li', {}, h('strong', {}, `${d.crew}: `), d.explain)))));
  root().append(
    h('div', { class: 'hero' }, h('h1', { id: 'page-title', tabindex: '-1' }, copy('run.pageTitle')), h('p', { class: 'lead' }, copy('run.intro')),
      label ? h('p', { class: 'muted' }, copy('run.startedFor', { business: label })) : null),
    h('section', { class: 'crew-run card', 'aria-labelledby': 'crew-progress-h' }, h('h2', { class: 'sr-only', id: 'crew-progress-h' }, copy('run.listLabel')), bar, list),
    noticeHost, resultHost, wait);
  focusEl(document.getElementById('page-title'));
}

function showComplete(): void {
  clearDraft(); // the typed description is kept until the report is ready
  clear(resultHost); setNotice(null);
  bar.value = 5;
  updateRun(runId, 'done');
  const heading = h('h2', { id: 'run-complete', tabindex: '-1' }, copy('run.complete.title'));
  resultHost.append(h('div', { class: 'banner banner--success' }, h('div', { class: 'banner__body stack stack--sm' }, heading, h('p', {}, copy('run.complete.body')),
    h('a', { class: 'btn btn--primary', href: `/report/?id=${encodeURIComponent(runId)}` }, copy('run.btn.viewReport')))));
  announce(copy('run.announce.complete'));
  focusEl(heading);
}

type FailKind = 'failed' | 'exhausted' | 'network' | 'slow' | 'rateLimited' | 'refused' | 'stopped' | 'spendDay' | 'spendMonth' | 'signedout' | 'notfound';

function showFailure(step: number, kind: FailKind, last?: ApiFailure): void {
  clear(resultHost); setNotice(null);
  const d = defs[step - 1];
  if (kind === 'signedout') return screen(copy('run.signedOut.title'), copy('run.signedOut.body'), [signInBtn()]);
  if (kind === 'notfound') return screen(copy('run.notFound.title'), copy('run.notFound.body'), [backToDiagnose(true)], true);
  updateRun(runId, 'failed');
  let title = copy('run.failure.title', { step, label: d?.label ?? '' });
  const lines: string[] = [];
  const buttons: HTMLElement[] = [];
  const startNew = () => h('a', { class: 'btn', href: '/diagnose/' }, copy('run.btn.startNew'));
  const resume = () => {
    const b = h('button', { class: 'btn btn--primary', type: 'button' }, copy('run.btn.resume'));
    b.addEventListener('click', () => location.reload());
    return b;
  };
  if (kind === 'failed' || kind === 'exhausted') {
    // 502 step_failed / 409 attempts_exhausted / run_ended: the server ended the run from our side and refunded it (D-27).
    lines.push(last && isServerTimeout(last) ? copy('run.failure.tooSlowEnded') : copy('run.failure.refunded'));
    buttons.push(startNew());
  } else if (kind === 'rateLimited') {
    // Too many requests from this connection (HTTP 429). Nothing failed on the server; the run is kept.
    lines.push(copy('run.failure.rateLimited'), copy('run.failure.resumeNote'));
    buttons.push(resume(), startNew());
  } else if (kind === 'slow') {
    // The server took too long (our step_timeout, or Netlify's 30 s limit). The browser is online: never say offline here.
    lines.push(copy('run.failure.tooSlow'), copy('run.failure.resumeNote'));
    buttons.push(resume(), startNew());
  } else if (kind === 'network') {
    // Only an offline browser is told it went offline (navigator.onLine); otherwise the server could not be reached.
    if (navigator.onLine === false) lines.push(copy('apiErrors.offline'), copy('run.offlineMidRun'));
    else lines.push(copy('run.failure.notReached'), copy('run.failure.resumeNote'));
    buttons.push(resume(), startNew());
  } else if (kind === 'refused') {
    title = copy('run.failure.refusedTitle'); lines.push(copy('run.failure.refusedBody'), copy('run.failure.startOver')); buttons.push(startNew());
  } else if (kind === 'stopped') {
    title = copy('run.failure.notBusinessTitle'); lines.push(copy('run.failure.notBusinessBody'), copy('run.failure.startOver')); buttons.push(startNew());
  } else {
    const m = kind === 'spendMonth';
    title = copy(m ? 'diagnose.quota.spendMonthTitle' : 'diagnose.quota.spendDayTitle');
    const when = last?.resetsAt ? new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'America/New_York' }).format(new Date(last.resetsAt)) : '';
    lines.push(m ? copy('diagnose.quota.spendMonthBody', { date: when }) : copy('diagnose.quota.spendDayBody'));
    buttons.push(startNew());
  }
  if (rows[step - 1]) { setState(step, 'failed'); rows[step - 1]!.note.textContent = ''; }
  const heading = h('h2', { id: 'run-failure', tabindex: '-1' }, title);
  resultHost.append(h('div', { class: 'banner banner--error', role: 'alert' }, h('div', { class: 'banner__body stack stack--sm' }, heading, ...lines.map((l) => h('p', {}, l)), h('div', { class: 'cta-row' }, ...buttons))));
  announceAlert(copy('run.announce.failed', { step, label: d?.label ?? '' }));
  focusEl(heading);
}

// ------------------------------------------------------------------------------------------ the driver
const waitOnline = (): Promise<void> => new Promise((resolve) => {
  if (navigator.onLine !== false) { resolve(); return; }
  window.addEventListener('online', () => resolve(), { once: true });
});
const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

type StepOutcome = { kind: 'ok'; progress: StepProgress[]; reportReady: boolean } | { kind: FailKind; last?: ApiFailure } | { kind: 'resync' } | { kind: 'ended' } | { kind: 'leaving' };

/**
 * Calls one step until it is done or the server ends it. The server counts attempts (D-35): a 503 upstream_unavailable with
 * retryable:true means "wait retryAfterSeconds, then call the same step again" and does not use up a try of ours. After the
 * server's last try it answers 502 step_failed (the run is refunded) and every later call gets 409 run_ended.
 * Matching is on error.code (and error.reason), never on the message.
 */
async function attemptStep(step: number): Promise<StepOutcome> {
  let last: ApiFailure | undefined;
  let tries = 0;        // calls that reached the server and were told to retry
  let netFails = 0;     // calls that never got an answer (network, timeout)
  let rateWaits = 0;    // 429s: waited out, never counted as a try
  for (let guard = 0; guard < 24; guard += 1) {
    if (leaving) return { kind: 'leaving' };
    if (tries > 0) {
      setState(step, 'retrying', Math.min(tries + 1, MAX_TRIES));
      announce(copy('run.announce.retry', { step, attempt: Math.min(tries + 1, MAX_TRIES) }));
    } else setState(step, 'working');
    const slow = window.setTimeout(() => { rows[step - 1]!.note.textContent = copy('run.slowStep'); }, SLOW_MS);
    const res = await runStep(runId, step);
    window.clearTimeout(slow);
    if (leaving) return { kind: 'leaving' };
    if (res.ok) {
      if (res.data.status === 'stopped') return { kind: 'stopped' };
      // The first half of step 1 or 4 is done (D-49, D-51): call the same step again for the second half. Not a retry.
      if (res.data.status === 'continue') { tries = 0; netFails = 0; continue; }
      return { kind: 'ok', progress: res.data.progress, reportReady: res.data.reportReady };
    }
    last = res;
    // For diagnosing live failures from the browser console: status and code only, never a body or a token.
    console.warn(JSON.stringify({ event: 'diag_step_call_failed', step, status: res.status, code: res.code, reason: res.reason ?? null }));
    if (res.code === 'rate_limited') {
      rateWaits += 1;
      if (rateWaits > MAX_RATE_WAITS) return { kind: 'rateLimited', last };
      const seconds = res.retryAfterSeconds ?? 30;
      setNotice(copy('run.rateLimitedWait', { seconds }));
      announce(copy('run.rateLimitedWait', { seconds }));
      await sleep(seconds * 1000);
      setNotice(null);
      continue; // a rate limit is not a failed attempt
    }
    if (res.code === 'offline' || (res.status === 0 && navigator.onLine === false)) {
      setNotice(copy('run.offlineMidRun'));
      await waitOnline();
      setNotice(null);
      continue; // going offline is not a failed attempt
    }
    switch (res.code) {
      case 'unauthenticated': return { kind: 'signedout' };
      case 'not_found': return { kind: 'notfound' };
      case 'forbidden': return { kind: 'notfound' };
      case 'refused': return { kind: 'refused' };
      case 'input_stopped': return { kind: 'stopped' };
      case 'spend_cap_reached': return { kind: res.reason === 'spend_monthly' ? 'spendMonth' : 'spendDay', last: res };
      case 'prior_step_missing': return { kind: 'resync' };
      case 'attempts_exhausted': case 'step_failed': return { kind: 'exhausted', last };
      case 'run_ended': return { kind: 'ended' };
      // output_truncated (D-51): the answer was cut off at max_tokens; the server counts it as a try and allows a fresh one.
      case 'upstream_unavailable': case 'ledger_unavailable': case 'output_truncated':
        if (res.retryable) { tries += 1; await sleep(Math.min(Math.max(res.retryAfterSeconds ?? 2, 1), 10) * 1000); continue; }
        return { kind: 'exhausted', last };
      default:
        // No answer from the server (network, timeout), Netlify ending the function at its time limit, or an unexpected
        // status: a small number of fresh calls, then stop with the right words (too slow vs. not reached).
        netFails += 1;
        if (netFails >= MAX_TRIES) return { kind: isServerTimeout(res) ? 'slow' : 'network', last };
        await sleep(1000);
    }
  }
  return { kind: 'network', last };
}

async function drive(progress: StepProgress[], resyncs = 0): Promise<void> {
  let from = progress.findIndex((p) => p.status !== 'done') + 1;
  if (from === 0) { showComplete(); return; }
  progress.forEach((p, i) => { if (p.status === 'done') { setState(i + 1, 'done'); rows[i]!.note.textContent = p.handoff ?? defs[i]?.handoffPlain ?? ''; bar.value = i + 1; } });
  if (from === 1) announce(copy('run.announce.start'));
  for (let step = from; step <= 5; step += 1) {
    const outcome = await attemptStep(step);
    if (outcome.kind === 'leaving') return;
    if (outcome.kind === 'resync') {
      const r = await getRunReport(runId);
      if (r.ok && resyncs < 3) return drive(r.data.progress, resyncs + 1);
      return showFailure(step, 'network', r.ok ? undefined : r);
    }
    if (outcome.kind === 'ended') {
      // 409 run_ended: read the run to say what ended it.
      const r = await getRunReport(runId);
      if (r.ok && (r.data.report || r.data.status === 'complete')) return showComplete();
      if (r.ok && r.data.status === 'stopped') return showFailure(step, 'stopped');
      return showFailure(step, 'exhausted');
    }
    if (outcome.kind !== 'ok') return showFailure(step, outcome.kind, 'last' in outcome ? outcome.last : undefined);
    progress = outcome.progress;
    markDone(step, progress[step - 1]?.handoff ?? null);
    from = step + 1;
  }
  showComplete();
}

async function main(): Promise<void> {
  const me = await mountShell({ page: 'run' });
  const id = new URLSearchParams(location.search).get('id') ?? '';
  if (!RUN_ID_RE.test(id)) { screen(copy('run.notFound.title'), copy('run.notFound.body'), [backToDiagnose(true)], true); return; }
  runId = id;
  if (!me) { screen(copy('run.signedOut.title'), copy('run.signedOut.body'), [signInBtn()]); return; }
  buildList();
  window.addEventListener('pagehide', () => { leaving = true; });

  const r = await getRunReport(runId);
  if (!r.ok) {
    if (r.status === 401) return showFailure(1, 'signedout');
    if (r.status === 404 || r.status === 403) return showFailure(1, 'notfound');
    clear(resultHost);
    const retry = h('button', { class: 'btn btn--primary', type: 'button' }, copy('run.btn.resume'));
    retry.addEventListener('click', () => location.reload());
    resultHost.append(h('div', { class: 'banner banner--warn', role: 'status' }, h('div', { class: 'banner__body stack stack--sm' }, h('p', {}, failureMessage(r)), retry)));
    return;
  }
  const { status, progress, report } = r.data;
  if (status === 'failed' && !report) {
    const at = progress.findIndex((p) => p.status !== 'done') + 1;
    return showFailure(at || 1, 'exhausted');
  }
  if (report || status === 'complete') { progress.forEach((p, i) => { setState(i + 1, 'done'); rows[i]!.note.textContent = p.handoff ?? ''; }); showComplete(); return; }
  const refused = progress.findIndex((p) => p.status === 'refused') + 1;
  if (refused) return showFailure(refused, 'refused');
  const stoppedAt = progress.findIndex((p) => p.status === 'stopped') + 1;
  if (stoppedAt || status === 'stopped') return showFailure(stoppedAt || 1, 'stopped');
  const anyStarted = progress.some((p) => p.status === 'done');
  if (anyStarted && progress.every((p) => p.status !== 'running')) setNotice(copy('run.pausedLeft'));
  await drive(progress);
}
void main();
