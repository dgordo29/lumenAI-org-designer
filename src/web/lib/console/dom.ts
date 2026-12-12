// Tiny DOM builder for the Agents and sign-in pages. Everything it creates is text nodes and attributes:
// there is no innerHTML anywhere (model text and server text are untrusted), and event-handler and style
// attributes are refused so the CSP (no inline script or style) can't be tripped by accident.
export type Child = Node | string | number | null | undefined | false;
export type Attrs = Record<string, string | number | boolean | null | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (/^on/i.test(k) || k === 'style' || k === 'srcdoc' || k === 'innerHTML') throw new Error(`h(): attribute "${k}" is not allowed`);
    node.setAttribute(k === 'class' ? 'class' : k, v === true ? '' : String(v));
  }
  append(node, kids);
  return node;
}

export function append(parent: Node, kids: Child[]): void {
  for (const kid of kids) {
    if (kid === null || kid === undefined || kid === false) continue;
    parent.appendChild(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid);
  }
}

export function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function setChildren(node: Node, ...kids: Child[]): void {
  clear(node);
  append(node, kids);
}

/** Plain text with its line structure kept: blank lines split paragraphs, single newlines become <br>. Text nodes only. */
export function textBlocks(text: string): HTMLParagraphElement[] {
  return text.replace(/\r\n?/g, '\n').split(/\n{2,}/).filter((p) => p.trim() !== '').map((para) => {
    const p = document.createElement('p');
    para.split('\n').forEach((line, i) => {
      if (i > 0) p.appendChild(document.createElement('br'));
      p.appendChild(document.createTextNode(line));
    });
    return p;
  });
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`missing #${id}`);
  return e as T;
}

/** Re-announce in a polite status region (clears first so repeating the same sentence is still read). */
export function announce(region: HTMLElement, message: string): void {
  region.textContent = '';
  window.setTimeout(() => { region.textContent = message; }, 40);
}

export function focusSoon(el: HTMLElement | null | undefined): void {
  if (!el) return;
  window.requestAnimationFrame(() => el.focus({ preventScroll: false }));
}

export function banner(kind: 'info' | 'warn' | 'error' | 'success', role: 'alert' | 'status' | 'note', ...body: Child[]): HTMLDivElement {
  const cls = kind === 'info' ? 'banner' : `banner banner--${kind}`;
  return h('div', { class: cls, role }, h('div', { class: 'banner__body' }, ...body));
}
