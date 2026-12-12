// The report renderer, shared by /report/?id= and /sample/ (owner: frontend-engineer).
// Input is a validated Report (live: server-checked by zod; sample: checked by build-sample-report). Every string goes in
// through textContent, so model text can never become markup. All words come from copy.json (Wren); the few labels copy.json
// does not have yet (per-flag labels) fall back to plain words.
import type { Report } from '../../../netlify/functions/_lib/contracts.ts';
import { append, clear, h, httpsHref, icon, nextId, type Child } from './dom';
import { copy, copyOr, copyList, copyRaw, openSheet, announce } from './shell';
import { longDate, hourly, usd, usdRange } from './format';

type Role = Report['roles'][number];
type Gate = Report['gates'][number];
type Econ = Report['economics']['roles'][number];
type Staffing = Role['staffing'];

export interface RenderOptions {
  mode: 'live' | 'sample';
  /** Nodes placed above the title (the sample banner). */
  top?: Node[];
  /** Nodes placed after the last section (calls to action). */
  bottom?: Node[];
}

interface Ctx {
  r: Report;
  roles: Map<string, Role>;
  econ: Map<string, Econ>;
  gatesByRole: Map<string, Gate[]>;
  toolsByRole: Map<string, Report['connectors'][number]>;
  risksByRole: Map<string, Report['roleRisks']>;
  order: Role[];
  metroLabel: string;
}

function badge(s: Staffing): HTMLElement {
  return h('span', { class: `badge badge--${s}` }, copy(`report.badges.${s}`));
}

const nameOf = (c: Ctx, id: string): string => (id === 'owner' ? c.r.ownerTitle : c.roles.get(id)?.title ?? id);

// ------------------------------------------------------------------------------------------ org tree (built from reportsTo)
export interface OrgNode { id: string; role: Role | null; children: OrgNode[] }

/** Builds the hierarchy from each role's reportsTo. Unknown managers and cycles attach to the owner instead of looping. */
export function buildOrgTree(roles: Role[]): OrgNode {
  const byId = new Map(roles.map((r) => [r.id as string, { id: r.id as string, role: r, children: [] as OrgNode[] }]));
  const root: OrgNode = { id: 'owner', role: null, children: [] };
  const reaches = (start: string): boolean => {
    const seen = new Set<string>();
    let cur: string = start;
    while (cur !== 'owner') {
      if (seen.has(cur)) return false;
      seen.add(cur);
      const parent = byId.get(cur)?.role?.reportsTo;
      if (!parent || (parent !== 'owner' && !byId.has(parent))) return false;
      cur = parent;
    }
    return true;
  };
  for (const node of byId.values()) {
    const parentId = node.role?.reportsTo ?? 'owner';
    const parent = parentId !== 'owner' && byId.has(parentId) && reaches(node.id) ? byId.get(parentId)! : root;
    parent.children.push(node);
  }
  return root;
}

function flatten(node: OrgNode, out: Role[] = []): Role[] {
  for (const c of node.children) { if (c.role) out.push(c.role); flatten(c, out); }
  return out;
}

// ------------------------------------------------------------------------------------------ context
function makeCtx(r: Report): Ctx {
  const roles = new Map<string, Role>(r.roles.map((x) => [x.id, x]));
  const gatesByRole = new Map<string, Gate[]>();
  for (const g of r.gates) gatesByRole.set(g.roleId, [...(gatesByRole.get(g.roleId) ?? []), g]);
  const risksByRole = new Map<string, Report['roleRisks']>();
  for (const k of r.roleRisks) risksByRole.set(k.roleId, [...(risksByRole.get(k.roleId) ?? []), k]);
  const tree = buildOrgTree(r.roles);
  return {
    r, roles,
    econ: new Map(r.economics.roles.map((e) => [e.roleId as string, e])),
    gatesByRole,
    toolsByRole: new Map(r.connectors.map((c) => [c.roleId as string, c])),
    risksByRole,
    order: flatten(tree),
    metroLabel: r.business.areaName,
  };
}

// ------------------------------------------------------------------------------------------ small pieces
function section(id: string, title: string, ...children: Child[]): { el: HTMLElement; head: HTMLElement } {
  const head = h('div', { class: 'section__head' }, h('h2', { id: `${id}-h` }, title));
  const el = h('section', { class: 'section', id, 'aria-labelledby': `${id}-h` }, head, ...children);
  return { el, head };
}

function p(cls: string, ...children: Child[]): HTMLElement { return h('p', { class: cls }, ...children); }

function countsLine(c: Ctx): string {
  const n = (s: Staffing) => c.r.roles.filter((x) => x.staffing === s).length;
  return copy('report.summary.counts', { n: c.r.roles.length, agent: n('agent'), hybrid: n('hybrid'), human: n('human') });
}

function wageLabelPending(): string { return copy('report.costs.wagePending'); }

function fallbackChip(c: Ctx, level: string): HTMLElement | null {
  if (level !== 'florida-statewide' && level !== 'national') return null;
  return h('span', { class: 'chip chip--warn' }, copy(`report.costs.fallbackBadge.${level}`));
}

