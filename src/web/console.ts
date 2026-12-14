/*
 * Agents page (/console/): owner only (D-40). List every build agent, chat with one (streamed), review a
 * server-rendered diff when the agent proposes a change, then Approve (commit to main, D-12) or Reject.
 *
 * Safety rules kept here:
 *  - Every string from the server or the model goes in through textContent / text nodes (lib/console/dom.ts has
 *    no innerHTML). The diff is rendered by lib/console/diff.ts the same way.
 *  - Every /api/console call uses authFetch (Bearer token). No token ever goes in a URL or storage by this code.
 *  - sessionStorage keeps only plain chat turns (Wren 8.5: chat text survives a re-sign-in); never tokens.
 *  - The page only shows; the server re-checks super_admin, the 15-minute sign-in and the proposal hash.
 * UI words come from site/content/copy.json through lib/shell.ts copy().
 */
import { getSession, signInUrl } from './auth';
import { loadCopy, mountShell } from './lib/shell';
import { announce, append, banner, byId, clear, focusSoon, h, setChildren, textBlocks, type Child } from './lib/console/dom';
import { t } from './lib/console/text';
import {
  ApiError, approve, getAgents, getProposal, reject, startChat,
  type ChatEvent, type Limits, type ProposalView, type PublicAgent,
} from './lib/console/api';
import { mapError, type Mapped } from './lib/console/errors';
import { readSse } from './lib/console/sse';
import { renderDiff } from './lib/console/diff';

const DEFAULT_LIMITS: Limits = { maxMessageChars: 8_000, maxUserTurns: 20, maxTotalChars: 60_000 };
// The server ends its Claude call by 24 s and closes the stream by about 27 s, inside Netlify's 30 s limit (D-49).
// This only guards a hung connection.
const STREAM_TIMEOUT_MS = 35_000;
const STORE_KEY = 'lumenai.console.chat.v1';

type Turn = { role: 'user' | 'assistant'; content: string };

let agents: PublicAgent[] = [];
let limits: Limits = DEFAULT_LIMITS;
const proposals = new Map<string, ProposalView>();

const els = {
  title: () => byId('page-title'),
  lead: () => byId('page-lead'),
  alerts: () => byId('console-alerts'),
  state: () => byId('console-state'),
  list: () => byId('view-list'),
  chat: () => byId('view-chat'),
  review: () => byId('view-review'),
  status: () => byId('console-status'),
};

// ---------------------------------------------------------------- small helpers

function setTitle(text: string): void {
  els.title().textContent = text;
  document.title = t('global.titleFormat', { title: text });
}

function showOnly(which: 'state' | 'list' | 'chat' | 'review'): void {
  els.state().hidden = which !== 'state';
  els.list().hidden = which !== 'list';
  els.chat().hidden = which !== 'chat';
  els.review().hidden = which !== 'review';
  els.lead().hidden = which !== 'list';
}

function navigate(url: string, replace = false): void {
  if (replace) history.replaceState(null, '', url); else history.pushState(null, '', url);
  void route(true);
}

const agentUrl = (name: string) => `/console/?agent=${encodeURIComponent(name)}`;
const proposalUrl = (id: string) => `/console/?proposal=${encodeURIComponent(id)}`;
const reauthUrl = (next: string) => `/signin/?next=${encodeURIComponent(next)}&reauth=1`;
const signInAgainUrl = (next: string) => `/signin/?next=${encodeURIComponent(next)}`;

function linkButton(href: string, label: string, cls = 'btn'): HTMLAnchorElement {
  return h('a', { class: cls, href }, label);
}

function button(label: string, cls = 'btn', type: 'button' | 'submit' = 'button'): HTMLButtonElement {
  return h('button', { class: cls, type }, label);
}

function setBusy(btn: HTMLButtonElement, busy: boolean): void {
  if (busy) btn.setAttribute('aria-busy', 'true'); else btn.removeAttribute('aria-busy');
}

// ---------------------------------------------------------------- states

type StateKind = 'signedOut' | 'forbidden' | 'disabled' | 'loadFailed';

