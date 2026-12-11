/*
 * Example 3: install-prompt module (Android/Chromium + iOS instructions).
 *
 * What it shows, and why it's good:
 *  - One small state machine decides what install UI to show:
 *      'hidden'           already installed / standalone / dismissed / unsupported
 *      'native'           Chromium fired beforeinstallprompt (or navigator.install exists)
 *      'ios-instructions' iOS/iPadOS in a browser tab: "Share, then Add to Home Screen"
 *  - Follows MDN + web.dev: preventDefault() and stash the event, call prompt() only
 *    from a user click, only once, read outcome from prompt() or userChoice, clear it,
 *    hide on appinstalled. Prefers navigator.install() when present (MDN's newer API).
 *  - Standalone detection: matchMedia('(display-mode: standalone)') || navigator.standalone.
 *  - Remembers a dismissal for 14 days so we never nag. Fails closed (hidden) if unsure.
 *  - All browser objects are injected, so the logic runs and is tested in plain Node.
 * Sources: knowledge/pwa-mobile-engineer/docs/install-prompt-android.md,
 *          ios-install-and-standalone.md
 * Verified: node --test 03-install-prompt.test.mjs -> 6 passed, 0 failed (Node 22), 2026-12-11.
 *   Logic only, with fake window/navigator/storage. Real prompts need a device check.
 */
export const DISMISS_KEY = 'lumen.install.dismissedAt';
export const DISMISS_MS = 14 * 24 * 60 * 60 * 1000;

export function isStandalone(win) {
  const mq = typeof win.matchMedia === 'function' && win.matchMedia('(display-mode: standalone)').matches;
  return Boolean(mq || win.navigator?.standalone === true);
}

// iPhone/iPod/iPad, plus iPadOS 13+ which reports "Macintosh" but has touch.
export function isIOS(nav) {
  const ua = nav?.userAgent ?? '';
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  return /Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1;
}

export function createInstallController({ win, storage, now = () => Date.now(), onChange = () => {} }) {
  let deferred = null; // BeforeInstallPromptEvent
  let installed = false;

  const dismissedRecently = () => {
    const t = Number(storage.getItem(DISMISS_KEY));
    return Number.isFinite(t) && t > 0 && now() - t < DISMISS_MS;
  };

  function state() {
    if (installed || isStandalone(win) || dismissedRecently()) return 'hidden';
    if (deferred || typeof win.navigator?.install === 'function') return 'native';
    if (isIOS(win.navigator)) return 'ios-instructions';
    return 'hidden';
  }
  const emit = () => onChange(state());

  win.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // stop the mini-infobar; we show our own button
    deferred = e;
    emit();
  });
  win.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
    emit();
  });

  // Call ONLY from a click handler (user activation).
  async function install() {
    if (typeof win.navigator?.install === 'function' && !deferred) {
      try { await win.navigator.install(); return 'accepted'; } catch { return 'dismissed'; }
    }
    if (!deferred) return 'unavailable';
    const evt = deferred;
    deferred = null; // prompt() works once per event
    const result = await evt.prompt();
    const outcome = result?.outcome ?? (await evt.userChoice)?.outcome ?? 'dismissed';
    if (outcome === 'dismissed') storage.setItem(DISMISS_KEY, String(now()));
    emit();
    return outcome;
  }

  function dismiss() {
    storage.setItem(DISMISS_KEY, String(now()));
    emit();
  }

  return { state, install, dismiss };
}
