// Signed-out experience: every public page, header/footer navigation, reflow, top-bar labels, axe, the sample report, D-16 copy.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { BANNED, expectNoSeriousAxe, noHorizontalScroll, visibleCopyText } from './helpers.mjs';

test.use({ serviceWorkers: 'block' });

const PAGES = [
  ['/', /^LumenAI Blueprint · /], ['/sample/', /^Sample report · LumenAI Blueprint$/], ['/crew/', /crew/i], ['/how-it-works/', /how it works/i], ['/resources/', /Resources/], ['/guide/', /guide/i],
];
const pageErrors = (page) => { const errs = []; page.on('pageerror', (e) => errs.push(e.message)); return errs; };

test.describe('public pages', () => {
  for (const [path, title] of PAGES) {
    test(`${path} renders with one h1, a main landmark and no script errors`, async ({ page }) => {
      const errs = pageErrors(page);
      expect((await page.goto(path))?.status()).toBe(200);
      await expect(page.locator('main')).toHaveCount(1);
      await expect(page.locator('h1:visible')).toHaveCount(1); // the print-only scope summary has its own h1, hidden on screen
      await expect(page.locator('h1:visible')).not.toBeEmpty();
      await expect(page).toHaveTitle(title);
      expect(await page.evaluate(() => document.querySelectorAll('[data-copy]:empty').length), 'unfilled data-copy nodes').toBe(0);
      expect(errs).toEqual([]);
    });

    test(`${path} axe: zero serious or critical`, async ({ page }, testInfo) => {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await expectNoSeriousAxe(page, testInfo, `public${path.replace(/\//g, '-')}`);
    });

    test(`${path} has no horizontal scroll at 320, 390, 768, 900 and 1280 px`, async ({ page }) => {
      await page.goto(path);
      for (const w of [320, 390, 768, 900, 1280]) {
        await page.setViewportSize({ width: w, height: 800 });
        await page.waitForLoadState('networkidle');
        expect(await noHorizontalScroll(page), `${path} @${w}`).toBeLessThanOrEqual(0);
      }
    });
  }

  test('the product is called LumenAI Blueprint: titles, header brand, logo; the old name appears nowhere on screen', async ({ page }) => {
    for (const [path] of PAGES) {
      await page.goto(path);
      await expect(page).toHaveTitle(/LumenAI Blueprint/);
      const text = await page.evaluate(() => `${document.title} ${document.body.innerText} ${[...document.querySelectorAll('[aria-label],[alt]')].map((e) => `${e.getAttribute('aria-label') ?? ''} ${e.getAttribute('alt') ?? ''}`).join(' ')}`);
      expect(text, path).not.toContain('LumenAI Org Designer');
    }
    await page.setViewportSize({ width: 600, height: 800 }); // the sub-title shows at 520-767 px
    await page.goto('/');
    await expect(page.locator('.brand__sub').first()).toHaveText('Blueprint');
  });

  test('an unknown path gets the 404 page, not a blank screen', async ({ page }) => {
    const res = await page.goto('/definitely-not-here/');
    expect(res?.status()).toBe(404);
    await expect(page.locator('h1')).toBeVisible();
  });
});

