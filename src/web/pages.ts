// Static content pages: How it works, Resources, Guide and the 404 page. One entry; `<body data-page>` picks the page.
// All text comes from copy.json. No API call.
import { h, type Child } from './lib/dom';
import { announce, copy, copyArray, copyList, mountShell, REPO_URL } from './lib/shell';

const root = (): HTMLElement => document.getElementById('content-root') as HTMLElement;
const hero = (title: string, lead: string, ...more: Child[]): HTMLElement =>
  h('div', { class: 'hero' }, h('h1', { id: 'page-title', tabindex: '-1' }, title), h('p', { class: 'lead' }, lead), ...more);
const list = (items: string[]): HTMLElement => h('ul', {}, ...items.map((i) => h('li', {}, i)));
const block = (id: string, title: string, ...body: Child[]): HTMLElement =>
  h('section', { class: 'prose', 'aria-labelledby': id }, h('h2', { id }, title), ...body);

function howItWorks(): void {
  const steps = copyArray<{ title: string; body: string }>('howItWorks.steps');
  root().append(
    hero(copy('howItWorks.pageTitle'), copy('howItWorks.intro')),
    block('scope-h', copy('howItWorks.scopeTitle'), list(copyList('howItWorks.scope'))),
    h('section', { 'aria-labelledby': 'steps-h' }, h('h2', { id: 'steps-h' }, copy('howItWorks.stepsTitle')),
      h('ol', { class: 'steps' }, ...steps.map((s) => h('li', {}, h('div', {}, h('h3', {}, s.title), h('p', { class: 'muted' }, s.body)))))),
    block('numbers-h', copy('howItWorks.numbersTitle'), list(copyList('howItWorks.numbers'))),
    block('limits-h', copy('howItWorks.limitsTitle'), list(copyList('howItWorks.limits'))),
    block('sample-h', copy('howItWorks.sampleTitle'), h('p', {}, copy('howItWorks.sampleBody'))),
    block('data-h', copy('howItWorks.dataTitle'), list(copyList('howItWorks.data'))),
    h('div', { class: 'cta-row' },
      h('a', { class: 'btn btn--primary', href: '/sample/' }, copy('howItWorks.btn.seeSample')),
      h('a', { class: 'btn', href: '/diagnose/' }, copy('howItWorks.btn.diagnose')),
      h('a', { class: 'btn', href: '/crew/' }, copy('howItWorks.btn.meetCrew'))));
}

function resources(): void {
  const groups = copyArray<{ title: string; links: Array<{ label: string; href: string; body: string }> }>('resources.groups');
  root().append(hero(copy('resources.pageTitle'), copy('resources.intro')));
  groups.forEach((g, i) => {
    root().append(h('section', { 'aria-labelledby': `res-${i}` }, h('h2', { id: `res-${i}` }, g.title),
      h('ul', { class: 'list-plain stack stack--sm', role: 'list' }, ...g.links.map((l) => {
        const href = l.href.replace('{repoUrl}', REPO_URL);
        const external = /^https?:\/\//.test(href);
        const a = h('a', external
          ? { href, target: '_blank', rel: 'noopener noreferrer', 'aria-label': copy('resources.externalLabel', { label: l.label }) }
          : { href }, l.label);
        return h('li', {}, h('div', { class: 'card card--flat stack stack--sm' }, h('h3', { class: 'card__title' }, a), h('p', { class: 'muted small' }, l.body)));
      }))));
  });
}

interface GuideStep {
  id: string; title: string; minutes: number; why: string; do: string[]; check: string; tip?: string;
  envTitle?: string; envColumns?: { name: string; value: string; secret: string }; env?: Array<{ name: string; value: string; secret: boolean }>;
}

function guide(): void {
  const steps = copyArray<GuideStep>('guide.steps');
  const toc = h('nav', { 'aria-label': copy('guide.toc') }, h('h2', { class: 'card__title' }, copy('guide.toc')),
    h('ul', { role: 'list', class: 'list-plain stack stack--sm' }, ...steps.map((s, i) => h('li', {}, h('a', { class: 'btn btn--quiet btn--block', href: `#${s.id}` }, `${i + 1}. ${s.title}`)))));
  root().append(
    hero(copy('guide.pageTitle'), copy('guide.intro'), h('p', { class: 'muted' }, copy('guide.audience')),
      h('p', {}, h('a', { href: `${REPO_URL}#deploy-step-by-step`, target: '_blank', rel: 'noopener noreferrer', 'aria-label': copy('resources.externalLabel', { label: copy('guide.readmeLink') }) },
        copy('guide.readmeLink')))),
    h('section', { class: 'prose', 'aria-labelledby': 'before-h' }, h('h2', { id: 'before-h' }, copy('guide.beforeTitle')), list(copyList('guide.before'))),
    h('div', { class: 'card card--flat' }, toc));

  steps.forEach((s, i) => {
    const sec = h('section', { class: 'card stack', id: s.id, 'aria-labelledby': `${s.id}-h` },
      h('div', {}, h('h2', { id: `${s.id}-h` }, `${i + 1}. ${s.title}`), h('p', { class: 'muted small' }, copy('guide.timeLabel', { minutes: s.minutes }))),
      h('p', {}, s.why),
      h('ol', {}, ...s.do.map((d) => h('li', {}, d))));
    if (s.env && s.envColumns) sec.append(envTable(s));
    sec.append(h('div', { class: 'banner banner--success' }, h('div', { class: 'banner__body' }, h('strong', {}, `${copy('guide.checkLabel')}: `), s.check)));
    if (s.tip) sec.append(h('p', { class: 'muted small' }, s.tip));
    root().append(sec);
  });

  root().append(
    h('section', { class: 'prose', 'aria-labelledby': 'after-h' }, h('h2', { id: 'after-h' }, copy('guide.afterTitle')), list(copyList('guide.after'))),
    h('p', {}, h('a', { class: 'btn', href: '#main' }, copy('guide.btn.backToTop'))));
}

function envTable(s: GuideStep): HTMLElement {
  const c = s.envColumns!;
  const yes = copy('guide.yes');
  const no = copy('guide.no');
  return h('div', { class: 'stack stack--sm' }, h('h3', { id: `${s.id}-env` }, s.envTitle ?? ''),
    h('div', { class: 'table-wrap', role: 'region', 'aria-labelledby': `${s.id}-env`, tabindex: '0' },
      h('table', { class: 'table table--stack' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, c.name), h('th', { scope: 'col' }, c.value), h('th', { scope: 'col' }, c.secret))),
        h('tbody', {}, ...(s.env ?? []).map((e) => {
          const btn = h('button', { class: 'btn btn--sm', type: 'button', 'aria-label': `${copy('guide.btn.copy')} ${e.name}` }, copy('guide.btn.copy'));
          btn.addEventListener('click', async () => {
            try { await navigator.clipboard.writeText(e.name); } catch { return; }
            btn.textContent = copy('guide.btn.copied');
            announce(`${copy('guide.btn.copied')}: ${e.name}`);
            window.setTimeout(() => { btn.textContent = copy('guide.btn.copy'); }, 2000);
          });
          return h('tr', {}, h('th', { scope: 'row' }, h('code', {}, e.name), ' ', btn), h('td', { 'data-label': c.value }, e.value), h('td', { 'data-label': c.secret }, e.secret ? yes : no));
        })))));
}

async function main(): Promise<void> {
  const page = document.body.dataset.page ?? '';
  await mountShell({ page });
  if (page === 'how-it-works') howItWorks();
  else if (page === 'resources') resources();
  else if (page === 'guide') guide();
}
void main();
