// Public sample report (/sample/): static /sample/report.json, no sign-in, no API call (D-15).
import { clear, focusEl, h } from './lib/dom';
import { loadSample } from './lib/api';
import { renderReport } from './lib/report-render';
import { copy, mountShell } from './lib/shell';

const root = (): HTMLElement => document.getElementById('report-root') as HTMLElement;
const TIP_KEY = 'lumen.tip.sample';

type Pwa = { onInstallStateChange(fn: (s: string) => void): void; dismissInstall(): void };

function installCard(): HTMLElement {
  const btn = h('button', { class: 'btn btn--primary', type: 'button', 'data-install-button': '' }, copy('install.btn.install'));
  const later = h('button', { class: 'btn btn--quiet', type: 'button' }, copy('install.btn.notNow'));
  const card = h('div', { class: 'card stack stack--sm', hidden: true }, h('h2', { class: 'card__title' }, copy('install.cardTitle')), h('p', { class: 'muted' }, copy('install.cardBody')), h('div', { class: 'cluster' }, btn, later));
  const pwa = (window as unknown as { lumenPwa?: Pwa }).lumenPwa;
  pwa?.onInstallStateChange((s) => {
    card.hidden = s === 'hidden';
    btn.textContent = copy(s === 'ios-instructions' ? 'install.btn.showMe' : 'install.btn.install');
  });
  later.addEventListener('click', () => { pwa?.dismissInstall(); card.hidden = true; });
  return card;
}

async function main(): Promise<void> {
  await mountShell({ page: 'sample' });
  const report = await loadSample();
  if (!report) {
    clear(root());
    const retry = h('button', { class: 'btn btn--primary', type: 'button' }, copy('sample.btn.retry'));
    retry.addEventListener('click', () => location.reload());
    root().append(h('div', { class: 'state state--error', role: 'alert' },
      h('span', { class: 'state__icon' }, h('span', { class: 'icon icon--alert icon--lg', 'aria-hidden': 'true' })),
      h('h1', { class: 'state__title', id: 'report-title', tabindex: '-1' }, copy('sample.pageTitle')),
      h('p', { class: 'state__text' }, copy('sample.loadFailed')), retry));
    return;
  }
  const banner = h('div', { class: 'banner banner--sample', role: 'note' },
    h('div', { class: 'banner__body stack stack--sm' }, h('p', {}, h('strong', {}, copy('sample.bannerTitle'))), h('p', {}, copy('sample.bannerBody'))));
  const top: Node[] = [banner];
  let tipDismissed = false;
  try { tipDismissed = localStorage.getItem(TIP_KEY) === '1'; } catch { /* ignore */ }
  if (!tipDismissed) {
    const dismiss = h('button', { class: 'btn btn--quiet btn--sm', type: 'button' }, copy('sample.tipDismiss'));
    const tip = h('div', { class: 'banner' }, h('div', { class: 'banner__body' }, copy('sample.tip')), dismiss);
    dismiss.addEventListener('click', () => { tip.remove(); try { localStorage.setItem(TIP_KEY, '1'); } catch { /* ignore */ } });
    top.push(tip);
  }
  const cta = h('div', { class: 'card stack stack--sm' }, h('h2', { class: 'card__title' }, copy('sample.ctaBody')),
    h('div', { class: 'cta-row' }, h('a', { class: 'btn btn--primary', href: '/diagnose/' }, copy('sample.btn.tryYours'))));
  renderReport(report, root(), { mode: 'sample', top, bottom: [cta, installCard()] });
}
void main();