test.describe('navigation', () => {
  test('header, menu and footer reach every public page; no Agents entry when signed out', async ({ page, isMobile }) => {
    await page.goto('/');
    const header = page.locator('header.topbar');
    if (!isMobile) {
      // Desktop: the top bar links are visible.
      for (const name of ['Sample report', 'Diagnose', 'Meet the crew', 'How it works', 'Resources', 'Guide']) {
        await expect(header.getByRole('link', { name, exact: true }), name).toBeVisible();
      }
    }
    await expect(page.locator('[data-nav="agents"]:visible, [data-tab="agents"]:visible')).toHaveCount(0);
    await expect(header.getByRole('link', { name: 'Sign in' })).toBeVisible();

    const footer = page.locator('footer.site-footer');
    for (const [name, href] of [['Sample report', '/sample/'], ['Diagnose', '/diagnose/'], ['Meet the crew', '/crew/'], ['How it works', '/how-it-works/'],
      ['Resources', '/resources/'], ['Guide', '/guide/']]) {
      await footer.getByRole('link', { name, exact: true }).scrollIntoViewIfNeeded();
      await footer.getByRole('link', { name, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${href}$`));
      await expect(page.locator('h1:visible')).toBeVisible();
      await page.goto('/');
    }
    await expect(footer.getByRole('link', { name: 'Source code on GitHub' })).toHaveAttribute('href', 'https://github.com/dgordo29/lumenAI-org-designer');
  });

  test('phone: the tab bar reaches Sample, Diagnose and Crew', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'tab bar is the phone layout');
    const tabs = page.locator('nav.tabbar');
    for (const [name, url] of [['Sample', /\/sample\/$/], ['Diagnose', /\/diagnose\/$/], ['Crew', /\/crew\/$/]]) {
      await page.goto('/');
      await expect(tabs).toBeVisible();
      await tabs.getByRole('link', { name }).click();
      await expect(page).toHaveURL(url);
    }
    await expect(tabs.getByRole('link', { name: 'Agents' })).toBeHidden();
  });

  test('phone: the tab bar sits inside the visible screen on every public page (page must not be wider than the phone)', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'tab bar is the phone layout');
    for (const [p] of PAGES) {
      await page.goto(p);
      await page.waitForLoadState('networkidle');
      const box = await page.locator('nav.tabbar').boundingBox();
      const vv = await page.evaluate(() => ({ h: window.visualViewport.height, w: window.visualViewport.width, iw: window.innerWidth, sw: document.documentElement.scrollWidth }));
      expect(vv.sw, `${p}: page wider than the layout viewport makes mobile browsers shrink it and pushes the tab bar off screen`).toBeLessThanOrEqual(vv.iw);
      expect(box.y + box.height, `${p}: tab bar bottom`).toBeLessThanOrEqual(vv.h + 1);
    }
  });

  test('phone: the More menu lists the secondary pages', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'menu button is the phone layout');
    await page.goto('/');
    await page.locator('header.topbar').getByRole('button', { name: /menu/i }).click();
    const dlg = page.locator('dialog[open]');
    for (const name of ['How it works', 'Resources', 'Guide', 'Meet the crew']) await expect(dlg.getByRole('link', { name })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
  });

  test('resources links: BLS API, the repo, the MCP directory and the guide', async ({ page }) => {
    await page.goto('/resources/');
    const hrefs = await page.locator('main a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(hrefs).toContain('https://www.bls.gov/developers/');
    expect(hrefs).toContain('https://github.com/dgordo29/lumenAI-org-designer');
    expect(hrefs).toContain('https://mcp-api.netlify.app/');
    expect(hrefs).toContain('/guide/');
    for (const h of hrefs.filter((x) => /^https?:/.test(x))) expect(h, 'external links are https').toMatch(/^https:/);
    // External links must not hand the opener to the destination.
    const rels = await page.locator('main a[href^="https://"]').evaluateAll((as) => as.map((a) => [a.href, a.rel, a.target]));
    for (const [href, rel, target] of rels) if (target === '_blank') expect(rel, href).toMatch(/noopener/);
  });
});

test.describe('top bar labels', () => {
  for (const w of [768, 900, 1280]) {
    test(`top bar labels stay on one line at ${w} px`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: 900 });
      for (const p of ['/', '/sample/', '/diagnose/']) {
        await page.goto(p);
        await page.waitForLoadState('networkidle');
        // Measure the text itself (not the icon beside it): more than one line box means the label wrapped.
        const wrapped = await page.evaluate(() => [...document.querySelectorAll('header.topbar a, header.topbar button')]
          .filter((el) => el.offsetParent !== null)
          .map((el) => {
            const tops = new Set();
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
              if (!n.textContent.trim() || n.parentElement.offsetParent === null || n.parentElement.closest('.sr-only')) continue;
              const r = document.createRange(); r.selectNodeContents(n);
              for (const q of r.getClientRects()) if (q.width > 0) tops.add(Math.round(q.top));
            }
            return { text: el.textContent.trim(), lines: tops.size };
          }).filter((x) => x.text && x.lines > 1));
        expect(wrapped, `${p} @${w} wrapped labels`).toEqual([]);
      }
    });
  }
});

test.describe('sample report', () => {
  test('opens without login, is marked hypothetical, makes no AI or API call', async ({ page }) => {
    const apiCalls = [];
    page.on('request', (r) => { if (/\/api\/(diagnostic|console)/.test(r.url())) apiCalls.push(r.url()); });
    await page.goto('/sample/');
    await expect(page.locator('#report-title')).toBeVisible();
    await expect(page.locator('main')).toContainText(/hypothetical/i);
    await expect(page.locator('main')).toContainText(/14 people/);
    expect(apiCalls).toEqual([]);
  });

  test('has every section, an org chart (with a table alternative) and a card per role with verdict and reason', async ({ page }) => {
    const report = JSON.parse(readFileSync(new URL('../../site/sample/report.json', import.meta.url), 'utf8'));
    await page.goto('/sample/');
    for (const id of ['summary', 'chart', 'roles', 'tools', 'approvals', 'costs', 'sequence', 'gaps', 'notes', 'scope']) await expect(page.locator(`section#${id}`), id).toHaveCount(1);
    const roles = report.roles ?? [];
    expect(roles.length).toBeGreaterThan(0);
    await expect(page.locator('article.role-card')).toHaveCount(roles.length);
    // behaviour, not text: every card has a verdict badge Agent/Hybrid/Human, a reason line and a heading
    for (const card of await page.locator('article.role-card').all()) {
      await expect(card.locator('.badge').first()).toHaveText(/^(Agent|Hybrid|Human)$/);
      await expect(card.getByRole('heading', { level: 3 })).not.toBeEmpty();
      await expect(card.locator('.role-card__summary').first()).toHaveText(/\S{3,}/);
    }
    // a node per role plus the owner at the top, and the table alternative lists the same people
    const nodes = await page.locator('#chart-view .org-node').count();
    expect(nodes).toBeGreaterThanOrEqual(roles.length);
    expect(nodes).toBeLessThanOrEqual(roles.length + 1);
    await page.getByRole('tab', { name: 'Table' }).or(page.getByRole('button', { name: 'Table', exact: true })).first().click();
    await expect(page.locator('#chart-table table')).toBeVisible();
    await expect(page.locator('#chart-table tbody tr')).toHaveCount(roles.length);
  });

  test('org chart branches collapse and expand with the keyboard', async ({ page }) => {
    await page.goto('/sample/');
    const toggle = page.locator('#chart-view button[aria-expanded]').first();
    await toggle.focus();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  test('connectors, approval gates and the 90-day sequence render with content', async ({ page }) => {
    const report = JSON.parse(readFileSync(new URL('../../site/sample/report.json', import.meta.url), 'utf8'));
    await page.goto('/sample/');
    await expect(page.locator('#approvals .gate')).toHaveCount(report.gates.length);
    for (const g of await page.locator('#approvals .gate').all()) await expect(g).toContainText(/Approver/i);
    await expect(page.locator('#tools')).toContainText(/never connects|never connected/i);
    await expect(page.locator('#tools article, #tools li, #tools .card').first()).toBeVisible();
    await expect(page.locator('#sequence ol > li, #sequence .phase, #sequence .card').first()).toBeVisible();
    await expect(page.locator('#sequence')).toContainText(/90-day/i);
  });

  // Bug fix: each #tools li is itself a .card, and .grid>li{display:flex} laid its heading, purpose, chips, scopes and
  // price side by side, so the tool name shrank to a few letters a line ("Loo pN et"). Names must wrap between words.
  for (const width of [360, 1280]) {
    test(`tool names in Recommended tools wrap only between words, and each card stacks vertically, at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/sample/');
      const cards = page.locator('#tools li.card');
      await expect(cards.first()).toBeVisible();
      const problems = await page.evaluate(() => {
        const out = [];
        const lines = (range) => new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
        for (const card of document.querySelectorAll('#tools li.card')) {
          const h = card.querySelector('h4');
          if (!h) { out.push('card without a tool name'); continue; }
          // Every word of the name sits on one line.
          const walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node.textContent ?? '';
            for (const m of text.matchAll(/\S+/g)) {
              const range = document.createRange();
              range.setStart(node, m.index);
              range.setEnd(node, m.index + m[0].length);
              if (lines(range) > 1) out.push(`"${m[0]}" in "${h.textContent}" is split across lines`);
            }
          }
          // The parts of the card stack: the purpose starts below the name, not beside it.
          const purpose = h.nextElementSibling;
          if (purpose && purpose.getBoundingClientRect().top < h.getBoundingClientRect().bottom - 1) out.push(`"${h.textContent}": purpose sits beside the name`);
        }
        return out;
      });
      expect(problems).toEqual([]);
      expect(await cards.count()).toBeGreaterThan(1);
    });
  }

  test('costs: every agent cost is an Estimate with assumptions; wage has series ID and year, or "Wage pending" with no number', async ({ page, isMobile }) => {
    const report = JSON.parse(readFileSync(new URL('../../site/sample/report.json', import.meta.url), 'utf8'));
    await page.goto('/sample/');
    const rows = page.locator('#costs tbody tr');
    await expect(rows.first()).toBeVisible();
    const n = await rows.count();
    expect(n).toBeGreaterThan(0);
    await expect(page.locator('#costs')).toContainText(/derived/i);
    await expect(page.locator('#costs')).toContainText(/173\.33/);
    await expect(page.locator('#costs')).toContainText(/2,080/);
    await expect(page.locator('#costs')).toContainText(/Assumptions/i);
    let published = 0, pending = 0;
    for (let i = 0; i < n; i++) {
      const row = rows.nth(i);
      const est = row.locator('td').first();
      await expect(est, 'cost cell says Estimate to assistive tech').toContainText(/Estimate/);
      await expect(est).toContainText(/\$[\d,.]+/);
      const text = await row.innerText();
      if (/Wage pending/i.test(text)) {
        pending++;
        // no median wage number in a pending row: the only dollar figures are in the agent estimate cell
        const wageCells = await row.locator('td').evaluateAll((tds) => tds.slice(1, 4).map((t) => t.innerText));
        for (const c of wageCells) expect(c, 'pending wage cell must not show a number').not.toMatch(/\d/);
        await expect(row.locator('code')).toHaveCount(0);
      } else {
        published++;
        await expect(row.locator('code'), 'BLS series ID').toHaveText(/^OEUM\d{20}$|^[A-Z0-9]{15,}$/);
        await expect(page.locator('#costs')).toContainText(/\b20\d\d\b/); // data year
        expect(text).toMatch(/\$\d+\.\d{2}/); // median hourly
      }
    }
    const wageRoles = report.economics?.roles ?? [];
    if (wageRoles.length) expect(published + pending).toBe(wageRoles.length);
    // the Estimate label also leads the summary figure
    await expect(page.locator('#summary')).toContainText(/Estimate/);
  });

  test('D-16: no banned cost words in visible claims (controls exempt, D-28)', async ({ page }) => {
    for (const p of ['/', '/sample/', '/crew/', '/how-it-works/', '/resources/', '/guide/', '/diagnose/']) {
      await page.goto(p);
      await page.waitForLoadState('networkidle');
      if (p === '/sample/') await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
      const text = await visibleCopyText(page, 'main');
      expect(text, p).not.toMatch(BANNED);
      expect(await visibleCopyText(page, 'footer'), `${p} footer`).not.toMatch(BANNED);
    }
  });

  test('scope summary prints to one page', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'page.pdf is Chromium-only; layout is viewport independent');
    await page.goto('/sample/');
    await page.waitForLoadState('networkidle');
    // the real button: print triggers window.print(), so stub it and read the class the page sets for the print media
    await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
    await page.locator('#print-scope').click();
    await expect.poll(() => page.evaluate(() => window.__printed)).toBeGreaterThan(0);
    await page.emulateMedia({ media: 'print' });
    await page.evaluate(() => document.body.classList.add('print-summary'));
    const pdf = await page.pdf({ format: 'Letter', printBackground: false });
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    expect(pages, 'scope summary must print on 1 page').toBe(1);
  });

  test('W3-13: a javascript:/data:/http: connector price source is never a link; an https one is', async ({ page }) => {
    const report = JSON.parse(readFileSync(new URL('../../site/sample/report.json', import.meta.url), 'utf8'));
    const bad = ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'http://insecure.example/x', 'JaVaScRiPt:alert(2)', ' javascript:alert(3)', 'vbscript:msgbox(1)',
      'https://user:pw@evil.example/x', '//evil.example/x'];
    const evil = structuredClone(report);
    let n = 0;
    for (const rc of evil.connectors) for (const k of rc.connectors) {
      k.monthlyCostRange = { low: 1, expected: 2, high: 3, source: n === 0 ? 'https://example.com/pricing' : bad[(n - 1) % bad.length], retrievedOn: '2026-12-01' };
      n++;
    }
    expect(n, 'the sample has connectors to attack').toBeGreaterThan(1);
    await page.route('**/sample/report.json', (r) => r.fulfill({ json: evil }));
    await page.goto('/sample/');
    await expect(page.locator('#tools')).toBeVisible();
    const hrefs = await page.locator('main a').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
    for (const h of hrefs) {
      expect(h.trim(), 'no javascript:/data:/vbscript: link').not.toMatch(/^\s*(javascript|data|vbscript):/i);
      expect(h, 'no insecure or credentialed link').not.toMatch(/^http:|@evil|\/\/evil/i);
    }
    // the one good https source is still a link (the guard is not "render nothing")
    await expect(page.locator('#tools a[href="https://example.com/pricing"]')).toHaveCount(1);
  });

  test('injected HTML in a report renders as text, never as markup', async ({ page }) => {
    const report = JSON.parse(readFileSync(new URL('../../site/sample/report.json', import.meta.url), 'utf8'));
    const evil = structuredClone(report);
    const payload = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>';
    evil.business = { ...evil.business, name: payload, summary: payload };
    if (evil.roles?.[0]) { evil.roles[0].title = payload; evil.roles[0].verdictReason = payload; }
    await page.route('**/sample/report.json', (r) => r.fulfill({ json: evil }));
    await page.goto('/sample/');
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
    await expect(page.locator('main img[src="x"]')).toHaveCount(0);
  });
});
