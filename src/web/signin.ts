/*
 * Sign-in page (/signin/): sign in, create account, forgot password, set a new password, Continue with Google,
 * sign out, and "sign in again" before Approve (D-40, D-43). Auth calls come from ./auth (Hollis); this file is
 * only the screens. UI words come from site/content/copy.json through lib/shell.ts copy().
 *
 * Query modes: ?mode=signup | ?mode=reset (new-password form from the reset email) | ?confirmed=1 | ?reauth=1
 *              | ?signedout=1 | ?next=<same-site path>. `next` is checked by safeNext() before any redirect.
 * Errors never say whether an account exists. Typed values are kept after an error (WCAG 3.3.7).
 * No tokens are read, shown or stored here.
 */
import {
  continueWithGoogle, getClient, getSession, requestPasswordReset, safeNext, setNewPassword, signInWithPassword, signOut, signUp, MESSAGES,
} from './auth';
import { loadCopy, mountShell } from './lib/shell';
import { announce, banner, byId, clear, focusSoon, h, setChildren, type Child } from './lib/console/dom';
import { t } from './lib/console/text';

const DEFAULT_NEXT = '/diagnose/';
const MIN_PASSWORD = 8; // Supabase decides the real minimum (dashboard setting, doc 08); the server's answer wins.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type View = 'signin' | 'signup' | 'forgot' | 'checkEmail' | 'update' | 'updated' | 'signedIn' | 'signedOut';