function showState(kind: StateKind): void {
  showOnly('state');
  setTitle(t('console.pageTitle'));
  clear(els.alerts());
  const box = els.state();
  let title = ''; let body = ''; let action: HTMLElement | null = null; let error = false;
  if (kind === 'signedOut') {
    title = t('console.signedOut.title'); body = t('console.signedOut.body');
    action = linkButton(signInUrl('/console/'), t('console.btn.signIn'), 'btn btn--primary');
  } else if (kind === 'forbidden') {
    title = t('console.forbidden.title'); body = t('console.forbidden.body');
    action = linkButton('/sample/', t('console.btn.goHome'), 'btn btn--primary');
  } else if (kind === 'disabled') {
    title = t('console.disabled.title'); body = t('console.disabled.body');
    action = linkButton('/sample/', t('console.btn.goHome'), 'btn btn--primary');
  } else {
    error = true; title = t('console.list.loadFailed'); body = '';
    const retry = button(t('global.btn.tryAgain'), 'btn btn--primary');
    retry.addEventListener('click', () => { void boot(); });
    action = retry;
  }
  box.className = error ? 'state state--error' : 'state';
  setChildren(box,
    h('span', { class: 'state__icon', 'aria-hidden': 'true' }, h('span', { class: 'icon icon--alert' })),
    h('h2', { class: 'state__title' }, title),
    body ? h('p', { class: 'state__text' }, body) : null,
    action,
  );
}

/** A mapped API error that isn't a plain message: sign in, forbidden, disabled, timeout. Returns true if handled. */
function handleFatal(m: Mapped): boolean {
  if (m.kind === 'signed-out') { showState('signedOut'); location.replace(signInUrl(location.pathname + location.search)); return true; }
  if (m.kind === 'forbidden') { showState('forbidden'); return true; }
  if (m.kind === 'disabled') { showState('disabled'); return true; }
  if (m.kind === 'session-timeout') { showTimeoutBanner(); return true; }
  return false;
}

function showTimeoutBanner(): void {
  const next = location.pathname + location.search;
  const go = linkButton(signInAgainUrl(next), t('console.btn.signInAgain'), 'btn btn--sm');
  setChildren(els.alerts(), banner('warn', 'alert',
    h('strong', {}, t('console.review.idle.title')), ' ', t('console.review.idle.body'), ' ', go));
  announce(els.status(), t('console.review.idle.title'));
}

// ---------------------------------------------------------------- list

function counts(a: PublicAgent): { docs: number; examples: number } {
  const files = a.knowledge?.files ?? [];
  return { docs: files.filter((f) => f.kind === 'doc').length, examples: files.filter((f) => f.kind === 'example').length };
}

function renderList(): void {
  setTitle(t('console.list.title'));
  els.lead().textContent = t('console.intro');
  const grid = h('div', { class: 'grid grid--2' });
  for (const a of agents) {
    const c = counts(a);
    const link = h('a', { class: 'btn', href: agentUrl(a.name) }, t('console.list.open', { name: a.displayName }));
    link.addEventListener('click', (ev) => {
      if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      ev.preventDefault();
      navigate(agentUrl(a.name));
    });
    grid.appendChild(h('article', { class: 'card agent-card', 'aria-labelledby': `agent-${a.name}` },
      h('div', { class: 'agent-card__head' },
        h('span', { class: 'avatar', 'aria-hidden': 'true' }, a.displayName.charAt(0).toUpperCase()),
        h('div', {},
          h('h2', { class: 'card__title', id: `agent-${a.name}` }, a.displayName),
          h('p', { class: 'muted small' }, a.title)),
      ),
      h('div', { class: 'agent-card__meta' }, h('span', { class: 'chip chip--mono' }, t('console.list.model', { model: a.model ?? a.modelAlias }))),
      h('p', {}, h('span', { class: 'eyebrow' }, t('console.list.personalityLabel')), h('br'), a.personality),
      h('details', { class: 'disclosure' },
        h('summary', {}, t('console.list.knowledge', { docs: c.docs, examples: c.examples })),
        h('div', { class: 'disclosure__body' }, h('p', { class: 'small muted' }, t('console.list.knowledgeFolder', { path: a.knowledge?.folder ?? '' })))),
      link,
    ));
  }
  setChildren(els.list(), h('p', { class: 'muted' }, t('console.list.count', { n: agents.length })), grid);
}