function fallbackNote(c: Ctx, level: string): string {
  if (level !== 'florida-statewide' && level !== 'national') return '';
  return copy(`report.costs.fallback.${level}`, { metro: c.metroLabel });
}

function pendingBanner(c: Ctx): HTMLElement | null {
  const anyPending = c.r.economics.roles.some((e) => e.wage.status !== 'published');
  const text = c.r.economics.wageSnapshot.pendingBanner || copy('report.costs.pendingBanner');
  if (!anyPending) return null;
  return h('div', { class: 'banner banner--warn', role: 'note' }, h('div', { class: 'banner__body' }, text));
}

// ------------------------------------------------------------------------------------------ sections
function headerBlock(c: Ctx, opts: RenderOptions): HTMLElement {
  const b = c.r.business;
  const title = opts.mode === 'sample' ? copy('sample.pageTitle') : copy('report.pageTitle');
  const metro = copy('report.headerLine', { business: b.name ?? b.industry, people: b.headcount ?? '', metro: c.metroLabel });
  return h('div', { class: 'hero' },
    h('h1', { id: 'report-title', tabindex: '-1' }, title),
    p('lead', b.headcount === null ? `${b.name ?? b.industry} · ${c.metroLabel}` : metro),
    p('muted small', copy('report.madeOn', { date: longDate(c.r.generatedAt) })));
}

function jumpNav(items: Array<[string, string]>): HTMLElement {
  return h('nav', { class: 'jump', 'aria-label': copy('guide.toc') },
    h('ul', { class: 'list-plain cluster', role: 'list' }, ...items.map(([id, label]) => h('li', {}, h('a', { class: 'btn btn--sm', href: `#${id}` }, label)))));
}

/** "$2.73–$17.46 a month" -> the figures, then the unit in a smaller span (so the range doesn't wrap in narrow cards). */
function splitUnit(text: string, lastFigure: string): Child[] {
  const i = text.indexOf(lastFigure);
  if (i < 0) return [text];
  const end = i + lastFigure.length;
  const unit = text.slice(end).trim();
  return unit ? [text.slice(0, end), h('span', { class: 'kpi__unit' }, ` ${unit}`)] : [text];
}

type ReviewHours = { low: number; expected: number; high: number };
function reviewHours(c: Ctx): ReviewHours | null {
  const v = (c.r.scopeSummary as unknown as { reviewHoursPerMonth?: ReviewHours | null }).reviewHoursPerMonth;
  return v && Number.isFinite(v.expected) ? v : null;
}
function modelUsageOnly(c: Ctx): boolean {
  return (c.r.scopeSummary.agentMonthlyEstimateTotal as unknown as { basis?: string } | null)?.basis === 'model_usage';
}
/** Plain-text line used by the print block and the screen view. */
function reviewLine(c: Ctx): string {
  const r = reviewHours(c);
  if (!r) return '';
  if (r.expected < 1) return copy('report.summary.reviewHoursUnderOne');
  return copy('report.summary.reviewHours', { expected: Math.round(r.expected), low: Math.floor(r.low), high: Math.ceil(r.high) });
}

function summarySection(c: Ctx): HTMLElement {
  const total = c.r.scopeSummary.agentMonthlyEstimateTotal;
  const kpis: HTMLElement[] = [
    h('div', { class: 'card kpi' }, p('kpi__label', copy('report.roles.title')), p('kpi__value', String(c.r.roles.length)), p('kpi__note', countsLine(c))),
  ];
  if (total) {
    kpis.push(h('div', { class: 'card kpi' },
      p('kpi__label', copy('report.summary.totalLabel')),
      p('estimate-label', copy('report.roles.estimateLabel'), modelUsageOnly(c) ? ` · ${copy('report.summary.modelUsageOnly')}` : ''),
      p('kpi__value', ...splitUnit(copy('report.summary.totalRange', { low: usd(total.low), high: usd(total.high) }), usd(total.high))),
      reviewLine(c) ? p('kpi__note', reviewLine(c)) : null));
  }
  kpis.push(h('div', { class: 'card kpi' }, p('kpi__label', copy('report.approvals.title')), p('kpi__value', String(c.r.gates.length)), p('kpi__note', copy('report.summary.approvalsLine', { n: c.r.gates.length }))));
  const sec = section('summary', copy('report.summary.title'),
    p('lead', c.r.business.summary),
    h('div', { class: 'grid grid--3' }, ...kpis),
    p('muted small', copy('report.summary.estimateNote')),
    p('muted small', copy('report.summary.scopeNote')));
  return sec.el;
}

