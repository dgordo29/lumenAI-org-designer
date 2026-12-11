// Tests for 03-install-prompt.mjs with fake window/navigator/storage objects.
// Run: node --test 03-install-prompt.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInstallController, isIOS, isStandalone, DISMISS_KEY, DISMISS_MS } from './03-install-prompt.mjs';

const UA = {
  androidChrome: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
  ipadOS: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15',
  firefoxDesktop: 'Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0',
};

function fakeEnv({ ua, touch = 0, standaloneMQ = false, navStandalone, install } = {}) {
  const win = new EventTarget();
  win.navigator = { userAgent: ua, maxTouchPoints: touch, standalone: navStandalone, install };
  win.matchMedia = (q) => ({ matches: q === '(display-mode: standalone)' && standaloneMQ });
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  return { win, storage, store };
}
function fakeBIP(outcome, { viaUserChoiceOnly = false } = {}) {
  const e = new Event('beforeinstallprompt', { cancelable: true });
  e.promptCalls = 0;
  e.prompt = async () => { e.promptCalls++; return viaUserChoiceOnly ? undefined : { outcome }; };
  e.userChoice = Promise.resolve({ outcome, platform: 'web' });
  return e;
}

test('platform helpers', () => {
  assert.equal(isIOS({ userAgent: UA.iphone }), true);
  assert.equal(isIOS({ userAgent: UA.ipadOS, maxTouchPoints: 5 }), true);
  assert.equal(isIOS({ userAgent: UA.ipadOS, maxTouchPoints: 0 }), false, 'real Mac');
  assert.equal(isIOS({ userAgent: UA.androidChrome }), false);
  assert.equal(isStandalone(fakeEnv({ ua: UA.iphone, navStandalone: true }).win), true);
  assert.equal(isStandalone(fakeEnv({ ua: UA.androidChrome, standaloneMQ: true }).win), true);
});

test('Android: hidden until beforeinstallprompt, then native; prompt once; accepted', async () => {
  const { win, storage } = fakeEnv({ ua: UA.androidChrome });
  const seen = [];
  const c = createInstallController({ win, storage, onChange: (s) => seen.push(s) });
  assert.equal(c.state(), 'hidden');
  const e = fakeBIP('accepted');
  win.dispatchEvent(e);
  assert.equal(e.defaultPrevented, true, 'mini-infobar suppressed');
  assert.equal(c.state(), 'native');
  assert.equal(await c.install(), 'accepted');
  assert.equal(e.promptCalls, 1);
  assert.equal(await c.install(), 'unavailable', 'event cannot be reused');
  assert.equal(e.promptCalls, 1);
  win.dispatchEvent(new Event('appinstalled'));
  assert.equal(c.state(), 'hidden');
  assert.deepEqual(seen, ['native', 'hidden', 'hidden']);
});

test('Android: dismissed outcome (read from userChoice) snoozes for 14 days', async () => {
  let t = 1_000_000;
  const { win, storage, store } = fakeEnv({ ua: UA.androidChrome });
  const c = createInstallController({ win, storage, now: () => t });
  win.dispatchEvent(fakeBIP('dismissed', { viaUserChoiceOnly: true }));
  assert.equal(await c.install(), 'dismissed');
  assert.equal(store.get(DISMISS_KEY), String(1_000_000));
  win.dispatchEvent(fakeBIP('accepted')); // browser fires it again
  assert.equal(c.state(), 'hidden', 'still snoozed');
  t += DISMISS_MS + 1;
  assert.equal(c.state(), 'native', 'snooze expired');
});

test('iOS Safari tab: instructions; standalone or dismissed: hidden', () => {
  const tab = fakeEnv({ ua: UA.iphone });
  const c1 = createInstallController(tab);
  assert.equal(c1.state(), 'ios-instructions');
  c1.dismiss();
  assert.equal(c1.state(), 'hidden');

  const home = fakeEnv({ ua: UA.iphone, navStandalone: true });
  assert.equal(createInstallController(home).state(), 'hidden');

  const ipad = fakeEnv({ ua: UA.ipadOS, touch: 5 });
  assert.equal(createInstallController(ipad).state(), 'ios-instructions');
});

test('unsupported browser stays hidden (fail closed)', () => {
  assert.equal(createInstallController(fakeEnv({ ua: UA.firefoxDesktop })).state(), 'hidden');
});

test('navigator.install() is preferred when available', async () => {
  let called = 0;
  const env = fakeEnv({ ua: UA.androidChrome, install: async () => { called++; } });
  const c = createInstallController(env);
  assert.equal(c.state(), 'native');
  assert.equal(await c.install(), 'accepted');
  assert.equal(called, 1);
});
