/*
 * 01-glass-tokens.test.mjs — renders 01-glass-tokens.css in Chromium and checks it.
 *
 * What it shows: how to verify a glass material honestly.
 *   - Emulates 6 scenarios: light, dark, light/dark + prefers-reduced-transparency: reduce,
 *     light/dark + prefers-contrast: more (via CDP Emulation.setEmulatedMedia, which supports
 *     prefers-reduced-transparency; Playwright's emulateMedia has no option for it).
 *   - Reads COMPUTED styles (not the source CSS) for the glass bar, the content card and the badges.
 *   - Computes WCAG 2.2 contrast (relative-luminance formula from W3C Understanding 1.4.3).
 *   - For translucent glass, text is checked against the fill composited over pure black AND pure
 *     white backdrops (worst cases; blur only averages backdrop pixels between those extremes).
 *
 * Why it's good: it tests the rule that matters (legible text on the worst backdrop, opaque fallbacks,
 * glass never on content) rather than just "the CSS parses".
 *
 * Run (no repo dependencies; Playwright is preinstalled in the container):
 *   node --test knowledge/ui-designer-apple-liquid-glass/examples/01-glass-tokens.test.mjs
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require(require.resolve('playwright', { paths: [process.env.NODE_PATH || '/usr/lib/node_modules'] }))); }

const css = await readFile(new URL('./01-glass-tokens.css', import.meta.url), 'utf8');

const html = `<!doctype html><html><head><meta name="viewport" content="width=390,viewport-fit=cover">
<style>${css}</style></head><body>
  <nav class="glass" id="bar" style="position:fixed;bottom:0;left:0;right:0;padding:12px">
    <span id="bar-text">Run</span> <span class="secondary" id="bar-secondary">3 of 3 left today</span>
  </nav>
  <article class="surface" id="card">
    <h3 id="card-text">Leasing agent</h3>
    <p class="secondary" id="card-secondary">Estimate: $310–$540 a month</p>
    <span class="badge" id="badge-agent"  style="background:var(--badge-agent-bg);color:var(--badge-agent-fg)">Agent</span>
    <span class="badge" id="badge-hybrid" style="background:var(--badge-hybrid-bg);color:var(--badge-hybrid-fg)">Hybrid</span>
    <span class="badge" id="badge-human"  style="background:var(--badge-human-bg);color:var(--badge-human-fg)">Human</span>
  </article>
</body></html>`;

// ---- WCAG 2.2 contrast math (W3C Understanding SC 1.4.3) ----
function parseColor(str) {
  const m = str.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error(`Unparsed color: ${str}`);
  const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  return { r, g, b, a };
}
const lin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = ({ r, g, b }) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (c1, c2) => { const [hi, lo] = [luminance(c1), luminance(c2)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
const BLACK = { r: 0, g: 0, b: 0, a: 1 };
const WHITE = { r: 255, g: 255, b: 255, a: 1 };
/** Worst-case contrast of text on a (possibly translucent) fill over any backdrop between black and white. */
const worstCase = (text, fill) => Math.min(ratio(text, over(fill, BLACK)), ratio(text, over(fill, WHITE)));

const scenarios = [
  { name: 'light',                    scheme: 'light', rt: 'no-preference', contrast: 'no-preference' },
  { name: 'dark',                     scheme: 'dark',  rt: 'no-preference', contrast: 'no-preference' },
  { name: 'light+reduced-transparency', scheme: 'light', rt: 'reduce',      contrast: 'no-preference' },
  { name: 'dark+reduced-transparency',  scheme: 'dark',  rt: 'reduce',      contrast: 'no-preference' },
  { name: 'light+contrast-more',      scheme: 'light', rt: 'no-preference', contrast: 'more' },
  { name: 'dark+contrast-more',       scheme: 'dark',  rt: 'no-preference', contrast: 'more' },
];

let browser;
const report = [];
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); console.table(report); });