// ---- org chart
function orgNodeEl(c: Ctx, node: OrgNode): HTMLElement {
  const li = h('li', {});
  const role = node.role;
  const staffing: Staffing = role?.staffing ?? 'human';
  const meta = role
    ? [copy('report.roles.approvalsLine', { n: c.gatesByRole.get(role.id)?.length ?? 0 }), copy('report.roles.toolsLine', { n: c.toolsByRole.get(role.id)?.connectors.length ?? 0 })].join(' · ')
    : copy('report.chart.topLevel');
  const inner: Child[] = [badge(staffing), h('span', { class: 'org-node__title' }, role?.title ?? c.r.ownerTitle), h('span', { class: 'org-node__meta' }, meta)];
  const nodeEl = role ? h('a', { class: 'org-node', href: `#role-${role.id}` }, ...inner) : h('div', { class: 'org-node' }, ...inner);
  li.append(nodeEl);
  if (node.children.length) {
    const label = role?.title ?? c.r.ownerTitle;
    const listId = nextId('org-children');
    const kids = h('ul', { id: listId }, ...node.children.map((k) => orgNodeEl(c, k)));
    const btn = h('button', { class: 'btn btn--quiet btn--sm btn--icon-end', type: 'button', 'aria-expanded': 'true', 'aria-controls': listId, 'aria-label': copy('report.chart.collapse', { name: label }) },
      h('span', { class: 'sr-only' }, copy('report.chart.collapse', { name: label })));
    btn.addEventListener('click', () => {
      const open = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', String(open));
      const text = copy(open ? 'report.chart.collapse' : 'report.chart.expand', { name: label });
      btn.setAttribute('aria-label', text);
      const sr = btn.querySelector('.sr-only'); if (sr) sr.textContent = text;
      kids.hidden = !open;
    });
    li.append(btn, kids);
  }
  return li;
}

function chartSection(c: Ctx): HTMLElement {
  const tree = buildOrgTree(c.r.roles);
  const n = (s: Staffing) => c.r.roles.filter((x) => x.staffing === s).length;
  const chart = h('div', { class: 'card orgchart', id: 'chart-view', tabindex: '0', role: 'region', 'aria-label': copy('report.chart.tableCaption') }, h('ul', { class: 'org-tree' }, orgNodeEl(c, tree)));

  const cols = ['role', 'staffing', 'reportsTo', 'soc', 'approvals', 'connectors'] as const;
  const table = h('table', { class: 'table table--stack' },
    h('caption', { id: 'chart-caption' }, copy('report.chart.tableCaption')),
    h('thead', {}, h('tr', {}, ...cols.map((k) => h('th', { scope: 'col' }, copy(`report.chart.columns.${k}`))))),
    h('tbody', {}, ...c.order.map((role) => h('tr', {},
      h('th', { scope: 'row' }, role.title),
      h('td', { 'data-label': copy('report.chart.columns.staffing') }, badge(role.staffing)),
      h('td', { 'data-label': copy('report.chart.columns.reportsTo') }, nameOf(c, role.reportsTo)),
      h('td', { 'data-label': copy('report.chart.columns.soc') }, role.occupationTitle ? `${role.occupationTitle}${role.socCode ? ` (${role.socCode})` : ''}` : '–'),
      h('td', { class: 'num', 'data-label': copy('report.chart.columns.approvals') }, String(c.gatesByRole.get(role.id)?.length ?? 0)),
      h('td', { class: 'num', 'data-label': copy('report.chart.columns.connectors') }, String(c.toolsByRole.get(role.id)?.connectors.length ?? 0))))));
  const tableWrap = h('div', { class: 'table-wrap', id: 'chart-table', role: 'region', 'aria-labelledby': 'chart-caption', tabindex: '0', hidden: true }, table);

  const chartBtn = h('button', { type: 'button', 'aria-pressed': 'true' }, copy('report.chart.chartOption'));
  const tableBtn = h('button', { type: 'button', 'aria-pressed': 'false' }, copy('report.chart.tableOption'));
  const setView = (view: 'chart' | 'table', remember = true) => {
    chartBtn.setAttribute('aria-pressed', String(view === 'chart'));
    tableBtn.setAttribute('aria-pressed', String(view === 'table'));
    chart.hidden = view !== 'chart';
    tableWrap.hidden = view !== 'table';
    if (remember) { try { localStorage.setItem('lumen.orgview', view); } catch { /* ignore */ } }
  };
  chartBtn.addEventListener('click', () => setView('chart'));
  tableBtn.addEventListener('click', () => setView('table'));
  const seg = h('div', { class: 'segmented', role: 'group', 'aria-label': copy('report.chart.switchLabel') }, chartBtn, tableBtn);

  const sec = section('chart', copy('report.chart.title'),
    p('sr-only', copy('report.chart.summaryForReaders', { n: c.r.roles.length, agent: n('agent'), hybrid: n('hybrid'), human: n('human') })),
    chart, tableWrap);
  sec.head.classList.add('cluster', 'cluster--between');
  sec.head.append(seg);
  let saved: string | null = null;
  try { saved = localStorage.getItem('lumen.orgview'); } catch { /* ignore */ }
  if (saved === 'table') setView('table', false);
  return sec.el;
}

// ---- role cards
function costBlock(c: Ctx, role: Role): HTMLElement {
  if (role.staffing === 'human') return p('role-card__summary', copy('report.roles.notCosted'));
  const e = c.econ.get(role.id);
  if (!e) return p('role-card__summary', copy('report.roles.noWageMatch'));
  const est = e.agentMonthlyEstimate;
  const wage = e.wage;
  const block = h('div', { class: 'role-card__cost' },
    p('estimate-label', copy('report.roles.estimateLabel')),
    p('estimate-range', copy('report.roles.estimateLine', { low: usd(est.low), high: usd(est.high) })));
  block.append(wageLine(c, e));
  const chip = fallbackChip(c, wage.fallbackLevel);
  if (chip) block.append(h('p', {}, chip));
  return block;
}

