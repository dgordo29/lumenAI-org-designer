// Sign-in, sign-out, forgot password, reset mode, open-redirect defence, Google button (real OAuth cannot complete against the mock).
import { test, expect } from '@playwright/test';
import { expectNoSeriousAxe, noHorizontalScroll, signIn, uniqueEmail } from './helpers.mjs';

test.use({ serviceWorkers: 'block' });
const base0 = `http://localhost:${process.env.E2E_PORT ?? 8889}`;
const signInButton = (page) => page.getByRole('button', { name: 'Sign in', exact: true }).last();

test.describe('sign in', () => {
  test('form: labelled fields, password-manager friendly autocomplete, paste allowed, Show password toggles', async ({ page }) => {
    await page.goto('/signin/');
    await expect(page.getByLabel('Email')).toHaveAttribute('autocomplete', 'email');
    await expect(page.getByLabel('Email')).toHaveAttribute('type', 'email');
    const pw = page.getByLabel('Password', { exact: true });
    await expect(pw).toHaveAttribute('autocomplete', 'current-password');
    await expect(pw).toHaveAttribute('type', 'password');
    expect(await pw.getAttribute('onpaste')).toBeNull();
    await page.getByRole('button', { name: /show password/i }).click();
    await expect(pw).toHaveAttribute('type', 'text');
    await expect(page.getByRole('button', { name: /hide password/i })).toBeVisible();
    await expectNoSeriousAxe(page, test.info(), 'signin');
    expect(await noHorizontalScroll(page)).toBeLessThanOrEqual(0);
  });

  test('"Continue with Google" is present and starts the OAuth round trip (mock refuses; the page says so, no crash)', async ({ page }) => {
    await page.goto('/signin/');
    const google = page.getByRole('button', { name: /continue with google/i });
    await expect(google).toBeVisible();
    await expect(page.locator('main')).toContainText(/Google shares your name and email/i);
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await google.click();
    // PKCE round trip: the browser leaves for the provider's authorize endpoint (here the mock, which cannot finish OAuth) with a code challenge
    await page.waitForURL(/\/auth\/v1\/authorize\?provider=google/);
    const u = new URL(page.url());
    expect(u.searchParams.get('code_challenge_method')?.toLowerCase()).toBe('s256');
    expect(u.searchParams.get('code_challenge')).toBeTruthy();
    const back = new URL(u.searchParams.get('redirect_to'));
    expect(back.origin).toBe(u.origin);
    expect(back.pathname).toBe('/signin/');
    expect(errs).toEqual([]);
  });

  test('empty and malformed input show inline errors and keep what was typed', async ({ page }) => {
    await page.goto('/signin/');
    await signInButton(page).click();
    await expect(page.locator('[id$="-err"], .field__error').filter({ hasText: /\S/ }).first()).toBeVisible();
    await page.getByLabel('Email').fill('not-an-email');
    await page.getByLabel('Password', { exact: true }).fill('whatever');
    await signInButton(page).click();
    await expect(page.getByLabel('Email')).toHaveValue('not-an-email');
    await expect(page).toHaveURL(/\/signin\//);
  });

  test('signs in, lands on the requested page, and the header shows Account (no Agents for a normal user)', async ({ page, isMobile }) => {
    await signIn(page, base0, uniqueEmail(test.info()), '/diagnose/');
    await expect(page).toHaveURL(/\/diagnose\/$/);
    await expect(page.locator('header.topbar').getByRole('button', { name: /account/i })).toBeVisible();
    await expect(page.locator('[data-nav="agents"]:visible, [data-tab="agents"]:visible')).toHaveCount(0);
    await page.goto('/signin/');
    await expect(page.locator('main')).toContainText(/signed in/i); // already signed in: no second form
    await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  });

  test('sign out lands on /signin/?signedout=1, clears the session, and protected pages ask for sign-in again', async ({ page }) => {
    const email = uniqueEmail(test.info(), 'out');
    await signIn(page, base0, email, '/diagnose/');
    await page.locator('header.topbar').getByRole('button', { name: /account/i }).click();
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toContainText(email);
    await dlg.getByRole('button', { name: /sign out/i }).click();
    await page.waitForURL('**/signin/?signedout=1');
    await expect(page.locator('main')).toContainText(/signed out/i);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*-auth-token/.test(k)))).toEqual([]);
    await page.goto('/console/');
    await expect(page).toHaveURL(/\/signin\/\?next=/);
    await page.goto('/diagnose/');
    await expect(page.locator('#runs-left')).not.toContainText(/of 3 live runs left/);
  });
});