for (const s of scenarios) {
  test(`glass tokens: ${s.name}`, async () => {
    const page = await browser.newPage();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setEmulatedMedia', { features: [
      { name: 'prefers-color-scheme', value: s.scheme },
      { name: 'prefers-reduced-transparency', value: s.rt },
      { name: 'prefers-contrast', value: s.contrast },
    ] });
    await page.setContent(html);

    // Emulation actually took effect
    const mq = await page.evaluate(() => ({
      dark: matchMedia('(prefers-color-scheme: dark)').matches,
      rt: matchMedia('(prefers-reduced-transparency: reduce)').matches,
      more: matchMedia('(prefers-contrast: more)').matches,
    }));
    assert.equal(mq.dark, s.scheme === 'dark');
    assert.equal(mq.rt, s.rt === 'reduce');
    assert.equal(mq.more, s.contrast === 'more');

    const st = await page.evaluate(() => {
      const cs = (id) => getComputedStyle(document.getElementById(id));
      const pick = (id) => { const c = cs(id); return { color: c.color, bg: c.backgroundColor, backdrop: c.backdropFilter, borderTopWidth: c.borderTopWidth }; };
      return Object.fromEntries(['bar', 'bar-text', 'bar-secondary', 'card', 'card-text', 'card-secondary', 'badge-agent', 'badge-hybrid', 'badge-human'].map((id) => [id, pick(id)]));
    });

    const barFill = parseColor(st.bar.bg);
    const cardFill = parseColor(st.card.bg);
    const barText = worstCase(parseColor(st['bar-text'].color), barFill);
    const barSecondary = worstCase(parseColor(st['bar-secondary'].color), barFill);
    const cardText = ratio(parseColor(st['card-text'].color), cardFill);
    const cardSecondary = ratio(parseColor(st['card-secondary'].color), cardFill);
    const badges = ['agent', 'hybrid', 'human'].map((k) => ratio(parseColor(st[`badge-${k}`].color), parseColor(st[`badge-${k}`].bg)));

    report.push({ scenario: s.name, barAlpha: barFill.a, backdrop: st.bar.backdrop,
      barText: barText.toFixed(2), barSecondary: barSecondary.toFixed(2),
      cardText: cardText.toFixed(2), cardSecondary: cardSecondary.toFixed(2),
      badgeMin: Math.min(...badges).toFixed(2) });

    // HIG: no Liquid Glass in the content layer
    assert.equal(cardFill.a, 1, 'content card must be opaque');
    assert.equal(st.card.backdrop, 'none', 'content card must not blur');

    // WCAG 1.4.3 AA: 4.5:1 for body-size text, unrounded, on the worst-case backdrop
    for (const [label, r] of [['bar text', barText], ['bar secondary', barSecondary], ['card text', cardText], ['card secondary', cardSecondary]]) {
      assert.ok(r >= 4.5, `${s.name}: ${label} contrast ${r.toFixed(3)} < 4.5`);
    }
    badges.forEach((r, i) => assert.ok(r >= 4.5, `${s.name}: badge ${i} contrast ${r.toFixed(3)} < 4.5`));

    if (s.rt === 'reduce' || s.contrast === 'more') {
      assert.equal(barFill.a, 1, 'fallback glass must be opaque');
      assert.equal(st.bar.backdrop, 'none', 'fallback glass must not blur');
    } else {
      assert.match(st.bar.backdrop, /blur\(20px\)/, 'default glass blurs');
      assert.ok(barFill.a >= 0.72 && barFill.a < 1, 'default glass is translucent but dense');
    }
    if (s.contrast === 'more') {
      assert.ok(parseFloat(st.bar.borderTopWidth) >= 1, 'increased contrast adds a visible border');
      assert.ok(barText >= 7 && cardText >= 7 && cardSecondary >= 7, 'increased contrast reaches 7:1 (HIG Dark Mode target)');
    }
    await page.close();
  });
}

// Verified: node --test knowledge/ui-designer-apple-liquid-glass/examples/01-glass-tokens.test.mjs
//   → 6 passed, 0 failed (Playwright 1.63 Chromium), 2026-12-11. Worst-case ratios: light glass text 10.05,
//   secondary 6.46; dark glass text 7.45, secondary 4.82; fallbacks opaque with backdrop-filter none;
//   contrast-more ≥ 12.8. Negative control: setting the light glass fill alpha to 0.40 fails
//   ("light: bar text contrast 2.963 < 4.5"), so the check bites.
//   Re-run 2026-12-11 for D-24: 6 passed, same ratios. The "light" and "dark" scenarios use the DEFAULT
//   styles (prefers-reduced-transparency: no-preference, as Safari always reports) and pass 4.5:1 on the
//   worst-case backdrop on their own; the reduced-transparency rules are an extra, not what makes them pass.