function leaveChat(): void {
  if (!chatCtx) return;
  chatCtx.ctrl?.abort();
  saveChat();
  chatCtx = null;
}

function showList(): void {
  leaveChat();
  showOnly('list');
  renderList();
}

// ---------------------------------------------------------------- chat

interface ChatCtx {
  agent: PublicAgent;
  turns: Turn[];
  busy: boolean;
  ctrl: AbortController | null;
  list: HTMLUListElement;
  alerts: HTMLElement;
  textarea: HTMLTextAreaElement;
  send: HTMLButtonElement;
  counter: HTMLElement;
}
let chatCtx: ChatCtx | null = null;

function saveChat(draft?: string): void {
  try {
    if (!chatCtx) return;
    sessionStorage.setItem(STORE_KEY, JSON.stringify({ agent: chatCtx.agent.name, turns: chatCtx.turns, draft: draft ?? chatCtx.textarea.value }));
  } catch { /* storage unavailable: chat still works */ }
}

function loadSaved(agent: string): { turns: Turn[]; draft: string } | null {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { agent?: unknown; turns?: unknown; draft?: unknown };
    if (v.agent !== agent || !Array.isArray(v.turns)) return null;
    const turns: Turn[] = [];
    for (const x of v.turns as { role?: unknown; content?: unknown }[]) {
      if ((x.role === 'user' || x.role === 'assistant') && typeof x.content === 'string') turns.push({ role: x.role, content: x.content });
    }
    let draft = typeof v.draft === 'string' ? v.draft : '';
    // A stream cut off by leaving the page leaves the owner's turn unanswered: hand it back as a draft.
    if (turns.length && turns[turns.length - 1]?.role === 'user') { const lost = turns.pop(); if (lost && !draft) draft = lost.content; }
    return { turns, draft };
  } catch { return null; }
}

const userTurns = (c: ChatCtx) => c.turns.filter((x) => x.role === 'user').length;
const totalChars = (c: ChatCtx) => c.turns.reduce((n, x) => n + x.content.length, 0);

function updateComposer(c: ChatCtx): void {
  const n = userTurns(c);
  c.counter.textContent = t('console.chat.turns', { n });
  const atTurnLimit = n >= limits.maxUserTurns;
  const atSizeLimit = totalChars(c) >= limits.maxTotalChars;
  const locked = atTurnLimit || atSizeLimit;
  c.textarea.disabled = locked;
  if (locked) {
    c.send.setAttribute('aria-disabled', 'true');
    setChildren(c.alerts, banner('warn', 'status', atTurnLimit ? t('console.chat.turnLimit') : t('console.chat.sizeLimit')));
  } else if (!c.busy) {
    c.send.removeAttribute('aria-disabled');
  }
}

