// App shell shared by every page (owner: frontend-engineer). Juno B's /signin/ and /console/ import this too.
//
//   await mountShell({ page: 'diagnose' });   // header, tab bar, footer, skip link, live regions, toasts
//   copy('diagnose.fields.industry.label')    // text from site/content/copy.json (call after loadCopy())
//   toast('Copied', 'success')                // opaque toast above the tab bar (never auto-dismisses)
//
// Pages ship empty landmarks and `data-copy="path"` attributes: no UI text lives in HTML or JS (Wren owns the words).
// Everything is built with createElement/textContent, so API and model text is never parsed as HTML.
import type { MeResponse } from '../../../netlify/functions/_lib/contracts.ts';
import { append, clear, h, icon, type Child } from './dom';
import { setCopy as pwaSetCopy } from '../pwa';

export const REPO_URL = 'https://github.com/dgordo29/lumenAI-org-designer';

// ---------------------------------------------------------------------------------------------- copy
type Tokens = Record<string, string | number>;
let copyTree: Record<string, unknown> | null = null;
let copyPromise: Promise<void> | null = null;

/** Fetches /content/copy.json once and caches it. Safe to call from several modules. */
export function loadCopy(): Promise<void> {
  copyPromise ??= (async () => {
    const res = await fetch('/content/copy.json', { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`copy.json ${res.status}`);
    copyTree = (await res.json()) as Record<string, unknown>;
    pwaSetCopy(copyTree);
  })();
  copyPromise.catch(() => { copyPromise = null; }); // allow a retry after a failed fetch
  return copyPromise;
}

/** Raw value at a dotted path ("report.chart.columns.role", "run.steps.0.label"), or undefined. */
export function copyRaw(path: string): unknown {
  let o: unknown = copyTree;
  for (const part of path.split('.')) {
    if (o && typeof o === 'object' && part in (o as Record<string, unknown>)) o = (o as Record<string, unknown>)[part];
    else return undefined;
  }
  return o;
}

export function fill(text: string, tokens?: Tokens): string {
  return tokens ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in tokens ? String(tokens[k]) : m)) : text;
}

/** Text at `path` with {tokens} filled in. A missing path returns '' (and warns once in the console). */
export function copy(path: string, tokens?: Tokens): string {
  const v = copyRaw(path);
  if (typeof v !== 'string') {
    if (copyTree) console.warn(`copy: no string at "${path}"`);
    return '';
  }
  return fill(v, tokens);
}

/** Like copy(), but uses `fallback` when copy.json has no such key yet (flagged to Wren in the handoff). */
export function copyOr(path: string, fallback: string, tokens?: Tokens): string {
  const v = copyRaw(path);
  return fill(typeof v === 'string' ? v : fallback, tokens);
}

export function copyList(path: string): string[] {
  const v = copyRaw(path);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

export function copyArray<T = Record<string, unknown>>(path: string): T[] {
  const v = copyRaw(path);
  return Array.isArray(v) ? (v as T[]) : [];
}

/**
 * Fills text from copy.json: `data-copy="path"` sets textContent; `data-copy-<attr>="path"` sets that attribute
 * (for example `data-copy-aria-label`, `data-copy-placeholder`, `data-copy-content` on a meta tag).
 */
export function applyCopy(root: ParentNode = document, tokens?: Tokens): void {
  root.querySelectorAll<HTMLElement>('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name === 'data-copy') el.textContent = copy(attr.value, tokens);
      else if (attr.name.startsWith('data-copy-')) el.setAttribute(attr.name.slice('data-copy-'.length), copy(attr.value, tokens));
    }
  });
}

// ---------------------------------------------------------------------------------------------- live regions and toasts
function region(id: string, role: 'status' | 'alert'): HTMLElement {
  let el = document.getElementById(id);
  if (!el) {
    el = h('div', { id, class: 'sr-only', role, 'aria-live': role === 'alert' ? 'assertive' : 'polite', 'aria-atomic': 'true' });
    document.body.append(el);
  }
  return el;
}

/** One polite announcement (run progress, "Copied", back online). Holds only the newest sentence. */
export function announce(message: string): void {
  const el = region('live-status', 'status');
  el.textContent = '';
  window.setTimeout(() => { el.textContent = message; }, 30); // a changed node is what screen readers announce
}