test.describe('forgot and reset password', () => {
  test('forgot password: same confirmation whatever the address, back link returns to sign-in', async ({ page }) => {
    await page.goto('/signin/');
    await page.getByRole('button', { name: /forgot password/i }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/reset/i);
    await page.getByLabel('Email').fill('nobody-at-all@lumenai.test');
    await page.getByRole('button', { name: /send/i }).click();
    const ok = page.locator('main [role="status"]:visible').filter({ hasText: /\S/ });
    await expect(ok.first()).toContainText(/if .*account|sent|check your email/i);
    const first = await ok.first().innerText();
    await page.getByLabel('Email').fill('user@lumenai.test');
    await page.getByRole('button', { name: /send/i }).click();
    await expect(ok.first()).toHaveText(first); // no account oracle
    await expectNoSeriousAxe(page, test.info(), 'forgot');
    await page.getByRole('button', { name: /back to sign in/i }).click();
    await expect(page.getByRole('button', { name: /continue with google/i })).toBeVisible();
  });

  test('reset mode without a valid recovery session says the link is no longer valid and offers a new one', async ({ page }) => {
    await page.goto('/signin/?mode=reset');
    await expect(page.locator('main')).toContainText(/expired|no longer|invalid|new link|used/i);
    await expect(page.getByLabel(/new password/i)).toHaveCount(0);
    await expectNoSeriousAxe(page, test.info(), 'reset-expired');
  });

  test('sign-up mode asks for a new-password autocomplete and a minimum length', async ({ page }) => {
    await page.goto('/signin/?mode=signup');
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('autocomplete', 'new-password');
    await page.getByLabel('Email').fill('new-person@lumenai.test');
    await page.getByLabel('Password', { exact: true }).fill('short');
    await page.getByRole('button', { name: /create account/i }).last().click();
    await expect(page.locator('main')).toContainText(/at least \d+/i);
  });
});

test.describe('open redirect', () => {
  const evil = ['/.//evil.com', '//evil.com', '/\\evil.com', 'https://evil.com/x', 'javascript:alert(1)', '/..//evil.com', '/%2F%2Fevil.com', '/\t/evil.com', '///evil.com', 'http://localhost:1/x'];
  for (const next of evil) {
    test(`next=${JSON.stringify(next)} never leaves the site after sign-in`, async ({ page, baseURL }) => {
      await page.goto(`/signin/?next=${encodeURIComponent(next)}`);
      await page.getByLabel('Email').fill(uniqueEmail(test.info(), 'redir'));
      await page.getByLabel('Password', { exact: true }).fill('correct-horse-battery');
      await signInButton(page).click();
      await page.waitForLoadState('load');
      await page.waitForTimeout(500);
      const u = new URL(page.url());
      expect(u.origin, `landed on ${page.url()}`).toBe(new URL(baseURL).origin);
      expect(u.protocol).toBe('http:');
    });
  }

  test('the literal attack from the brief, /signin/?next=/.//evil.com, stays on this site', async ({ page, baseURL }) => {
    await page.goto('/signin/?next=/.//evil.com');
    await expect(page.getByLabel('Email')).toBeVisible();
    await page.getByLabel('Email').fill(uniqueEmail(test.info(), 'redir2'));
    await page.getByLabel('Password', { exact: true }).fill('correct-horse-battery');
    await signInButton(page).click();
    await expect.poll(() => new URL(page.url()).pathname).not.toMatch(/evil/);
    expect(new URL(page.url()).origin).toBe(new URL(baseURL).origin);
  });

  test('a signed-in visitor opening /signin/?next=//evil.com is not forwarded off-site', async ({ page, baseURL }) => {
    await signIn(page, base0, uniqueEmail(test.info(), 'redir3'), '/crew/');
    await page.goto('/signin/?next=//evil.com');
    await page.waitForTimeout(800);
    expect(new URL(page.url()).origin).toBe(new URL(baseURL).origin);
  });
});