function wageLine(c: Ctx, e: Econ): HTMLElement {
  const w = e.wage;
  const cmp = e.humanTaskComparison;
  if (w.status !== 'published' || cmp.monthly === null) {
    return p('wage-line', h('strong', {}, wageLabelPending()), ` ${w.note ?? copy('report.costs.wagePendingNote')}`);
  }
  const line = copy('report.roles.wageLine', { amount: usd(cmp.monthly), source: `BLS OEWS · ${w.areaName ?? c.metroLabel} · ${w.seriesId ?? ''}`, dataYear: w.dataYear ?? '' });
  return p('wage-line', line, w.lowerFidelity ? ` ${copy('report.costs.lowerFidelity')}` : '');
}

function roleCard(c: Ctx, role: Role): HTMLElement {
  const gates = c.gatesByRole.get(role.id) ?? [];
  const tools = c.toolsByRole.get(role.id)?.connectors ?? [];
  const risks = c.risksByRole.get(role.id) ?? [];
  const e = c.econ.get(role.id);

  const body = h('div', { class: 'disclosure__body stack stack--sm' });
  if (role.tasks.length) {
    append(body, h('h4', {}, copy('report.roles.tasksTitle')), h('ul', {}, ...role.tasks.map((t) => h('li', {}, t.name))));
  }
  append(body, p('muted small', copy('report.roles.reportsToLine', { name: nameOf(c, role.reportsTo) })));
  if (role.adjustmentNote) append(body, p('muted small', role.adjustmentNote));
  if (risks.length) {
    append(body, h('h4', {}, copy('report.roles.risksTitle')),
      h('ul', {}, ...risks.map((k) => h('li', {}, copy('report.roles.riskLine', { risk: k.risk, mitigation: k.mitigation })))));
  }
  if (e) {
    const how = h('button', { class: 'btn btn--sm', type: 'button' }, copy('report.btn.seeAssumptions'));
    how.addEventListener('click', () => openAssumptions(c, role, e));
    append(body, how);
  }

  const summary = h('summary', {}, copy('report.btn.expandCard'));
  const details = h('details', { class: 'disclosure' }, summary, body);
  details.addEventListener('toggle', () => { summary.textContent = copy(details.open ? 'report.btn.collapseCard' : 'report.btn.expandCard'); });

  return h('article', { class: 'card role-card', id: `role-${role.id}`, 'aria-labelledby': `role-${role.id}-h` },
    h('div', { class: 'role-card__head' }, badge(role.staffing), role.occupationTitle ? h('span', { class: 'role-card__dept' }, role.occupationTitle) : null),
    h('div', {}, h('h3', { class: 'role-card__title', id: `role-${role.id}-h` }, role.title),
      p('role-card__summary', copy('report.roles.why', { rationale: role.verdictReason }))),
    p('role-card__dept', [role.staffing === 'human' ? '' : copy('report.roles.toolsLine', { n: tools.length }), copy('report.roles.approvalsLine', { n: gates.length })].filter(Boolean).join(' · ')),
    costBlock(c, role),
    details);
}

function rolesSection(c: Ctx): HTMLElement {
  return section('roles', copy('report.roles.title'),
    p('muted', copy('report.roles.intro')),
    h('div', { class: 'grid grid--2' }, ...c.order.map((r) => roleCard(c, r)))).el;
}

// ---- tools
function mcpLabel(status: string): string {
  if (status === 'official' || status === 'preview' || status === 'community') return copy('report.connectors.mcp.available');
  if (status === 'none') return copy('report.connectors.mcp.none');
  return copy('report.connectors.mcp.unverified');
}

function toolsSection(c: Ctx): HTMLElement {
  const sec = section('tools', copy('report.connectors.title'), p('muted', copy('report.connectors.intro')));
  const wrap = h('div', { class: 'stack stack--lg' });
  for (const role of c.order.filter((x) => x.staffing !== 'human')) {
    const list = c.toolsByRole.get(role.id)?.connectors ?? [];
    const items = list.length
      ? h('ul', { class: 'list-plain grid grid--2', role: 'list' }, ...list.map((k) => {
        const price = k.monthlyCostRange
          ? h('p', { class: 'small' }, `${copy('report.costs.estimateLabel')} `, copy('report.roles.estimateLine', { low: usd(k.monthlyCostRange.low), high: usd(k.monthlyCostRange.high) }), ' ',
            httpsHref(k.monthlyCostRange.source) // W3-13: only https links from report data
              ? h('a', { href: httpsHref(k.monthlyCostRange.source)!, target: '_blank', rel: 'noopener noreferrer', 'aria-label': copy('resources.externalLabel', { label: k.name }) }, copy('report.connectors.priceSource'))
              : null)
          : p('muted small', copy('report.connectors.priceNotIncluded'));
        return h('li', { class: 'card card--flat stack stack--sm' },
          h('h4', {}, k.name),
          p('', k.purpose),
          h('p', { class: 'cluster' },
            h('span', { class: 'chip' }, copy(`report.connectors.access.${k.access.replace('_', '-')}`)),
            h('span', { class: `chip${k.mcpStatus === 'unknown' || k.mcpStatus === 'none' ? ' chip--warn' : ' chip--info'}` }, mcpLabel(k.mcpStatus)),
            k.highRisk ? h('span', { class: 'chip chip--warn' }, copy('report.connectors.highRisk')) : null),
          k.scopes.length ? h('p', { class: 'small muted' }, `${copy('report.connectors.scopes')}: `, ...k.scopes.flatMap((s, i) => [i ? ' ' : '', h('code', {}, s)])) : null,
          price);
      }))
      : p('muted', copy('report.connectors.empty'));
    wrap.append(h('div', { class: 'stack stack--sm' }, h('h3', {}, role.title), items));
  }
  sec.el.append(wrap);
  return sec.el;
}

