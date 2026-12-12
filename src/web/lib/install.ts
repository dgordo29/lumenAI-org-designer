/*
 * Install-prompt state machine (Android/Chromium + iOS instructions). Pure logic: every browser
 * object is injected so it runs in plain Node (tests/unit/pwa-install.test.mjs, via
 * `node --experimental-strip-types`). Keep this file free of enums, namespaces and imports.
 * Adapted from knowledge/pwa-mobile-engineer/examples/03-install-prompt.mjs.
 */
export const DISMISS_KEY = 'lumen.install.dismissedAt';
export const DISMISS_MS = 14 * 24 * 60 * 60 * 1000;

export type InstallState = 'hidden' | 'native' | 'ios-instructions';
export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

interface NavLike { userAgent?: string; maxTouchPoints?: number; standalone?: boolean; install?: () => Promise<unknown> }
interface WinLike {
  navigator?: NavLike;
  matchMedia?: (q: string) => { matches: boolean };
  addEventListener: (type: string, fn: (e: any) => void) => void;
}
interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }
interface DeferredPrompt {
  preventDefault(): void;
  prompt(): Promise<{ outcome?: string } | undefined>;
  userChoice?: Promise<{ outcome?: string }>;
}

export function isStandalone(win: WinLike): boolean {
  const mq = typeof win.matchMedia === 'function' && win.matchMedia('(display-mode: standalone)').matches;
  return Boolean(mq || win.navigator?.standalone === true);
}

// iPhone/iPod/iPad, plus iPadOS 13+ which reports "Macintosh" but has touch.
export function isIOS(nav: NavLike | undefined): boolean {
  const ua = nav?.userAgent ?? '';
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  return /Macintosh/.test(ua) && (nav?.maxTouchPoints ?? 0) > 1;
}

export interface InstallControllerOptions {
  win: WinLike;
  storage: StorageLike;
  now?: () => number;
  onChange?: (state: InstallState) => void;
}

export function createInstallController({ win, storage, now = () => Date.now(), onChange = () => {} }: InstallControllerOptions) {
  let deferred: DeferredPrompt | null = null;
  let installed = false;

  const read = (): string | null => { try { return storage.getItem(DISMISS_KEY); } catch { return null; } };
  const write = (v: string): void => { try { storage.setItem(DISMISS_KEY, v); } catch { /* private mode: just don't remember */ } };
  const dismissedRecently = (): boolean => {
    const t = Number(read());
    return Number.isFinite(t) && t > 0 && now() - t < DISMISS_MS;
  };

  function state(): InstallState {
    if (installed || isStandalone(win) || dismissedRecently()) return 'hidden';
    if (deferred || typeof win.navigator?.install === 'function') return 'native';
    if (isIOS(win.navigator)) return 'ios-instructions';
    return 'hidden';
  }
  const emit = (): void => onChange(state());

  win.addEventListener('beforeinstallprompt', (e: DeferredPrompt) => {
    e.preventDefault(); // suppress the mini-infobar; we show our own button
    deferred = e;
    emit();
  });
  win.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
    emit();
  });

  // Call ONLY from a click handler (user activation).
  async function install(): Promise<InstallOutcome> {
    const nav = win.navigator;
    if (typeof nav?.install === 'function' && !deferred) {
      try { await nav.install(); return 'accepted'; } catch { return 'dismissed'; }
    }
    if (!deferred) return 'unavailable';
    const evt = deferred;
    deferred = null; // prompt() works once per event
    const result = await evt.prompt();
    const raw = result?.outcome ?? (await evt.userChoice)?.outcome;
    const outcome: InstallOutcome = raw === 'accepted' ? 'accepted' : 'dismissed';
    if (outcome === 'dismissed') write(String(now()));
    emit();
    return outcome;
  }

  function dismiss(): void {
    write(String(now()));
    emit();
  }

  return { state, install, dismiss };
}
