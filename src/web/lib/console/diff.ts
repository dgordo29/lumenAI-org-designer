// Turns the server-rendered unified diff (a string made by the `diff` package on the server) into DOM using
// Sable's .diff classes. Every line is inserted with a text node: a diff of a file that contains "<script>" shows
// the characters, it never runs them. Added and removed lines carry a "+" / "−" sign and screen-reader text.
import { h } from './dom';
import { t } from './text';

export type DiffRow =
  | { kind: 'hunk'; text: string }
  | { kind: 'ctx' | 'add' | 'del'; no: number; text: string }
  | { kind: 'note'; text: string };

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function parseUnifiedDiff(diff: string): DiffRow[] {
  const lines = diff.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const rows: DiffRow[] = [];
  let inHunk = false;
  let oldNo = 0;
  let newNo = 0;
  for (const line of lines) {
    const m = HUNK.exec(line);
    if (m) { inHunk = true; oldNo = Number(m[1]); newNo = Number(m[2]); rows.push({ kind: 'hunk', text: line }); continue; }
    if (!inHunk) continue; // file headers (---/+++/Index) are shown as the file name instead
    const c = line.charAt(0);
    if (c === '+') rows.push({ kind: 'add', no: newNo++, text: line.slice(1) });
    else if (c === '-') rows.push({ kind: 'del', no: oldNo++, text: line.slice(1) });
    else if (c === '\\') rows.push({ kind: 'note', text: line.slice(1).trim() });
    else { rows.push({ kind: 'ctx', no: newNo, text: line.slice(1) }); oldNo++; newNo++; }
  }
  return rows;
}

export interface DiffFile { path: string; diff: string }

export function renderDiff(file: DiffFile): HTMLElement {
  const label = t('console.review.diffLabel', { path: file.path });
  const body = h('div', { class: 'diff__body', role: 'region', 'aria-label': label, tabindex: 0 });
  for (const r of parseUnifiedDiff(file.diff)) {
    if (r.kind === 'hunk') { body.appendChild(h('div', { class: 'diff__hunk' }, r.text)); continue; }
    if (r.kind === 'note') { body.appendChild(h('div', { class: 'diff__hunk' }, r.text)); continue; }
    const cls = r.kind === 'add' ? 'diff__line diff__line--add' : r.kind === 'del' ? 'diff__line diff__line--del' : 'diff__line';
    const sign = r.kind === 'add' ? '+' : r.kind === 'del' ? '−' : ' ';
    const srPrefix = r.kind === 'add' ? `${t('console.review.added')}: ` : r.kind === 'del' ? `${t('console.review.removed')}: ` : '';
    body.appendChild(h('div', { class: cls },
      h('span', { class: 'diff__no' }, r.no),
      h('span', { class: 'diff__sign', 'aria-hidden': 'true' }, sign),
      h('code', { class: 'diff__code' }, srPrefix ? h('span', { class: 'sr-only' }, srPrefix) : null, r.text),
    ));
  }
  return h('div', { class: 'diff' }, h('div', { class: 'diff__file' }, file.path), body);
}