// ---- approvals
function reasonOf(g: Gate): string {
  return g.hardGate ? copy('report.approvals.autoAdded', { reason: copy(`report.approvals.hardGates.${g.hardGate}`) }) : '';
}

function approvalsSection(c: Ctx): HTMLElement {
  const sec = section('approvals', copy('report.approvals.title'), p('muted', copy('report.approvals.intro')));
  if (!c.r.gates.length) { sec.el.append(p('', copy('report.approvals.empty'))); return sec.el; }
  const list = h('div', { class: 'grid grid--2' });
  for (const role of c.order) {
    const gs = c.gatesByRole.get(role.id) ?? [];
    if (!gs.length) continue;
    list.append(h('section', { class: 'card stack stack--sm', 'aria-labelledby': `gates-${role.id}-h` },
      h('h3', { class: 'gate__title', id: `gates-${role.id}-h` }, role.title),
      h('ul', { class: 'list-plain stack stack--sm', role: 'list' }, ...gs.map((g) =>
        h('li', { class: 'gate gate--nested', id: `gate-${g.id}` },
          p('gate__text', copy('report.approvals.trigger', { trigger: g.trigger })),
          p('gate__text', copy('report.approvals.approver', { name: nameOf(c, g.approverRoleId) })),
          p('gate__text', copy('report.approvals.sees', { text: g.whatApproverSees })),
          p('gate__text', [g.reviewMinutesPerOccurrence === 1 ? copy('report.approvals.timeOne') : copy('report.approvals.time', { minutes: g.reviewMinutesPerOccurrence }), g.batchable ? copy('report.approvals.batch') : copy('report.approvals.perItem'), copy(`report.approvals.reversibility.${g.reversibility}`)].join(' · ')),
          g.addedByCode && g.hardGate ? p('gate__text', reasonOf(g)) : null)))));
  }
  sec.el.append(list, p('muted small', copy('report.approvals.ownerLimit')));
  return sec.el;
}