// Captured before the auth module cleans the URL after a code exchange or error redirect.
const initialSearch = new URLSearchParams(location.search);
const initialHash = new URLSearchParams(location.hash.replace(/^#/, ''));
const urlError = initialSearch.get('error') ?? initialHash.get('error');
const urlErrorCode = initialSearch.get('error_code') ?? initialHash.get('error_code');

const root = () => byId('signin-root');
const status = () => byId('signin-status');
const next = () => safeNext(initialSearch.get('next'), DEFAULT_NEXT);
const isReauth = () => initialSearch.get('reauth') === '1';

let serviceDown = false;
let sessionEmail: string | null = null;

// ---------------------------------------------------------------- building blocks

interface FieldOpts { id: string; label: string; type: string; autocomplete: string; hint?: string; value?: string; inputmode?: string; spellcheck?: boolean }
interface Field { wrap: HTMLElement; input: HTMLInputElement; setError(msg: string | null): void; extra: HTMLElement }

function field(o: FieldOpts): Field {
  const hintId = `${o.id}-hint`;
  const errId = `${o.id}-err`;
  const input = h('input', {
    class: 'input', id: o.id, name: o.id, type: o.type, autocomplete: o.autocomplete, inputmode: o.inputmode,
    spellcheck: o.spellcheck === false ? 'false' : undefined, autocapitalize: o.type === 'email' ? 'none' : undefined, required: true,
  });
  input.value = o.value ?? '';
  const err = h('p', { class: 'field__error', id: errId, hidden: true });
  const extra = h('div', {});
  const wrap = h('div', { class: 'field' },
    h('label', { class: 'field__label', for: o.id }, o.label),
    o.hint ? h('p', { class: 'field__hint', id: hintId }, o.hint) : null,
    input, extra, err);
  const base = o.hint ? hintId : '';
  input.setAttribute('aria-describedby', base);
  return {
    wrap, input, extra,
    setError(msg) {
      if (msg) {
        err.textContent = msg; err.hidden = false;
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', `${base} ${errId}`.trim());
        wrap.classList.add('field--invalid');
      } else {
        err.textContent = ''; err.hidden = true;
        input.removeAttribute('aria-invalid');
        input.setAttribute('aria-describedby', base);
        wrap.classList.remove('field--invalid');
      }
    },
  };
}

function passwordField(o: Omit<FieldOpts, 'type'>): Field {
  const f = field({ ...o, type: 'password' });
  const toggle = h('button', { class: 'btn btn--quiet btn--flush', type: 'button', 'aria-controls': o.id }, t('signin.fields.password.show'));
  toggle.addEventListener('click', () => {
    const show = f.input.type === 'password';
    f.input.type = show ? 'text' : 'password';
    toggle.textContent = show ? t('signin.fields.password.hide') : t('signin.fields.password.show');
  });
  f.extra.appendChild(toggle);
  return f;
}

function submitButton(label: string): HTMLButtonElement {
  return h('button', { class: 'btn btn--primary btn--block', type: 'submit' }, label);
}

function linkLikeButton(label: string, onClick: () => void, cls = 'btn btn--quiet'): HTMLButtonElement {
  const b = h('button', { class: cls, type: 'button' }, label);
  b.addEventListener('click', onClick);
  return b;
}

function busy(btn: HTMLButtonElement, on: boolean): void {
  if (on) { btn.setAttribute('aria-busy', 'true'); btn.setAttribute('aria-disabled', 'true'); }
  else { btn.removeAttribute('aria-busy'); btn.removeAttribute('aria-disabled'); }
}
const isBusy = (btn: HTMLButtonElement) => btn.getAttribute('aria-busy') === 'true';

function setHeading(title: string): void {
  byId('page-title').textContent = title;
  document.title = t('global.titleFormat', { title });
}

function updateUrl(mode: string | null): void {
  const q = new URLSearchParams(location.search);
  q.delete('mode'); q.delete('confirmed'); q.delete('signedout');
  if (mode) q.set('mode', mode);
  const qs = q.toString();
  history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
}

function banners(): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (serviceDown) out.push(banner('error', 'alert', t('signin.serviceDown')));
  return out;
}

function validEmail(f: Field): boolean {
  const v = f.input.value.trim();
  if (!v) { f.setError(t('signin.fields.email.errorEmpty')); return false; }
  if (!EMAIL_RE.test(v)) { f.setError(t('signin.fields.email.errorFormat')); return false; }
  f.setError(null); return true;
}

// ---------------------------------------------------------------- views

function modeSwitch(active: 'signin' | 'signup'): HTMLElement {
  const mk = (id: 'signin' | 'signup', label: string) => {
    const b = h('button', { type: 'button', 'aria-pressed': active === id ? 'true' : 'false' }, label);
    b.addEventListener('click', () => { if (id !== active) render(id); });
    return b;
  };
  return h('div', { class: 'segmented', role: 'group', 'aria-label': t('signin.modes.label') },
    mk('signin', t('signin.modes.signIn')), mk('signup', t('signin.modes.signUp')));
}

function googleBlock(alertBox: HTMLElement): Child[] {
  const g = h('button', { class: 'btn btn--block', type: 'button' }, t('signin.btn.google'));
  g.addEventListener('click', async () => {
    if (isBusy(g)) return;
    busy(g, true);
    const r = await continueWithGoogle(next());
    if (!r.ok) { busy(g, false); setChildren(alertBox, banner('error', 'alert', t('signin.google.failed'))); }
  });
  return [h('p', { class: 'divider' }, t('signin.or')), g, h('p', { class: 'small muted' }, t('signin.googleNote'))];
}

function renderSignIn(signup: boolean): void {
  const reauth = isReauth();
  setHeading(reauth ? t('signin.titles.reauth') : signup ? t('signin.titles.signUp') : t('signin.titles.signIn'));
  const alertBox = h('div', { class: 'stack stack--sm', role: 'alert' });
  const email = field({ id: 'email', label: t('signin.fields.email.label'), type: 'email', autocomplete: 'email', hint: t('signin.fields.email.hint'), inputmode: 'email', spellcheck: false, value: sessionEmail ?? '' });
  const pw = passwordField({
    id: 'password', label: t('signin.fields.password.label'), autocomplete: signup ? 'new-password' : 'current-password',
    ...(signup ? { hint: t('signin.fields.password.hintNew', { minLength: MIN_PASSWORD }) } : {}),
  });
  const submit = submitButton(signup ? t('signin.btn.signUp') : t('signin.btn.signIn'));
  const form = h('form', { class: 'form', novalidate: true }, email.wrap, pw.wrap, submit);

  // Hint text for sign-in is empty; keep the describedby clean.
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (isBusy(submit)) return;
    clear(alertBox);
    const okEmail = validEmail(email);
    let okPw = true;
    if (!pw.input.value) { pw.setError(t('signin.fields.password.errorEmpty')); okPw = false; }
    else if (signup && pw.input.value.length < MIN_PASSWORD) { pw.setError(t('signin.fields.password.errorShort', { minLength: MIN_PASSWORD })); okPw = false; }
    else pw.setError(null);
    if (!okEmail || !okPw) { (okEmail ? pw.input : email.input).focus(); return; }

    busy(submit, true);
    const creds = { email: email.input.value, password: pw.input.value };
    sessionEmail = creds.email.trim();
    if (signup) {
      const r = await signUp(creds);
      busy(submit, false);
      if (r.ok) { lastSignUp = creds; render('checkEmail'); return; }
      if (r.message === MESSAGES.signUpFailed) setChildren(alertBox, banner('error', 'alert', t('signin.signUpFailed')));
      else { pw.setError(t('signin.fields.password.errorWeak')); pw.input.focus(); }
      return;
    }
    const r = await signInWithPassword(creds, next());
    if (r.ok) { announce(status(), t('signin.btn.continue')); location.assign(r.next ?? next()); return; }
    busy(submit, false);
    setChildren(alertBox, banner('error', 'alert', t('signin.signInFailed')));
  });

  const forgot = signup ? null : linkLikeButton(t('signin.btn.forgot'), () => render('forgot'), 'btn btn--quiet btn--flush');
  const body: Child[] = [
    ...banners(),
    reauth ? banner('warn', 'status', h('strong', {}, t('signin.reauth.title')), ' ', t('signin.reauth.body')) : null,
    !reauth && initialSearch.get('confirmed') === '1' && !signup ? banner('success', 'status', t('signin.confirmed')) : null,
    !reauth ? modeSwitch(signup ? 'signup' : 'signin') : null,
    alertBox,
    form,
    forgot ? h('div', {}, forgot) : null,
    ...(reauth && signup ? [] : googleBlock(alertBox)),
  ];
  // Error redirects from Google (?error=access_denied...) show once, on the sign-in view.
  if (!signup && urlError && !urlErrorCode) {
    setChildren(alertBox, banner('error', 'alert', urlError === 'access_denied' ? t('signin.google.cancelled') : t('signin.google.failed')));
  }
  setChildren(root(), ...body);
}