/** Rare, urgent failures (a step failed for good, a refused action). */
export function announceAlert(message: string): void {
  const el = region('live-alert', 'alert');
  el.textContent = '';
  window.setTimeout(() => { el.textContent = message; }, 30);
}

export type ToastKind = 'info' | 'success' | 'error';

/** Opaque toast above the tab bar. Never dismisses itself (Sable 5.12); the close button removes it. */
export function toast(msg: string, kind: ToastKind = 'info'): HTMLElement {
  let host = document.querySelector<HTMLElement>('.toast-region');
  if (!host) {
    host = h('div', { class: 'toast-region', role: 'region', 'aria-label': copy('global.nav.notifications'), 'aria-live': 'polite' });
    document.body.append(host);
  }
  const el = h('div', { class: `toast${kind === 'info' ? '' : ` toast--${kind}`}`, role: kind === 'error' ? 'alert' : undefined });
  const close = h('button', { class: 'icon-btn', type: 'button', 'aria-label': copyOr('global.btn.dismiss', 'Dismiss') }, icon('close'));
  close.addEventListener('click', () => el.remove());
  append(el, h('p', { class: 'toast__body' }, msg), close);
  host.append(el);
  return el;
}

// ---------------------------------------------------------------------------------------------- sheets
export interface SheetOptions {
  title: string;
  body: Node;
  footer?: Node;
  full?: boolean;
  closeLabel?: string;
  onClose?: () => void;
}

/** A native modal <dialog class="sheet">: Esc, the close button and a tap on the backdrop all close it; focus returns to the opener. */
export function openSheet(o: SheetOptions): HTMLDialogElement {
  const titleId = `sheet-title-${Math.random().toString(36).slice(2, 8)}`;
  const dlg = h('dialog', { class: `sheet${o.full ? ' sheet--full' : ''}`, 'aria-labelledby': titleId });
  const closeBtn = h('button', { class: 'btn btn--quiet btn--sm', type: 'button', 'data-close': '' }, o.closeLabel ?? copyOr('global.btn.close', 'Close'));
  const header = h('div', { class: 'sheet__header' }, h('h2', { class: 'sheet__title', id: titleId, tabindex: '-1' }, o.title), closeBtn);
  append(dlg, h('div', { class: 'sheet__grabber', 'aria-hidden': 'true' }), header, h('div', { class: 'sheet__body prose' }, o.body));
  if (o.footer) append(dlg, h('div', { class: 'sheet__footer' }, o.footer));
  dlg.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t === dlg || t.closest('[data-close]')) dlg.close();
  });
  dlg.addEventListener('close', () => { dlg.remove(); o.onClose?.(); });
  document.body.append(dlg);
  dlg.showModal();
  header.querySelector<HTMLElement>('.sheet__title')?.focus(); // Wren 17.1: focus goes to the sheet title
  return dlg;
}

// ---------------------------------------------------------------------------------------------- account
export type Me = MeResponse;
let mePromise: Promise<Me | null> | null = null;

/** True when supabase-js has a stored session. Checked without loading supabase-js, so signed-out pages make no auth calls. */
export function hasStoredSession(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && /^sb-.*-auth-token$/.test(k)) return true;
    }
  } catch { /* storage blocked */ }
  return false;
}

/** GET /api/me once per page (role and remaining runs). Null when signed out or the call fails. */
export function getMe(force = false): Promise<Me | null> {
  if (force) mePromise = null;
  mePromise ??= (async () => {
    if (!hasStoredSession()) return null;
    try {
      const { authFetch } = await import('../auth');
      const res = await authFetch('/api/me', { headers: { accept: 'application/json' } });
      return res.ok ? ((await res.json()) as Me) : null;
    } catch { return null; }
  })();
  return mePromise;
}

export function signInHref(next: string = location.pathname + location.search): string {
  const safe = next.startsWith('/') && !next.startsWith('//') && !next.includes('\\') ? next : '/diagnose/';
  return `/signin/?next=${encodeURIComponent(safe)}`;
}

