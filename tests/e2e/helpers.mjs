// Shared helpers for the E2E specs. Dev users: any email with an "@" signs in with any password (scripts/dev-mocks.mjs);
// owner@ is super_admin, owner-stale@ has a 20-minute-old sign-in. Use a unique email per test so per-user quotas never collide.
import { expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

export const PORT = Number(process.env.E2E_PORT ?? 8889);
const PROJECTS = ['chromium', 'iphone', 'pixel'];
/** Base URL of this project's own server (runs, per-user limit, console). */
export const ownBase = (testInfo) => `http://localhost:${PORT + 1 + Math.max(0, PROJECTS.indexOf(testInfo.project.name))}`;
export const SPEND_BASE = `http://localhost:${PORT + 4}`;
export const GLOBAL_BASE = `http://localhost:${PORT + 5}`;

let counter = 0;
export const uniqueEmail = (testInfo, tag = 'u') => `${tag}-${testInfo.project.name}-${process.pid}-${Date.now().toString(36)}-${counter++}@lumenai.test`;

export const DESCRIPTION = 'We manage about 400 rental units for local owners. Two people answer tenant calls and emails, one coordinates repairs with vendors, and the owner approves any spending over a set limit.';

/** Signs in through the real /signin/ form and waits for the redirect target. */
export async function signIn(page, base, email, next = '/diagnose/', password = 'correct-horse-battery') {
  await page.goto(`${base}/signin/?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).last().click();
  await page.waitForURL(`**${next.split('?')[0]}**`);
}

/** Access token from the mock Supabase password grant (for API-level checks). */
export async function apiToken(request, base, email) {
  const res = await request.post(`${base}/auth/v1/token?grant_type=password`, { data: { email, password: 'x' } });
  expect(res.ok()).toBe(true);
  return (await res.json()).access_token;
}
export const START_BODY = { industry: 'Property management', headcount: 14, metroAreaCode: '0045300', description: DESCRIPTION, consent: true };
export const apiPost = (request, base, token, path, data) =>
  request.post(`${base}${path}`, { data, headers: { authorization: `Bearer ${token}`, origin: base } });

export async function fillIntake(page, { headcount = '14', description = DESCRIPTION } = {}) {
  await page.selectOption('#industry', { index: 1 });
  await page.fill('#headcount', headcount);
  await page.selectOption('#metro', { index: 1 });
  await page.fill('#description', description);
}

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
/** Gate: zero serious/critical axe violations. Minor and moderate ones are attached (and logged) for review. */
export async function expectNoSeriousAxe(page, testInfo, name) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  await testInfo.attach(`axe-${name}`, { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
  const fp = (vs) => vs.map((v) => ({ rule: v.id, impact: v.impact, targets: v.nodes.map((n) => n.target.join(' ')).slice(0, 4) }));
  const minor = results.violations.filter((v) => v.impact !== 'serious' && v.impact !== 'critical');
  if (minor.length) console.log(`[axe ${name}] review (minor/moderate):`, JSON.stringify(fp(minor)));
  expect(fp(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')), `${name}: serious/critical axe violations`).toEqual([]);
  expect(results.passes.length).toBeGreaterThan(0);
}

/** D-16 banned cost words (save, savings, replace your staff, headcount reduction; claims and marketing copy only, D-28 exempts controls). */
export const BANNED = /\bsav(?:e|es|ed|ing|ings)\b|replace your staff|headcount reduction/i;
/** Visible text of `root` minus controls (buttons, role=button, inputs, [data-copy="control"]). */
export async function visibleCopyText(page, selector = 'body') {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel);
    const clone = root.cloneNode(true);
    clone.querySelectorAll('button, [role="button"], input, select, textarea, script, style, [data-copy="control"], .sr-only').forEach((n) => n.remove());
    return clone.innerText ?? clone.textContent ?? '';
  }, selector);
}

export async function noHorizontalScroll(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