function agentBubble(c: ChatCtx, content: string | null): HTMLLIElement {
  const li = h('li', { class: 'bubble bubble--agent' }, h('p', { class: 'bubble__meta' }, c.agent.displayName));
  if (content === null) {
    li.appendChild(h('span', { class: 'typing', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')));
    li.appendChild(h('span', { class: 'sr-only' }, t('console.chat.thinking', { name: c.agent.displayName })));
  } else {
    append(li, textBlocks(content));
  }
  c.list.appendChild(li);
  return li;
}

function userBubble(c: ChatCtx, content: string): void {
  const li = h('li', { class: 'bubble bubble--user' });
  append(li, textBlocks(content));
  c.list.appendChild(li);
}

function setBubbleText(li: HTMLElement, c: ChatCtx, text: string): void {
  // keep the meta line, replace the rest
  while (li.childNodes.length > 1) li.removeChild(li.lastChild as ChildNode);
  append(li, textBlocks(text));
}

const proposalTitle = (p: ProposalView) => {
  const first = (p.summary.split('\n')[0] ?? '').trim();
  return first.length > 90 ? `${first.slice(0, 89)}…` : first;
};
const actionLabel = (a: string) => (a === 'create' ? t('console.review.actions.create') : t('console.review.actions.update'));

function proposalCard(c: ChatCtx, p: ProposalView): HTMLLIElement {
  const id = `proposal-${p.id}`;
  const review = linkButton(proposalUrl(p.id), t('console.btn.reviewChange'), 'btn btn--primary');
  review.addEventListener('click', (ev) => {
    if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    ev.preventDefault();
    saveChat();
    navigate(proposalUrl(p.id));
  });
  const files = h('ul', { class: 'list-plain stack stack--sm', role: 'list' });
  for (const f of p.files) {
    files.appendChild(h('li', {}, h('span', { class: 'chip' }, actionLabel(f.action)), ' ', h('code', {}, f.path)));
  }
  return h('li', {}, h('article', { class: 'card proposal', 'aria-labelledby': id },
    h('h2', { class: 'card__title', id }, t('console.chat.proposalReady', { name: c.agent.displayName, title: proposalTitle(p) })),
    files,
    h('div', { class: 'proposal__actions' }, review),
  ));
}

function chatAlert(c: ChatCtx, text: string, kind: 'warn' | 'error' = 'error'): void {
  setChildren(c.alerts, banner(kind, 'alert', text));
}

function showChat(name: string): void {
  const agent = agents.find((a) => a.name === name);
  if (!agent) { navigate('/console/', true); return; }
  showOnly('chat');
  setTitle(t('console.chat.titleFormat', { name: agent.displayName }));
  if (chatCtx && chatCtx.agent.name === name) { updateComposer(chatCtx); return; }
  leaveChat();

  const list = h('ul', { class: 'chat__list' });
  const log = h('div', { role: 'log', 'aria-live': 'off', 'aria-label': t('console.chat.titleFormat', { name: agent.displayName }) }, list);
  const alerts = h('div', { class: 'stack stack--sm' });
  const counter = h('p', { class: 'field__count', id: 'chat-counter' });
  const textarea = h('textarea', {
    class: 'textarea', id: 'chat-input', name: 'message', rows: 1, autocomplete: 'off',
    placeholder: t('console.chat.placeholder', { name: agent.displayName }), 'aria-describedby': 'chat-hint chat-counter',
  });
  const send = button(t('console.btn.send'), 'btn btn--primary', 'submit');
  const all = linkButton('/console/', t('console.btn.backToList'), 'btn btn--quiet btn--flush');
  all.addEventListener('click', (ev) => { if (ev.button === 0 && !ev.metaKey && !ev.ctrlKey) { ev.preventDefault(); navigate('/console/'); } });
  const fresh = button(t('console.btn.newChat'), 'btn btn--quiet btn--flush');
  const form = h('form', { class: 'chat__composer', novalidate: true },
    h('label', { class: 'sr-only', for: 'chat-input' }, t('console.chat.label')), textarea, send);

  const c: ChatCtx = { agent, turns: [], busy: false, ctrl: null, list, alerts, textarea, send, counter };
  chatCtx = c;
  setChildren(els.chat(),
    h('div', { class: 'cluster cluster--between' }, all, h('span', { class: 'chip chip--mono' }, t('console.list.model', { model: agent.model ?? agent.modelAlias })), fresh),
    h('p', { class: 'muted small', id: 'chat-hint' }, t('console.chat.hint')),
    log, alerts, form, counter);

  const saved = loadSaved(name);
  if (saved) {
    c.turns = saved.turns;
    for (const x of c.turns) { if (x.role === 'user') userBubble(c, x.content); else agentBubble(c, x.content); }
    textarea.value = saved.draft;
  }
  updateComposer(c);
  // Two lines tall so the placeholder isn't clipped; grows with the text up to about 7 lines (CSSOM, so CSP-safe).
  const fit = () => {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.max(64, Math.min(textarea.scrollHeight + 2, 176))}px`;
  };
  fit();

  form.addEventListener('submit', (ev) => { ev.preventDefault(); void sendMessage(c); });
  textarea.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); form.requestSubmit(); } });
  textarea.addEventListener('input', () => {
    fit();
    saveChat();
  });
  fresh.addEventListener('click', () => {
    c.ctrl?.abort();
    c.turns = []; c.busy = false;
    clear(c.list); clear(c.alerts);
    c.textarea.value = ''; c.textarea.disabled = false; c.send.removeAttribute('aria-disabled'); setBusy(c.send, false);
    saveChat('');
    updateComposer(c);
    announce(els.status(), t('console.btn.newChat'));
    c.textarea.focus();
  });
}

async function sendMessage(c: ChatCtx): Promise<void> {
  if (c.busy) return;
  const text = c.textarea.value.trim();
  if (!text) { c.textarea.focus(); return; }
  clear(c.alerts);
  if (text.length > limits.maxMessageChars) { chatAlert(c, t('console.chat.tooLong')); c.textarea.focus(); return; }
  if (userTurns(c) >= limits.maxUserTurns) { updateComposer(c); return; }
  if (totalChars(c) + text.length > limits.maxTotalChars) { chatAlert(c, t('console.chat.sizeLimit'), 'warn'); return; }

  const name = c.agent.displayName;
  c.turns.push({ role: 'user', content: text });
  userBubble(c, text);
  c.textarea.value = '';
  c.textarea.style.height = '64px';
  c.busy = true;
  c.send.setAttribute('aria-disabled', 'true'); setBusy(c.send, true);
  c.list.parentElement?.setAttribute('aria-busy', 'true');
  updateComposer(c);
  saveChat('');
  announce(els.status(), t('console.chat.thinking', { name }));

  const bubble = agentBubble(c, null);
  bubble.scrollIntoView({ block: 'nearest' });
  const ctrl = new AbortController();
  c.ctrl = ctrl;
  const timer = window.setTimeout(() => ctrl.abort(), STREAM_TIMEOUT_MS);

  let reply = '';
  let note = '';                 // one-line text kept in history when the agent proposed something
  let finished = false;
  let failedMessage: string | null = null;
  let truncated = false;
  let scheduled = false;
  const paint = () => {
    scheduled = false;
    setBubbleText(bubble, c, reply);
  };
  let firstText = true;

  try {
    const res = await startChat(c.agent.name, c.turns, ctrl.signal);
    for await (const ev of readSse<ChatEvent>(res.body as ReadableStream<Uint8Array>, ctrl.signal)) {
      if (ev.type === 'text' && typeof ev.text === 'string') {
        if (firstText) { firstText = false; announce(els.status(), t('console.chat.streaming', { name })); }
        reply += ev.text;
        if (!scheduled) { scheduled = true; window.requestAnimationFrame(paint); }
      } else if (ev.type === 'proposal' && ev.proposal) {
        proposals.set(ev.proposal.id, ev.proposal);
        note = t('console.chat.proposalReady', { name, title: proposalTitle(ev.proposal) });
        c.list.appendChild(proposalCard(c, ev.proposal));
      } else if (ev.type === 'proposal_rejected') {
        const reasons = (Array.isArray(ev.problems) ? ev.problems : []).map(String).join('; ');
        note = t('console.chat.proposalRejected', { reasons });
        setChildren(c.alerts, banner('warn', 'alert', note));
      } else if (ev.type === 'notice') {
        if (ev.code === 'refusal') chatAlert(c, t('console.chat.refusal'), 'warn');
        else if (ev.code === 'truncated' || ev.code === 'max_tokens') { truncated = true; chatAlert(c, t('console.chat.truncated'), 'warn'); }
        else if (ev.code === 'proposals_unavailable') chatAlert(c, t('console.notices.proposalsUnavailable'), 'warn');
        else if (ev.code === 'one_proposal_per_reply') chatAlert(c, t('console.notices.oneProposalPerReply'), 'warn');
      } else if (ev.type === 'error') {
        failedMessage = ev.code === 'busy' ? t('apiErrors.unavailable')
          : ev.code === 'chat_timeout' ? t('console.chat.tooSlow')
          : ev.code === 'proposal_failed' ? t('console.errors.proposalFailed') : t('console.chat.failed');
      } else if (ev.type === 'done') {
        finished = true;
      }
    }
    // The stream ended with no done event: the platform ended the function at its time limit, or the connection dropped.
    if (!finished && !failedMessage && !truncated) failedMessage = navigator.onLine === false ? t('apiErrors.offline') : t('console.chat.tooSlow');
  } catch (e) {
    if (e instanceof ApiError) {
      const m = mapError(e, 'chat');
      if (handleFatal(m)) { /* page changed state */ } else failedMessage = m.message;
    } else if ((e as Error)?.name === 'AbortError') {
      if (chatCtx !== c) { window.clearTimeout(timer); return; } // left the chat or started a new one
      failedMessage = navigator.onLine === false ? t('apiErrors.offline') : t('console.chat.tooSlow'); // our STREAM_TIMEOUT_MS
    } else {
      failedMessage = t('apiErrors.network');
    }
  } finally {
    window.clearTimeout(timer);
  }

  if (chatCtx !== c) return;
  paint();
  c.ctrl = null; c.busy = false;
  setBusy(c.send, false); c.list.parentElement?.removeAttribute('aria-busy');
  if (failedMessage) chatAlert(c, failedMessage);

  const body = [reply.trim(), note].filter(Boolean).join('\n\n');
  if (body) {
    c.turns.push({ role: 'assistant', content: body });
  } else {
    // Nothing usable came back: drop the owner's turn from history so turns still alternate, and give the text back.
    c.turns.pop();
    bubble.remove();
    const last = c.list.lastElementChild;
    if (last?.classList.contains('bubble--user')) last.remove();
    c.textarea.value = text;
  }
  updateComposer(c);
  saveChat();
  if (reply.trim() && !failedMessage) announce(els.status(), reply.trim().slice(0, 400));
  else if (failedMessage) announce(els.status(), failedMessage);
  c.textarea.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- review

function highlightText(kind: string): string {
  switch (kind) {
    case 'script_tag': return t('console.review.warnings.script');
    case 'external_url': case 'new_external_host': return t('console.review.warnings.externalUrl');
    case 'fetch_call': return t('console.review.warnings.fetch');
    case 'service_worker_register': return t('console.review.warnings.serviceWorker', undefined);
    case 'inline_handler': return t('console.review.warnings.inlineHandler', undefined);
    case 'html_injection_sink': return t('console.review.warnings.htmlSink', undefined);
    case 'dynamic_code': return t('console.review.warnings.dynamicCode', undefined);
    case 'import_attributes': return t('console.review.warnings.importAttributes', undefined, 'Imports a file in a special way (import attributes)');
    case 'iframe': return t('console.review.warnings.iframe', undefined);
    case 'agent_instructions': return t('console.review.warnings.agentInstructions', undefined);
    default: return t('console.review.warnings.other', undefined);
  }
}

const shortSha = (sha: string) => sha.slice(0, 7);
const safeCommitUrl = (u: unknown): string | null => (typeof u === 'string' && /^https:\/\/github\.com\//.test(u) ? u : null);

function statusFor(p: ProposalView): { text: string; link?: string; sha?: string; done: boolean } | null {
  if (p.status === 'pending') return null;
  if (p.status === 'committed') {
    const sha = p.commitSha ? shortSha(p.commitSha) : '';
    const text = p.deploys ? t('console.review.committed', { sha })
      : t('console.review.committedNoDeploy', { sha });
    const link = safeCommitUrl(p.commitUrl);
    return { text, ...(link ? { link } : {}), sha, done: true };
  }
  if (p.status === 'rejected') return { text: t('console.review.rejected'), done: true };
  if (p.status === 'expired') return { text: t('console.review.expired'), done: true };
  if (p.status === 'stale') return { text: t('console.review.stale'), done: true };
  return { text: t('console.review.alreadyDone'), done: true };
}

function renderReview(p: ProposalView): void {
  setTitle(t('console.review.title'));
  const statusLine = h('div', { class: 'stack stack--sm', id: 'review-status', role: 'status', tabindex: -1 });
  const approveLabel = p.deploys ? t('console.btn.approve') : t('console.btn.approveNoDeploy');
  const approveBtn = button(approveLabel, 'btn btn--primary');
  const rejectBtn = button(t('console.btn.reject'), 'btn');
  const actions = h('div', { class: 'proposal__actions' }, rejectBtn, approveBtn);
  const alertBox = h('div', { class: 'stack stack--sm', role: 'alert' });

  const back = button(t('console.btn.backToChat'), 'btn btn--quiet btn--flush');
  back.addEventListener('click', () => {
    const known = agents.some((a) => a.name === p.agentName);
    navigate(known ? agentUrl(p.agentName) : '/console/');
  });

  const fileList = h('ul', { class: 'list-plain stack stack--sm', role: 'list' });
  for (const f of p.files) {
    fileList.appendChild(h('li', { class: 'cluster' },
      h('span', { class: 'chip' }, actionLabel(f.action)), h('code', {}, f.path),
      h('span', { class: 'muted small num' }, `+${f.added} −${f.removed}`)));
  }

  const warn = h('section', { class: 'stack stack--sm', 'aria-labelledby': 'warn-title' });
  if (p.highlights.length) {
    const ul = h('ul', { class: 'stack stack--sm' });
    for (const hl of p.highlights) {
      ul.appendChild(h('li', {},
        h('strong', {}, highlightText(hl.kind)), ' ',
        h('code', { class: 'small' }, hl.line ? `${hl.path}:${hl.line}` : hl.path),
        hl.kind === 'agent_instructions' ? null : h('br'),
        hl.kind === 'agent_instructions' ? null : h('code', { class: 'small muted' }, hl.excerpt)));
    }
    append(warn, [h('h2', { id: 'warn-title' }, t('console.review.warnTitle')), ul]);
  }

  const kids: Child[] = [
    h('div', { class: 'cluster' }, back),
    h('section', { class: 'stack stack--sm', 'aria-labelledby': 'why-title' },
      h('h2', { id: 'why-title' }, t('console.review.rationale')), ...textBlocks(p.summary)),
    h('section', { class: 'stack stack--sm', 'aria-labelledby': 'files-title' }, h('h2', { id: 'files-title' }, t('console.review.filesTitle')), fileList),
    ...p.files.map((f) => renderDiff(f)),
    p.highlights.length ? warn : null,
    h('p', { class: 'small muted' }, t('console.review.deployNote')),
    h('p', { class: 'small muted' }, t('console.review.creditNote')),
    p.deploys ? null : banner('info', 'note', p.deployNote),
    alertBox, statusLine, actions,
  ];
  setChildren(els.review(), ...kids);

  const lockActions = () => { actions.hidden = true; };
  const st = statusFor(p);
  if (st) {
    showResult(statusLine, st.text, st.link, st.sha);
    lockActions();
  }

  const dlg = byId<HTMLDialogElement>('approve-dialog');
  approveBtn.addEventListener('click', () => {
    byId('approve-title').textContent = p.deploys ? t('console.review.approveSheet.title') : t('console.review.approveSheet.titleNoDeploy');
    byId('approve-body').textContent = p.deploys
      ? t('console.review.approveSheet.message', { n: p.files.length })
      : t('console.review.approveSheet.messageNoDeploy', { n: p.files.length });
    byId('approve-cancel').textContent = t('console.btn.cancel');
    byId('approve-confirm').textContent = approveLabel;
    dlg.showModal();
  });
  byId('approve-cancel').onclick = () => dlg.close('cancel');
  byId('approve-confirm').onclick = () => { dlg.close('confirm'); void doApprove(); };

  async function doApprove(): Promise<void> {
    clear(alertBox);
    setBusy(approveBtn, true); approveBtn.setAttribute('aria-disabled', 'true'); rejectBtn.setAttribute('aria-disabled', 'true');
    try {
      const r = await approve(p.id, p.contentHash);
      p.status = 'committed';
      const link = safeCommitUrl(r.commitUrl);
      const sha = shortSha(String(r.commitSha));
      const text = r.deploy.expected ? t('console.review.committed', { sha })
        : t('console.review.committedNoDeploy', { sha });
      showResult(statusLine, text, link, sha, r.deploy.expected ? null : r.deploy.note);
      lockActions();
      statusLine.focus();
    } catch (e) {
      const m = mapError(e, 'approve');
      if (m.kind === 'reauth') { openReauth(p.id); }
      else if (!handleFatal(m)) {
        setChildren(alertBox, banner('error', 'alert', m.message));
        if (e instanceof ApiError && ['stale', 'expired', 'not_pending', 'policy_rejected'].includes(e.code)) lockActions();
        alertBox.scrollIntoView({ block: 'nearest' });
      }
    } finally {
      setBusy(approveBtn, false); approveBtn.removeAttribute('aria-disabled'); rejectBtn.removeAttribute('aria-disabled');
    }
  }

  rejectBtn.addEventListener('click', async () => {
    clear(alertBox);
    rejectBtn.setAttribute('aria-disabled', 'true'); setBusy(rejectBtn, true);
    try {
      await reject(p.id);
      p.status = 'rejected';
      showResult(statusLine, t('console.review.rejected'));
      lockActions();
      statusLine.focus();
    } catch (e) {
      const m = mapError(e, 'reject');
      if (!handleFatal(m)) setChildren(alertBox, banner('error', 'alert', m.message));
    } finally {
      rejectBtn.removeAttribute('aria-disabled'); setBusy(rejectBtn, false);
    }
  });
}

function showResult(box: HTMLElement, text: string, link?: string | null, sha?: string, extra?: string | null): void {
  setChildren(box,
    h('p', {}, text),
    link && sha ? h('p', {}, h('a', { href: link, rel: 'noopener noreferrer' }, t('console.review.commitLink', { sha }))) : null,
    extra ? banner('info', 'note', extra) : null);
}

function openReauth(proposalId: string): void {
  const dlg = byId<HTMLDialogElement>('reauth-dialog');
  byId('reauth-title').textContent = t('console.review.reauth.title');
  byId('reauth-body').textContent = t('console.review.reauth.body');
  byId('reauth-cancel').textContent = t('console.btn.cancel');
  byId('reauth-confirm').textContent = t('console.btn.signInAgain');
  byId('reauth-cancel').onclick = () => dlg.close('cancel');
  byId('reauth-confirm').onclick = () => { location.assign(reauthUrl(proposalUrl(proposalId))); };
  dlg.showModal();
}

async function showReview(id: string): Promise<void> {
  showOnly('review');
  setTitle(t('console.review.title'));
  setChildren(els.review(), h('span', { class: 'skeleton skeleton--block', 'aria-hidden': 'true' }));
  els.review().setAttribute('aria-busy', 'true');
  let p = proposals.get(id);
  try {
    // Always re-read: the status may have changed, and the server holds the diff that Approve will commit.
    p = await getProposal(id);
    proposals.set(id, p);
  } catch (e) {
    els.review().removeAttribute('aria-busy');
    const m = mapError(e, 'proposal');
    if (handleFatal(m)) return;
    setChildren(els.review(), banner('error', 'alert', m.message), h('div', { class: 'cluster' }, linkButton('/console/', t('console.btn.backToList'))));
    return;
  }
  els.review().removeAttribute('aria-busy');
  renderReview(p);
}

// ---------------------------------------------------------------- routing and boot

async function route(focus: boolean): Promise<void> {
  const q = new URLSearchParams(location.search);
  const proposal = q.get('proposal');
  const agent = q.get('agent');
  if (proposal && /^[0-9a-f-]{36}$/i.test(proposal)) await showReview(proposal);
  else if (agent) showChat(agent);
  else showList();
  if (focus) focusSoon(els.title());
}

async function boot(): Promise<void> {
  clear(els.alerts());
  const session = await getSession();
  if (!session) {
    showState('signedOut');
    location.replace(signInUrl(location.pathname + location.search));
    return;
  }
  try {
    const r = await getAgents();
    agents = r.manifest.agents;
    limits = { ...DEFAULT_LIMITS, ...(r.limits ?? {}) };
  } catch (e) {
    const m = mapError(e, 'load');
    if (handleFatal(m)) return;
    showState('loadFailed');
    return;
  }
  await route(false);
}

async function main(): Promise<void> {
  await loadCopy();
  await mountShell({ page: 'console' });
  setTitle(t('console.pageTitle'));
  window.addEventListener('popstate', () => { if (agents.length) void route(true); });
  window.addEventListener('pagehide', () => { saveChat(); chatCtx?.ctrl?.abort(); });
  await boot();
}

void main();