// ---------------------------------------------------------------------------------------------- page table
interface PageDef { titlePath: string; tab?: 'sample' | 'diagnose' | 'crew' | 'agents'; nav?: string }
const PAGES: Record<string, PageDef> = {
  home: { titlePath: 'landing.pageTitle' },
  sample: { titlePath: 'sample.pageTitle', tab: 'sample', nav: 'sample' },
  diagnose: { titlePath: 'diagnose.pageTitle', tab: 'diagnose', nav: 'diagnose' },
  run: { titlePath: 'run.pageTitle', tab: 'diagnose' },
  report: { titlePath: 'report.pageTitle', tab: 'diagnose' },
  crew: { titlePath: 'crew.pageTitle', tab: 'crew', nav: 'crew' },
  'how-it-works': { titlePath: 'howItWorks.pageTitle', nav: 'howItWorks' },
  resources: { titlePath: 'resources.pageTitle', nav: 'resources' },
  guide: { titlePath: 'guide.pageTitle', nav: 'guide' },
  signin: { titlePath: 'signin.pageTitle' },
  console: { titlePath: 'console.pageTitle', tab: 'agents', nav: 'agents' },
  '404': { titlePath: 'notFound.title' },
};

const NAV: Array<{ key: string; href: string }> = [
  { key: 'sample', href: '/sample/' },
  { key: 'diagnose', href: '/diagnose/' },
  { key: 'crew', href: '/crew/' },
  { key: 'howItWorks', href: '/how-it-works/' },
  { key: 'resources', href: '/resources/' },
  { key: 'guide', href: '/guide/' },
  { key: 'agents', href: '/console/' },
];
const TABS: Array<{ key: 'sample' | 'diagnose' | 'crew' | 'agents'; href: string; icon: string }> = [
  { key: 'sample', href: '/sample/', icon: 'sample' },
  { key: 'diagnose', href: '/diagnose/', icon: 'run' },
  { key: 'crew', href: '/crew/', icon: 'crew' },
  { key: 'agents', href: '/console/', icon: 'agents' },
];

// ---------------------------------------------------------------------------------------------- mount
export interface MountOptions { page: string; title?: string }

function ensure<K extends keyof HTMLElementTagNameMap>(selector: string, make: () => HTMLElementTagNameMap[K], place: (el: HTMLElementTagNameMap[K]) => void): HTMLElementTagNameMap[K] {
  const found = document.querySelector<HTMLElementTagNameMap[K]>(selector);
  if (found) return found;
  const el = make();
  place(el);
  return el;
}

function link(href: string, label: Child, attrs: Record<string, string> = {}): HTMLAnchorElement {
  return h('a', { href, ...attrs }, label);
}

function externalLink(href: string, label: string, attrs: Record<string, string> = {}): HTMLAnchorElement {
  return h('a', { href, target: '_blank', rel: 'noopener noreferrer', 'aria-label': copy('resources.externalLabel', { label }), ...attrs }, label);
}

let mounted = false;

/**
 * Renders header, tab bar, footer, skip link, offline banner and live regions into the page's landmarks
 * (creating any that are missing), marks the current page, and shows Agents only to a signed-in super_admin.
 * Returns the /api/me result (null when signed out).
 */
