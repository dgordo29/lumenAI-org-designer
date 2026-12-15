/*
 * PWA glue for every page: service worker registration, the "New version available, Reload"
 * toast, the install prompt (Chromium native + iOS "Add to Home Screen" sheet), standalone
 * detection, persistent storage and online/offline state. Owner: pwa-mobile-engineer.
 *
 * Bundle as its own entry (site/assets/js/pwa.js) and load it on every page:
 *   <script type="module" src="/assets/js/pwa.js"></script>
 * It starts itself on DOMContentLoaded and exposes `window.lumenPwa` for other bundles
 * (the same functions are also named exports). No inline code, no innerHTML, no network calls
 * except registering /sw.js.
 *
 * Markup hooks Juno may add (all optional):
 *   [data-install-button]    shown when installing is possible (hidden otherwise); click starts install
 *   [data-offline-banner]    `hidden` is removed while offline; the banner text is set from copy
 *   [data-requires-online]   gets `disabled` + aria-disabled while offline (e.g. the Run button)
 *   [data-online-only] / [data-offline-only]   toggled with `hidden`
 *   <html data-offline="true|false" data-display="standalone|browser">   for CSS
 * Elements this module creates (Sable styles them): .pwa-toast, .pwa-sheet (a <dialog>).
 * Copy: Wren's site/content/copy.json; call setCopy(copyJson). Keys used: global.banners.updateReady,
 * global.btn.reload|dismiss|done, install.btn.install, install.iosTitle, install.iosSteps,
 * global.banners.offline, apiErrors.offline. English defaults are used until then.
 */
import { createInstallController, isStandalone, type InstallState } from './lib/install';

// Copy comes from Wren's site/content/copy.json (nested object). Defaults are the same English strings,
// used until setCopy(copyJson) is called (Juno's page script passes the loaded copy.json).
const DEFAULT_COPY: Record<string, unknown> = {
  'global.banners.updateReady': 'A new version of LumenAI Blueprint is ready.',
  'global.btn.reload': 'Reload to update',
  'global.btn.dismiss': 'Dismiss',
  'global.btn.done': 'Done',
  'install.btn.install': 'Install',
  'install.iosTitle': 'Add to Home Screen',
  'install.iosSteps': [
    'Tap the ••• button next to the address bar, then tap Share. On iOS 18 and earlier, tap the Share button at the bottom instead.',
    'Scroll down and tap Add to Home Screen.',
    'Keep Open as Web App on, then tap Add.',
  ],
  'global.banners.offline': "You're offline. The sample report still works. Live runs and reports need a connection.",
  'apiErrors.offline': "You're offline. Live diagnostics need a connection.",
};
let copyTree: unknown = {};
export function setCopy(tree: unknown): void {
  copyTree = tree;
  refreshInstallUi();
  refreshConnectivityUi();
}
function lookup(key: string): unknown {
  let o: unknown = copyTree;
  for (const part of key.split('.')) {
    if (o && typeof o === 'object' && part in (o as Record<string, unknown>)) o = (o as Record<string, unknown>)[part];
    else return DEFAULT_COPY[key];
  }
  return o;
}
const t = (key: string): string => { const v = lookup(key); return typeof v === 'string' ? v : key; };
const list = (key: string): string[] => { const v = lookup(key); return Array.isArray(v) ? v.map(String) : []; };

// ---------- service worker + update toast ----------
let registration: ServiceWorkerRegistration | undefined;
let reloadingForUpdate = false;
let toast: HTMLElement | undefined;
const updateListeners = new Set<(reg: ServiceWorkerRegistration) => void>();

/** Subscribe to "a new version is waiting". Returns an unsubscribe function. */
export function onUpdateAvailable(fn: (reg: ServiceWorkerRegistration) => void): () => void {
  updateListeners.add(fn);
  if (registration?.waiting && navigator.serviceWorker?.controller) fn(registration);
  return () => updateListeners.delete(fn);
}