let lastSignUp: { email: string; password: string } | null = null;

function renderCheckEmail(): void {
  setHeading(t('signin.titles.checkEmail'));
  const alertBox = h('div', { class: 'stack stack--sm', role: 'alert' });
  const again = linkLikeButton(t('signin.btn.resend'), async () => {
    if (!lastSignUp || isBusy(again)) return;
    busy(again, true);
    const r = await signUp(lastSignUp);
    busy(again, false);
    if (r.ok) announce(status(), t('signin.signUpDone.title')); else setChildren(alertBox, banner('error', 'alert', t('signin.network')));
  }, 'btn');
  setChildren(root(),
    ...banners(),
    banner('success', 'status', h('strong', {}, t('signin.signUpDone.title')), ' ', t('signin.signUpDone.body')),
    alertBox,
    h('div', { class: 'cta-row' }, again, linkLikeButton(t('signin.btn.backToSignIn'), () => render('signin'), 'btn btn--quiet')));
}

function renderForgot(): void {
  setHeading(t('signin.titles.reset'));
  const alertBox = h('div', { class: 'stack stack--sm' });
  const email = field({ id: 'email', label: t('signin.fields.email.label'), type: 'email', autocomplete: 'email', hint: t('signin.fields.email.hint'), inputmode: 'email', spellcheck: false, value: sessionEmail ?? '' });
  const submit = submitButton(t('signin.btn.sendReset'));
  const form = h('form', { class: 'form', novalidate: true }, email.wrap, submit);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (isBusy(submit)) return;
    clear(alertBox);
    if (!validEmail(email)) { email.input.focus(); return; }
    busy(submit, true);
    sessionEmail = email.input.value.trim();
    const r = await requestPasswordReset(email.input.value);
    busy(submit, false);
    // Same answer whether or not an account exists.
    setChildren(alertBox, banner('success', 'status', r.ok ? t('signin.forgot.done') : t('signin.network')));
  });
  setChildren(root(), ...banners(), h('p', { class: 'lead' }, t('signin.forgot.intro')), alertBox, form,
    h('div', {}, linkLikeButton(t('signin.btn.backToSignIn'), () => render('signin'))));
}