export async function mountShell(opts: MountOptions): Promise<Me | null> {
  await loadCopy();
  if (mounted) return getMe();
  mounted = true;
  const def = PAGES[opts.page];
  document.documentElement.lang = 'en';

  applyCopy(document);
  const pageTitle = opts.title ?? (def ? copy(def.titlePath) : '');
  if (pageTitle) document.title = opts.page === 'home' ? `${copy('global.appNameFull')} · ${copy('global.tagline')}` : copy('global.titleFormat', { title: pageTitle });

  // Skip link, first in the tab order.
  ensure('a.skip-link', () => h('a', { class: 'skip-link', href: '#main' }), (el) => document.body.prepend(el))
    .textContent = copy('global.btn.skipToMain');

  const header = ensure('header.topbar', () => h('header', { class: 'topbar' }), (el) => {
    const skip = document.querySelector('a.skip-link');
    skip ? skip.after(el) : document.body.prepend(el);
  });
  const main = ensure('main', () => h('main', { id: 'main', class: 'page', tabindex: '-1' }), (el) => header.after(el));
  if (!main.id) main.id = 'main';
  if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
  // Wren 1.6: every page except /console/ has the footer.
  const hasFooter = opts.page !== 'console';
  if (!hasFooter) document.querySelectorAll('footer.site-footer').forEach((f) => f.remove());
  const footer = hasFooter ? ensure('footer.site-footer', () => h('footer', { class: 'site-footer' }), (el) => main.after(el)) : null;
  const tabbar = ensure('nav.tabbar', () => h('nav', { class: 'tabbar' }), (el) => (footer ?? main).after(el));
  ensure('.toast-region', () => h('div', { class: 'toast-region', role: 'region', 'aria-label': copy('global.nav.notifications'), 'aria-live': 'polite' }), (el) => document.body.append(el));
  region('live-status', 'status');
  region('live-alert', 'alert');

  // Offline banner, toggled by pwa.ts through [data-offline-banner].
  if (!document.querySelector('[data-offline-banner]')) {
    main.prepend(h('div', { class: 'banner banner--warn', 'data-offline-banner': '', role: 'status', hidden: true }));
  }
  document.querySelectorAll<HTMLElement>('[data-offline-banner]').forEach((b) => { b.textContent = copy('global.banners.offline'); });

  renderHeader(header, def);
  renderTabs(tabbar, def);
  if (footer) renderFooter(footer);

  const me = await getMe();
  applyAccount(header, me);
  if (hasStoredSession()) {
    void import('../auth').then(({ onAuthChange }) => onAuthChange((event) => {
      if (event === 'SIGNED_OUT' || event === 'SIGNED_IN') {
        void getMe(true).then((m) => applyAccount(header, m));
      }
    })).catch(() => {});
  }
  document.documentElement.dataset.shell = 'ready';
  return me;
}

function renderHeader(header: HTMLElement, def: PageDef | undefined): void {
  clear(header);
  const nav = h('nav', { class: 'topbar__nav', 'aria-label': copy('global.nav.ariaPrimary') });
  const ul = h('ul');
  for (const n of NAV) {
    const a = link(n.href, copy(`global.nav.headerLinks.${n.key}`));
    if (def?.nav === n.key) a.setAttribute('aria-current', 'page');
    const li = h('li', { 'data-nav': n.key }, a);
    if (n.key === 'agents') li.hidden = true; // super_admin only
    ul.append(li);
  }
  nav.append(ul);

  const menuBtn = h('button', { class: 'btn btn--sm', type: 'button', 'data-shell-menu': '', 'aria-haspopup': 'dialog' }, copy('global.nav.headerLinks.menu'));
  menuBtn.addEventListener('click', () => openMenu());
  const wide = window.matchMedia('(min-width: 768px)');
  const syncMenu = () => { menuBtn.hidden = wide.matches; };
  syncMenu();
  wide.addEventListener('change', syncMenu);

  const actions = h('div', { class: 'topbar__actions', 'data-shell-actions': '' }, menuBtn);
  const brand = h('a', { class: 'brand', href: '/' },
    h('img', { class: 'brand__mark', src: '/assets/brand/logo-mark.svg', alt: '', width: '32', height: '32' }),
    h('span', {}, copy('global.appName'), ' ', h('span', { class: 'brand__sub' }, copy('global.appNameFull').replace(copy('global.appName'), '').trim())));
  header.append(h('div', { class: 'topbar__inner' }, brand, nav, actions));
}

function renderTabs(tabbar: HTMLElement, def: PageDef | undefined): void {
  clear(tabbar);
  tabbar.setAttribute('aria-label', copy('global.nav.ariaTabs'));
  const ul = h('ul');
  for (const t of TABS) {
    const a = h('a', { href: t.href }, icon(t.icon), copy(`global.nav.tabs.${t.key}`));
    if (def?.tab === t.key) a.setAttribute('aria-current', 'page');
    const li = h('li', { 'data-tab': t.key }, a);
    if (t.key === 'agents') li.hidden = true;
    ul.append(li);
  }
  tabbar.append(ul);
}