/** User confirmed the Reload prompt: activate the waiting worker; the page reloads on controllerchange. */
export function applyUpdate(): void {
  const waiting = registration?.waiting;
  if (!waiting) { location.reload(); return; }
  reloadingForUpdate = true;
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

export async function checkForUpdate(): Promise<void> {
  try { await registration?.update(); } catch { /* offline: try again later */ }
}

function showUpdateToast(): void {
  if (toast) return;
  toast = document.createElement('div');
  toast.className = 'pwa-toast';
  toast.setAttribute('role', 'status');
  const msg = document.createElement('span');
  msg.className = 'pwa-toast__message';
  msg.textContent = t('global.banners.updateReady');
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.className = 'pwa-toast__action';
  reload.textContent = t('global.btn.reload');
  reload.addEventListener('click', applyUpdate);
  const later = document.createElement('button');
  later.type = 'button';
  later.className = 'pwa-toast__dismiss';
  later.textContent = t('global.btn.dismiss');
  later.addEventListener('click', () => { toast?.remove(); toast = undefined; });
  toast.append(msg, reload, later);
  document.body.append(toast);
}

function trackInstalling(reg: ServiceWorkerRegistration): void {
  const watch = (worker: ServiceWorker | null): void => {
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      // "installed" with an existing controller = an update is waiting (first install is silent).
      if (worker.state === 'installed' && navigator.serviceWorker?.controller) {
        updateListeners.forEach((fn) => fn(reg));
        showUpdateToast();
      }
    });
  };
  watch(reg.installing);
  reg.addEventListener('updatefound', () => watch(reg.installing));
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | undefined> {
  const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : undefined;
  if (!sw) return undefined;
  try {
    // Blocked or private-mode browsers may reject, or resolve with nothing.
    registration = (await sw.register('/sw.js', { scope: '/', updateViaCache: 'none' })) ?? undefined;
  } catch {
    registration = undefined;
  }
  if (!registration) return undefined; // the app works without it
  trackInstalling(registration);
  if (registration.waiting && sw.controller) showUpdateToast();
  sw.addEventListener('controllerchange', () => {
    // Reload only when the user asked for the update (first-install claim must not reload).
    if (reloadingForUpdate) location.reload();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void checkForUpdate(); });
  window.setInterval(() => void checkForUpdate(), 60 * 60 * 1000);
  return registration;
}

// ---------- install prompt ----------
let controller: ReturnType<typeof createInstallController> | undefined;
let sheet: HTMLDialogElement | undefined;
const installListeners = new Set<(state: InstallState) => void>();

export function installState(): InstallState {
  return controller?.state() ?? 'hidden';
}
export function onInstallStateChange(fn: (state: InstallState) => void): () => void {
  installListeners.add(fn);
  fn(installState());
  return () => installListeners.delete(fn);
}

function refreshInstallUi(): void {
  const state = installState();
  document.querySelectorAll<HTMLElement>('[data-install-button]').forEach((el) => {
    el.hidden = state === 'hidden';
    if (!el.dataset.copyLocked && !el.textContent?.trim()) el.textContent = t('install.btn.install');
  });
  installListeners.forEach((fn) => fn(state));
}

function buildSheet(): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.className = 'pwa-sheet';
  d.setAttribute('aria-labelledby', 'pwa-sheet-title');
  const grabber = document.createElement('div');
  grabber.className = 'pwa-sheet__grabber';
  grabber.setAttribute('aria-hidden', 'true');
  const h = document.createElement('h2');
  h.id = 'pwa-sheet-title';
  h.textContent = t('install.iosTitle');
  const ol = document.createElement('ol');
  for (const step of list('install.iosSteps')) {
    const li = document.createElement('li');
    li.textContent = step;
    ol.append(li);
  }
  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'pwa-sheet__done';
  done.textContent = t('global.btn.done');
  done.addEventListener('click', () => { d.close(); controller?.dismiss(); });
  d.append(grabber, h, ol, done);
  document.body.append(d);
  return d;
}

