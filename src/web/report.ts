// Live report (/report/?id=): loads GET /api/diagnostic/report and renders it with the shared renderer.
import { clear, focusEl, h } from './lib/dom';
import { failureMessage, getRunReport, RUN_ID_RE } from './lib/api';
import { renderReport } from './lib/report-render';
import { copy, mountShell, signInHref } from './lib/shell';
import { saveDraft } from './lib/store';

const root = (): HTMLElement => document.getElementById('report-root') as HTMLElement;

function screen(title: string, body: string, buttons: HTMLElement[], error = false): void {
  clear(root());
  root().append(h('div', { class: `state${error ? ' state--error' : ''}` },
    h('span', { class: 'state__icon' }, h('span', { class: `icon icon--${error ? 'alert' : 'info'} icon--lg`, 'aria-hidden': 'true' })),
    h('h1', { class: 'state__title', id: 'report-title', tabindex: '-1' }, title),
    h('p', { class: 'state__text' }, body),
    h('div', { class: 'cta-row' }, ...buttons)));
  focusEl(document.getElementById('report-title'));
}

async function main(): Promise<void> {
  const me = await mountShell({ page: 'report' });
  const id = new URLSearchParams(location.search).get('id') ?? '';
  const back = h('a', { class: 'btn btn--primary', href: '/diagnose/' }, copy('run.btn.backToDiagnose'));
  if (!RUN_ID_RE.test(id)) return screen(copy('report.notFound.title'), copy('report.notFound.body'), [back], true);
  if (!me) return screen(copy('report.signedOut.title'), copy('report.signedOut.body'), [h('a', { class: 'btn btn--primary', href: signInHref() }, copy('run.btn.signIn')), h('a', { class: 'btn', href: '/sample/' }, copy('global.btn.seeSample'))]);

  clear(root());
  root().append(h('div', { class: 'stack', 'aria-busy': 'true' }, h('h1', { id: 'report-title', tabindex: '-1' }, copy('report.pageTitle')), h('p', { class: 'muted', role: 'status' }, copy('report.loading')),
    h('div', { class: 'card' }, h('span', { class: 'skeleton skeleton--title' }), h('span', { class: 'skeleton skeleton--block' }))));

  const res = await getRunReport(id);
  if (!res.ok) {
    if (res.status === 401) return screen(copy('report.signedOut.title'), copy('report.signedOut.body'), [h('a', { class: 'btn btn--primary', href: signInHref() }, copy('run.btn.signIn'))]);
    if (res.status === 404) return screen(copy('report.notFound.title'), copy('report.notFound.body'), [back], true);
    const retry = h('button', { class: 'btn btn--primary', type: 'button' }, copy('global.btn.tryAgain'));
    retry.addEventListener('click', () => location.reload());
    return screen(copy('report.loadFailed'), failureMessage(res), [retry], true);
  }
  const { report } = res.data;
  if (!report) {
    screen(copy('report.stillRunning'), '', [h('a', { class: 'btn btn--primary', href: `/run/?id=${encodeURIComponent(id)}` }, copy('run.btn.resume'))]);
    window.location.replace(`/run/?id=${encodeURIComponent(id)}`);
    return;
  }
  const again = h('a', { class: 'btn', href: '/diagnose/' }, copy('report.btn.runAgain'));
  again.addEventListener('click', () => saveDraft({ industry: report.business.industry, headcount: String(report.business.headcount ?? ''), metroAreaCode: report.business.metroAreaCode, description: '' }));
  const scope = h('a', { class: 'btn', href: '#scope' }, copy('report.btn.viewScope'));
  renderReport(report, root(), { mode: 'live', bottom: [h('div', { class: 'cta-row' }, scope, again)] });
  document.title = copy('global.titleFormat', { title: copy('report.pageTitle') });
  focusEl(document.getElementById('report-title'));
}
void main();
