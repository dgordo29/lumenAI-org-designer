// Tiny DOM helpers. Everything goes through createElement/textContent: model and API text is never parsed as HTML.
export type Child = Node | string | number | null | undefined | false;
export type Attrs = Record<string, string | number | boolean | null | undefined>;

/** h('a', {class: 'btn', href: '/x'}, 'Text', childNode). Strings become text nodes, never HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = String(v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  append(node, ...children);
  return node;
}

export function append(parent: Node, ...children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    parent.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
}

export function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function replace(node: Node, ...children: Child[]): void {
  clear(node);
  append(node, ...children);
}

/** Decorative icon (CSS mask). Always hidden from assistive tech; pair it with words. */
export function icon(name: string, extra = ''): HTMLSpanElement {
  return h('span', { class: `icon icon--${name}${extra ? ` ${extra}` : ''}`, 'aria-hidden': 'true' });
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

let uid = 0;
export const nextId = (prefix: string): string => `${prefix}-${++uid}`;

/** Move focus to an element that may not be focusable by default (headings, banners). */
export function focusEl(el: HTMLElement | null | undefined): void {
  if (!el) return;
  if (!el.hasAttribute('tabindex') && !/^(a|button|input|select|textarea|summary)$/i.test(el.tagName)) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: false });
}

/**
 * Rook W3-13: an external link target from data (report JSON, catalog) is used only if it is an absolute https: URL.
 * Anything else (javascript:, data:, relative paths, http:) returns null and the caller renders plain text.
 */
export function httpsHref(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && u.username === '' && u.password === '' ? u.href : null;
  } catch { return null; }
}