function renderUpdate(): void {
  setHeading(t('signin.titles.update'));
  const alertBox = h('div', { class: 'stack stack--sm', role: 'alert' });
  const pw = passwordField({ id: 'new-password', label: t('signin.fields.newPassword.label'), autocomplete: 'new-password', hint: t('signin.fields.password.hintNew', { minLength: MIN_PASSWORD }) });
  const again = field({ id: 'confirm-password', label: t('signin.fields.confirmPassword.label'), type: 'password', autocomplete: 'new-password' });
  const submit = submitButton(t('signin.btn.setPassword'));
  const form = h('form', { class: 'form', novalidate: true }, pw.wrap, again.wrap, submit);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (isBusy(submit)) return;
    clear(alertBox);
    let first: HTMLInputElement | null = null;
    if (pw.input.value.length < MIN_PASSWORD) { pw.setError(t('signin.fields.password.errorShort', { minLength: MIN_PASSWORD })); first ??= pw.input; } else pw.setError(null);
    if (again.input.value !== pw.input.value) { again.setError(t('signin.fields.confirmPassword.errorMismatch')); first ??= again.input; } else again.setError(null);
    if (first) { first.focus(); return; }
    busy(submit, true);
    const r = await setNewPassword(pw.input.value, next());
    busy(submit, false);
    if (r.ok) { render('updated'); return; }
    if (r.message === MESSAGES.updatePassword) setChildren(alertBox, banner('error', 'alert', t('signin.update.linkExpired')));
    else { pw.setError(t('signin.fields.password.errorWeak')); pw.input.focus(); }
  });
  setChildren(root(), ...banners(), h('p', { class: 'lead' }, t('signin.update.intro')), alertBox, form);
}

function renderUpdated(): void {
  setHeading(t('signin.titles.update'));
  const go = h('a', { class: 'btn btn--primary', href: next() }, t('signin.btn.continue'));
  setChildren(root(), banner('success', 'status', t('signin.update.done')), h('div', { class: 'cta-row' }, go));
  announce(status(), t('signin.update.done'));
}

/** Reset link opened but no recovery session (expired or used): say so and offer a new link. */
function renderLinkExpired(): void {
  setHeading(t('signin.titles.update'));
  setChildren(root(), ...banners(), banner('error', 'alert', t('signin.update.linkExpired')),
    h('div', { class: 'cta-row' }, linkLikeButton(t('signin.btn.sendReset'), () => render('forgot'), 'btn btn--primary')));
}

function renderSignedIn(): void {
  setHeading(t('signin.titles.signedIn'));
  const out = linkLikeButton(t('signin.btn.signOut'), async () => {
    busy(out, true);
    await signOut(); // clears the local session even if the network call fails
    sessionEmail = null;
    render('signedOut');
  }, 'btn');
  setChildren(root(), ...banners(),
    h('p', { class: 'lead' }, t('global.nav.signedInAs', { email: sessionEmail ?? '' })),
    h('div', { class: 'cta-row' }, h('a', { class: 'btn btn--primary', href: next() }, t('signin.btn.continue')), out));
}

function renderSignedOut(): void {
  setHeading(t('signin.titles.signedOut'));
  setChildren(root(), ...banners(),
    banner('info', 'status', t('signin.signedOut.body')),
    h('div', { class: 'cta-row' },
      linkLikeButton(t('signin.btn.signIn'), () => render('signin'), 'btn btn--primary'),
      h('a', { class: 'btn', href: '/sample/' }, t('signin.btn.showSample'))));
}

function render(view: View, opts: { focus?: boolean } = {}): void {
  switch (view) {
    case 'signin': updateUrl(null); renderSignIn(false); break;
    case 'signup': updateUrl('signup'); renderSignIn(true); break;
    case 'forgot': renderForgot(); break;
    case 'checkEmail': renderCheckEmail(); break;
    case 'update': renderUpdate(); break;
    case 'updated': renderUpdated(); break;
    case 'signedIn': renderSignedIn(); break;
    case 'signedOut': renderSignedOut(); break;
  }
  if (opts.focus !== false) focusSoon(byId('page-title'));
}

// ---------------------------------------------------------------- boot

async function main(): Promise<void> {
  await loadCopy();
  await mountShell({ page: 'signin' });

  try { await getClient(); } catch { serviceDown = true; }
  const session = serviceDown ? null : await getSession();
  sessionEmail = session?.user?.email ?? null;

  const mode = initialSearch.get('mode');
  if (mode === 'reset') {
    // The module exchanged the ?code= on load; a recovery session now exists, or the link was bad.
    if (session && !urlErrorCode) render('update', { focus: false }); else renderLinkExpired();
  } else if (initialSearch.get('signedout') === '1' && !session) {
    render('signedOut', { focus: false });
  } else if (session && !isReauth() && mode !== 'signup') {
    render('signedIn', { focus: false });
  } else {
    renderSignIn(mode === 'signup');
    if (urlErrorCode === 'otp_expired') setChildren(root(), banner('error', 'alert', t('signin.update.linkExpired')), ...Array.from(root().childNodes));
  }
  document.title = t('global.titleFormat', { title: byId('page-title').textContent ?? '' });
}

void main();