// ---- costs
function costsSection(c: Ctx): HTMLElement {
  const rows = c.order.filter((x) => x.staffing !== 'human');
  const pending = pendingBanner(c);
  const sec = section('costs', copy('report.costs.title'), p('muted', copy('report.costs.intro')), pending);
  if (!rows.length) return sec.el;

  const col = (k: string) => copy(`report.costs.columns.${k}`);
  const head = ['role', 'estimate', 'wageHours', 'hourly', 'fullTime', 'series', 'source'] as const;
  const tbody = h('tbody', {});
  for (const role of rows) {
    const e = c.econ.get(role.id);
    if (!e) continue;
    const w = e.wage;
    const published = w.status === 'published';
    const chip = fallbackChip(c, w.fallbackLevel);
    const pendingCell = (): HTMLElement => h('span', {}, wageLabelPending());
    tbody.append(h('tr', {},
      h('th', { scope: 'row' }, role.title, ' ', badge(role.staffing)),
      h('td', { class: 'num', 'data-label': col('estimate') }, h('span', { class: 'sr-only' }, `${copy('report.costs.estimateLabel')} `), copy('report.costs.rangeFormat', { low: usd(e.agentMonthlyEstimate.low), high: usd(e.agentMonthlyEstimate.high) })),
      h('td', { class: 'num', 'data-label': col('wageHours') }, published && e.humanTaskComparison.monthly !== null ? usd(e.humanTaskComparison.monthly) : pendingCell()),
      h('td', { class: 'num', 'data-label': col('hourly') }, published && w.hourlyMedian !== null ? hourly(w.hourlyMedian) : pendingCell(), published && w.hourlyDerivedFromAnnual ? ` (${copy('report.costs.derived')})` : ''),
      h('td', { class: 'num', 'data-label': col('fullTime') }, published && w.monthlyDerived !== null ? usd(w.monthlyDerived) : pendingCell()),
      h('td', { 'data-label': col('series') }, w.seriesId ? h('code', {}, w.seriesId) : '–'),
      h('td', { 'data-label': col('source') }, published ? (w.areaName ?? '') : (w.areaName ?? c.metroLabel), chip ? ' ' : '', chip)));
  }
  const table = h('table', { class: 'table table--stack' },
    h('caption', { id: 'costs-caption' }, copy('report.costs.tableCaption')),
    h('thead', {}, h('tr', {}, ...head.map((k) => h('th', { scope: 'col', class: k === 'estimate' || k === 'wageHours' || k === 'hourly' || k === 'fullTime' ? 'num' : undefined }, col(k))))),
    tbody);
  sec.el.append(h('div', { class: 'table-wrap', role: 'region', 'aria-labelledby': 'costs-caption', tabindex: '0' }, table), p('muted small', copy('report.costs.scrollHint')));

  // data lines and fallback footnotes, once per series
  const notes = h('ul', { class: 'small muted' });
  const seen = new Set<string>();
  for (const role of rows) {
    const w = c.econ.get(role.id)?.wage;
    if (!w || w.status !== 'published' || !w.seriesId || seen.has(w.seriesId)) continue;
    seen.add(w.seriesId);
    notes.append(h('li', {}, `${role.title}: `, copy('report.costs.dataYearLine', { dataYear: w.dataYear ?? '', seriesId: w.seriesId }), ' ', fallbackNote(c, w.fallbackLevel)));
  }
  if (notes.childElementCount) sec.el.append(notes);
  sec.el.append(p('muted small', h('strong', {}, copy('report.costs.derived')), ': ', copy('report.costs.derivedNote').replace(/^Derived means /, '')));

  // range bars (decorative; the table above is the accessible version)
  const scale = Math.max(1, ...rows.flatMap((role) => {
    const e = c.econ.get(role.id);
    return e ? [e.agentMonthlyEstimate.high, e.humanTaskComparison.monthly ?? 0] : [0];
  })) * 1.05;
  const bars = h('ul', { class: 'list-plain stack', role: 'list' });
  for (const role of rows) {
    const e = c.econ.get(role.id);
    if (!e) continue;
    const bar = h('div', { class: 'range-bar', 'aria-hidden': 'true' }, h('span', { class: 'range-bar__agent' }));
    bar.style.setProperty('--lo', ((e.agentMonthlyEstimate.low / scale) * 100).toFixed(1));
    bar.style.setProperty('--hi', Math.max((e.agentMonthlyEstimate.high / scale) * 100, (e.agentMonthlyEstimate.low / scale) * 100 + 1).toFixed(1));
    const wageMonthly = e.wage.status === 'published' ? e.humanTaskComparison.monthly : null;
    if (wageMonthly !== null) { bar.append(h('span', { class: 'range-bar__wage' })); bar.style.setProperty('--wage', ((wageMonthly / scale) * 100).toFixed(1)); }
    bars.append(h('li', {},
      h('p', { class: 'small' }, h('strong', {}, role.title)),
      bar,
      p('small muted', `${copy('report.costs.estimateLabel')} ${usdRange(e.agentMonthlyEstimate.low, e.agentMonthlyEstimate.high)} · `,
        wageMonthly !== null ? `${copy('report.costs.columns.wageHours')} ${usd(wageMonthly)}` : wageLabelPending())));
  }
  sec.el.append(bars);

  // assumptions
  const ass = h('div', { class: 'card stack stack--sm' }, h('h3', {}, copy('report.costs.assumptionsTitle')), p('muted small', copy('report.costs.assumptionsIntro')));
  for (const role of rows) {
    const e = c.econ.get(role.id);
    if (!e) continue;
    ass.append(h('details', { class: 'disclosure' }, h('summary', {}, role.title), h('div', { class: 'disclosure__body' }, h('ul', {}, ...e.agentMonthlyEstimate.assumptions.map((a) => h('li', {}, a))))));
  }
  if (c.r.assumptions.length) ass.append(h('ul', {}, ...c.r.assumptions.map((a) => h('li', {}, a.text))));
  const how = h('button', { class: 'btn', type: 'button' }, copy('report.costs.assumptionsLink'));
  how.addEventListener('click', () => openAssumptions(c, null, null));
  ass.append(how, p('muted small', c.r.sources.wages.citation));
  sec.el.append(ass);
  return sec.el;
}

function openAssumptions(c: Ctx, role: Role | null, e: Econ | null): void {
  const body = h('div', { class: 'stack' },
    p('', copy('report.costs.sheetBody')), p('', copy('report.costs.sheetWage')));
  if (role && e) {
    append(body, h('h3', {}, role.title), h('ul', {}, ...e.agentMonthlyEstimate.assumptions.map((a) => h('li', {}, a))));
  }
  append(body, p('muted small', copy('report.costs.sheetLimits')), p('muted small', c.r.economics.wageSnapshot.derivedNote));
  openSheet({ title: copy('report.costs.sheetTitle'), body });
}

// ---- 90-day sequence
const PHASE_KEY: Record<string, string> = {
  'days-1-14': 'p0', 'days-15-42': 'p1', 'days-43-70': 'p2', 'days-71-90': 'p3',
};
function phaseDays(id: string): string {
  const k = PHASE_KEY[id];
  if (!k) return '';
  return copyOr(`report.sequence.phases.${k}.days`, '') ? copy('report.sequence.phaseLabel', { days: copy(`report.sequence.phases.${k}.days`) }) : '';
}