function renderFooter(footer: HTMLElement): void {
  clear(footer);
  const L = (k: string) => copy(`global.footer.links.${k}`);
  const group = (title: string, items: HTMLElement[]) => h('div', {}, h('h2', { class: 'small' }, title), h('ul', { class: 'footer-links' }, ...items.map((i) => h('li', {}, i))));
  const groups = h('nav', { 'aria-label': copy('global.nav.ariaFooter'), class: 'footer-groups' },
    group(copy('global.footer.groups.product'), [link('/sample/', L('sample')), link('/diagnose/', L('diagnose'))]),
    group(copy('global.footer.groups.learn'), [link('/crew/', L('crew')), link('/how-it-works/', L('howItWorks'))]),
    group(copy('global.footer.groups.help'), [link('/resources/', L('resources')), link('/guide/', L('guide')), externalLink(REPO_URL, L('repo'))]),
  );
  const dataYear = String(copyRaw('_meta.defaults.dataYear') ?? '');
  footer.append(h('div', { class: 'site-footer__inner' },
    groups,
    h('p', {}, copy('global.scopeLine')),
    h('p', {}, copy('global.planningAid')),
    h('p', {}, copy('global.costNote')),
    h('p', {}, copy('global.wageCredit', { dataYear })),
    h('p', {}, copy('global.footer.privacyNote'))));
}

function applyAccount(header: HTMLElement, me: Me | null): void {
  const admin = me?.role === 'super_admin';
  header.querySelectorAll<HTMLElement>('[data-nav="agents"]').forEach((li) => { li.hidden = !admin; });
  document.querySelectorAll<HTMLElement>('[data-tab="agents"]').forEach((li) => { li.hidden = !admin; });
  const actions = header.querySelector<HTMLElement>('[data-shell-actions]');
  if (!actions) return;
  actions.querySelectorAll('[data-shell-account]').forEach((n) => n.remove());
  if (me) {
    const btn = h('button', { class: 'btn btn--sm', type: 'button', 'data-shell-account': '', 'aria-haspopup': 'dialog' }, copy('global.nav.headerLinks.account'));
    btn.addEventListener('click', () => openAccount(me));
    actions.append(btn);
  } else if (location.pathname.replace(/\/$/, '') !== '/signin') {
    actions.append(h('a', { class: 'btn btn--sm btn--primary', href: signInHref(), 'data-shell-account': '' }, copy('global.nav.headerLinks.signIn')));
  }
}

function openMenu(): void {
  const items = [
    ['/how-it-works/', copy('global.nav.headerLinks.howItWorks')],
    ['/resources/', copy('global.nav.headerLinks.resources')],
    ['/guide/', copy('global.nav.headerLinks.guide')],
    ['/crew/', copy('global.nav.headerLinks.crew')],
  ] as const;
  const install = h('button', { class: 'btn', type: 'button', 'data-install-button': '', hidden: true }, copy('install.btn.install'));
  const body = h('div', { class: 'stack' },
    h('ul', { class: 'stack stack--sm' }, ...items.map(([href, label]) => h('li', {}, link(href, label)))),
    install,
    h('p', { class: 'muted small' }, copy('global.scopeLine')));
  const dlg = openSheet({ title: copy('global.nav.menuTitle'), body, closeLabel: copy('global.btn.close') });
  // pwa.ts shows [data-install-button] when installing is possible; refresh once so the new button gets its state.
  (window as unknown as { lumenPwa?: { onInstallStateChange(fn: (s: string) => void): void } }).lumenPwa?.onInstallStateChange((s) => { install.hidden = s === 'hidden'; });
  install.addEventListener('click', () => dlg.close());
}

function openAccount(me: Me): void {
  const out = h('button', { class: 'btn', type: 'button' }, copy('global.btn.signOut'));
  const body = h('div', { class: 'stack' }, h('p', {}, copy('global.nav.signedInAs', { email: me.email ?? '' })), out);
  const dlg = openSheet({ title: copy('global.nav.accountTitle'), body });
  out.addEventListener('click', async () => {
    out.setAttribute('aria-busy', 'true');
    try { const { signOut } = await import('../auth'); await signOut(); } catch { /* still clear the local session below */ }
    try { Object.keys(localStorage).filter((k) => /^sb-.*-auth-token/.test(k)).forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
    dlg.close();
    location.assign('/signin/?signedout=1');
  });
}