/**
 * Start installing. Call from a click handler. Returns what happened:
 * 'accepted' | 'dismissed' | 'unavailable' | 'instructions' (the iOS sheet was opened).
 */
export async function startInstall(): Promise<'accepted' | 'dismissed' | 'unavailable' | 'instructions'> {
  const state = installState();
  if (state === 'ios-instructions') {
    sheet ??= buildSheet();
    if (!sheet.open) sheet.showModal();
    return 'instructions';
  }
  if (state === 'native') return (await controller?.install()) ?? 'unavailable';
  return 'unavailable';
}

export function dismissInstall(): void {
  controller?.dismiss();
}

export const isInstalledApp = (): boolean => isStandalone(window as never);

function persistStorage(): void {
  // Ask the browser not to evict our origin storage once the app is installed.
  if (navigator.storage?.persist) void navigator.storage.persist().catch(() => {});
}

function safeStorage(): { getItem(k: string): string | null; setItem(k: string, v: string): void } {
  try { return window.localStorage; } catch { return { getItem: () => null, setItem: () => {} }; }
}

function initInstall(): void {
  controller = createInstallController({
    win: window as never,
    storage: safeStorage(),
    onChange: refreshInstallUi,
  });
  window.addEventListener('appinstalled', persistStorage);
  document.addEventListener('click', (e) => {
    const btn = (e.target as Element | null)?.closest?.('[data-install-button]');
    if (btn) void startInstall();
  });
  if (isInstalledApp()) persistStorage();
  document.documentElement.dataset.display = isInstalledApp() ? 'standalone' : 'browser';
  refreshInstallUi();
}

// ---------- online / offline ----------
const connectivityListeners = new Set<(online: boolean) => void>();
export const isOnline = (): boolean => navigator.onLine !== false;
export function onConnectivityChange(fn: (online: boolean) => void): () => void {
  connectivityListeners.add(fn);
  fn(isOnline());
  return () => connectivityListeners.delete(fn);
}

function refreshConnectivityUi(): void {
  const online = isOnline();
  document.documentElement.dataset.offline = String(!online);
  document.querySelectorAll<HTMLElement>('[data-offline-banner]').forEach((el) => {
    el.hidden = online;
    if (!online && !el.textContent?.trim()) el.textContent = t('global.banners.offline');
  });
  document.querySelectorAll<HTMLElement>('[data-online-only]').forEach((el) => { el.hidden = !online; });
  document.querySelectorAll<HTMLElement>('[data-offline-only]').forEach((el) => { el.hidden = online; });
  document.querySelectorAll<HTMLButtonElement>('[data-requires-online]').forEach((el) => {
    el.disabled = !online;
    el.setAttribute('aria-disabled', String(!online));
  });
  connectivityListeners.forEach((fn) => fn(online));
}

/** True for the D-44 offline API error ({"error":{"code":"offline"}}, status 503). */
export async function isOfflineApiResponse(res: Response): Promise<boolean> {
  if (res.status !== 503) return false;
  try { return (await res.clone().json())?.error?.code === 'offline'; } catch { return false; }
}
export const offlineRunMessage = (): string => t('apiErrors.offline');

// ---------- start ----------
let started = false;
export function initPwa(): void {
  if (started) return;
  started = true;
  initInstall();
  refreshConnectivityUi();
  // Pages render their shell (banner, install button) after this runs: re-apply state when matching nodes appear.
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; refreshConnectivityUi(); refreshInstallUi(); });
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('online', refreshConnectivityUi);
  window.addEventListener('offline', refreshConnectivityUi);
  void registerServiceWorker();
}

const api = {
  initPwa, setCopy, registerServiceWorker, onUpdateAvailable, applyUpdate, checkForUpdate,
  installState, onInstallStateChange, startInstall, dismissInstall, isInstalledApp,
  isOnline, onConnectivityChange, isOfflineApiResponse, offlineRunMessage,
};
(window as unknown as { lumenPwa: typeof api }).lumenPwa = api;

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPwa, { once: true });
else initPwa();