function sequenceSection(c: Ctx): HTMLElement {
  const sec = section('sequence', copy('report.sequence.title'), p('muted', copy('report.sequence.intro')));
  if (!c.r.roles.some((x) => x.staffing !== 'human')) { sec.el.append(p('', copy('report.sequence.noRoles'))); return sec.el; }
  const list = h('ol', { class: 'timeline' });
  c.r.ninetyDayPlan.forEach((ph, i) => {
    const rolesLine = ph.roleIds.map((id) => nameOf(c, id)).join(', ');
    list.append(h('li', { class: 'timeline__phase' },
      h('span', { class: 'timeline__marker', 'aria-hidden': 'true' }, String(i + 1)),
      h('div', { class: 'timeline__head' }, h('h3', { class: 'timeline__title' }, ph.title), phaseDays(String(ph.phase)) ? h('span', { class: 'timeline__range' }, phaseDays(String(ph.phase))) : null),
      h('div', { class: 'card stack stack--sm' },
        rolesLine ? h('p', { class: 'small' }, h('strong', {}, `${copy('report.sequence.fields.roles')}: `), rolesLine) : null,
        h('ul', { class: 'timeline__tasks' }, ...ph.steps.map((s) => h('li', {}, s))))));
  });
  const check = h('div', { class: 'card stack stack--sm' },
    h('h3', {}, copy('report.sequence.fields.check')),
    h('ul', {}, ...copyList('report.sequence.check').map((q) => h('li', {}, q))),
    p('muted small', copy('report.sequence.graduation')));
  sec.el.append(list, check, p('muted small', copy('report.sequence.humanRolesNote')));
  return sec.el;
}


// ---- gaps, notes, unmatched systems, input flags (all text via textContent)
function gapsSection(c: Ctx): HTMLElement | null {
  if (!c.r.gaps.length) return null;
  return section('gaps', copy('report.gaps.title'), p('muted', copy('report.gaps.intro')),
    h('ul', { class: 'list-plain stack stack--sm', role: 'list' }, ...c.r.gaps.map((g) => h('li', { class: 'card card--flat stack stack--sm' }, p('', h('strong', {}, g.question)), p('muted small', g.whyItMatters))))).el;
}

function notesSection(c: Ctx): HTMLElement | null {
  if (!c.r.notes.length) return null;
  return section('notes', copy('report.notes.title'), p('muted', copy('report.notes.intro')), h('ul', {}, ...c.r.notes.map((n) => h('li', {}, n)))).el;
}

function unmatchedSection(c: Ctx): HTMLElement | null {
  if (!c.r.unmatchedSystems.length) return null;
  return section('unmatched', copy('report.unmatchedSystems.title'), p('muted', copy('report.unmatchedSystems.intro')),
    h('ul', { class: 'list-plain stack stack--sm', role: 'list' }, ...c.r.unmatchedSystems.map((u) => h('li', { class: 'card card--flat stack stack--sm' }, p('', h('strong', {}, u.name)), p('muted small', u.note))))).el;
}

function flagsSection(c: Ctx): HTMLElement | null {
  if (!c.r.inputFlags.length) return null;
  // copy.json has no per-flag labels yet: the code is shown as plain words until Wren adds report.inputFlags.labels.*
  return section('flags', copy('report.inputFlags.title'), p('muted', copy('report.inputFlags.intro')),
    h('ul', { class: 'list-plain cluster', role: 'list' }, ...c.r.inputFlags.map((f) => h('li', {}, h('span', { class: 'chip' }, copyRawLabel(`report.inputFlags.labels.${f}`, f.replace(/_/g, ' '))))))).el;
}

function copyRawLabel(path: string, fallback: string): string {
  const v = copyRaw(path);
  return typeof v === 'string' ? v : fallback;
}

// ---- scope summary (screen section + print-only page)
function scopeSection(c: Ctx): HTMLElement {
  const print = h('button', { class: 'btn btn--primary', type: 'button', id: 'print-scope' }, icon('print'), copy('report.btn.print'));
  print.addEventListener('click', () => printScope());
  return section('scope', copy('report.scopeSummary.title'),
    p('muted', copy('report.scopeSummary.intro')),
    p('', c.r.scopeSummary.headline),
    reviewLine(c) ? p('', reviewLine(c)) : null,
    h('div', { class: 'cta-row' }, print)).el;
}

let printWired = false;
function printScope(): void {
  document.body.classList.add('print-summary');
  const done = () => document.body.classList.remove('print-summary');
  window.addEventListener('afterprint', done, { once: true });
  window.print();
}
function wirePrintEvents(): void {
  if (printWired) return;
  printWired = true;
  let reopened: HTMLDetailsElement[] = [];
  window.addEventListener('beforeprint', () => {
    reopened = Array.from(document.querySelectorAll<HTMLDetailsElement>('details:not([open])'));
    reopened.forEach((d) => { d.open = true; });
  });
  window.addEventListener('afterprint', () => { reopened.forEach((d) => { d.open = false; }); reopened = []; });
}

function scopePrintBlock(c: Ctx): HTMLElement {
  const r = c.r;
  const S = (k: string) => copy(`report.scopeSummary.sections.${k}`);
  const roles = h('table', { class: 'table' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, copy('report.chart.columns.role')), h('th', { scope: 'col' }, copy('report.chart.columns.staffing')))),
    h('tbody', {}, ...c.order.map((x) => h('tr', {}, h('th', { scope: 'row' }, x.title), h('td', {}, copy(`report.badges.${x.staffing}`))))));
  const approvals = h('ul', {}, ...r.gates.map((g) => h('li', {}, `${c.roles.get(g.roleId)?.title ?? g.roleId}: ${g.trigger} (${nameOf(c, g.approverRoleId)})`)));
  const tools = h('ul', {}, ...c.order.filter((x) => x.staffing !== 'human').flatMap((x) => {
    const names = (c.toolsByRole.get(x.id)?.connectors ?? []).map((k) => k.name);
    return [h('li', {}, `${x.title}: ${names.length ? names.join(', ') : copy('report.connectors.empty')}`)];
  }));
  const costs = h('ul', {}, ...c.order.filter((x) => x.staffing !== 'human').flatMap((x) => {
    const e = c.econ.get(x.id);
    if (!e) return [];
    const w = e.wage;
    const wagePart = w.status === 'published' && e.humanTaskComparison.monthly !== null
      ? `${usd(e.humanTaskComparison.monthly)} (${copy('report.costs.derived')}), ${w.seriesId}, ${w.dataYear}`
      : wageLabelPending();
    return [h('li', {}, `${x.title}: ${copy('report.costs.estimateLabel')} ${usdRange(e.agentMonthlyEstimate.low, e.agentMonthlyEstimate.high)}; ${copy('report.costs.columns.wageHours')} ${wagePart}`)];
  }));
  const seq = h('ul', {}, ...r.ninetyDayPlan.map((ph) => h('li', {}, `${ph.title}${ph.roleIds.length ? `: ${ph.roleIds.map((id) => nameOf(c, id)).join(', ')}` : ''}`)));
  const ass = h('ul', {}, ...r.assumptions.slice(0, 6).map((a) => h('li', {}, a.text)));
  const b = r.business;
  const date = longDate(r.generatedAt);
  return h('section', { class: 'scope-summary print-only', 'aria-label': S('business') },
    h('h1', {}, copy('report.scopeSummary.pageTitle', { business: b.name ?? b.industry })),
    h('div', { class: 'scope-summary__meta' }, h('span', {}, `${b.industry} · ${b.headcount ?? ''} · ${c.metroLabel}`), h('span', {}, copy('report.madeOn', { date }))),
    p('', b.summary),
    h('div', { class: 'scope-summary__cols' },
      h('div', {}, h('h2', {}, S('roles')), roles, h('h2', {}, S('approvals')), approvals),
      h('div', {}, h('h2', {}, S('tools')), tools, h('h2', {}, S('costs')), costs, h('h2', {}, S('sequence')), seq, h('h2', {}, S('assumptions')), ass)),
    h('div', { class: 'scope-summary__note' },
      c.r.scopeSummary.agentMonthlyEstimateTotal
        ? p('', `${copy('report.costs.estimateLabel')} ${copy('report.summary.totalRange', { low: usd(c.r.scopeSummary.agentMonthlyEstimateTotal.low), high: usd(c.r.scopeSummary.agentMonthlyEstimateTotal.high) })}${modelUsageOnly(c) ? ` · ${copy('report.summary.modelUsageOnly')}` : ''}`)
        : null,
      reviewLine(c) ? p('', reviewLine(c)) : null,
      p('', copy('report.scopeSummary.estimateReminder')),
      p('', r.sources.wages.citation),
      p('', copy('report.scopeSummary.notConnected')),
      p('', copy('report.scopeSummary.footerLine', { date, planningAid: copy('global.planningAid') }))));
}

// ------------------------------------------------------------------------------------------ entry
/**
 * Renders the whole report into `root` (an empty `.report-full` div that is a child of <main>). The one-page print view
 * is added as a sibling right after `root`, so it is a direct child of <main> as print.css expects.
 */
export function renderReport(report: Report, root: HTMLElement, opts: RenderOptions): void {
  const c = makeCtx(report);
  wirePrintEvents();
  document.querySelectorAll('.scope-summary').forEach((n) => n.remove());
  clear(root);
  const extra = [gapsSection(c), notesSection(c), unmatchedSection(c), flagsSection(c)].filter((x): x is HTMLElement => x !== null);
  const jump = jumpNav([
    ['summary', copy('report.summary.title')], ['chart', copy('report.chart.title')], ['roles', copy('report.roles.title')],
    ['tools', copy('report.connectors.title')], ['approvals', copy('report.approvals.title')], ['costs', copy('report.costs.title')],
    ['sequence', copy('report.sequence.title')],
    ...extra.map((e): [string, string] => [e.id, e.querySelector('h2')?.textContent ?? '']),
    ['scope', copy('report.scopeSummary.title')],
  ]);
  append(root, ...(opts.top ?? []), headerBlock(c, opts), jump,
    summarySection(c), chartSection(c), rolesSection(c), toolsSection(c), approvalsSection(c), costsSection(c), sequenceSection(c), ...extra, scopeSection(c),
    ...(opts.bottom ?? []));
  root.after(scopePrintBlock(c));
  root.classList.add('report-full', 'stack', 'stack--lg');
  announce('');
}
