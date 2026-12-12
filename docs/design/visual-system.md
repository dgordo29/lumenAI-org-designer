# LumenAI visual system

Owner: Sable (ui-designer-apple-liquid-glass). Reader: Juno (frontend-engineer), Kit (pwa-mobile-engineer), Wren, Piper.
Files: `site/assets/css/tokens.css`, `site/assets/css/app.css`, `site/assets/css/print.css`, `site/assets/brand/`.
This file is the single visual spec for wave 1 (it covers what `visual-language.md` and `components.md` were planned to hold).
Decisions that bind it: D-24 (opaque role cards; glass on navigation, toolbars, tab bars and sheets only; default glass passes contrast without `prefers-reduced-transparency`), D-16 (estimates, banned words), D-02, D-15.
Sources: Apple HIG Materials, Color, Dark Mode, Typography, Layout, Motion, Accessibility (full links in `knowledge/ui-designer-apple-liquid-glass/docs/`, retrieved 2026-12-11); MDN `backdrop-filter`, `prefers-reduced-transparency`, `prefers-contrast`; WCAG 2.2 SC 1.4.3, 1.4.11, 2.4.11, 2.5.8. The style is original: it evokes translucent, floating controls and uses no Apple assets, icons or marks.

## 1. The idea in one paragraph

Calm, confident, quiet. Content (cards, tables, the chart, the report) sits on crisp opaque surfaces. A thin floating layer of glass holds navigation: the top bar, the bottom tab bar and sheets. One accent (a clear blue) marks the primary action and the selected tab. Verdicts (Agent, Hybrid, Human) use color, an icon shape and a word together. Money is shown as a range labeled Estimate, in neutral ink, never in a "good news" color.

## 2. How to load the CSS (every page)

```html
<link rel="stylesheet" href="/assets/css/tokens.css">
<link rel="stylesheet" href="/assets/css/app.css">
<link rel="stylesheet" href="/assets/css/print.css" media="print">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
```

Rules for Juno (the CSP is `style-src 'self'`):
- No `style="..."` attributes and no `<style>` blocks. Everything is a class or a `data-*` attribute.
- Script may call `el.style.setProperty('--lo', '12')` (CSSOM is allowed under that CSP) but never `setAttribute('style', ...)` or `el.style.cssText = ...` (blocked as inline style).
- No hex or rgb values in new CSS. If a token is missing, ask Sable (through the orchestrator).
- Icons are CSS masks: `<span class="icon icon--check" aria-hidden="true"></span>`. No icon font, no external SVG sprite. The icon takes the text color.
- No theme toggle: the app follows the system (`prefers-color-scheme`), as HIG Dark Mode advises.

## 3. Tokens (`tokens.css`)

Every token is defined for light, dark, and increased contrast (`prefers-contrast: more`). The file is ordered light, dark, no-backdrop-filter fallback, reduced transparency, increased contrast light, increased contrast dark. Do not reorder it.

| Group | Tokens | Notes |
|---|---|---|
| Font | `--font-sans`, `--font-mono` | System stack: SF Pro through `-apple-system` on Apple devices, Segoe UI, Roboto, then `system-ui`. No font files, no CDN. |
| Type scale (rem) | `--text-large-title` 2.125, `--text-title-1` 1.75, `--text-title-2` 1.375, `--text-title-3` 1.25, `--text-headline` 1.0625 (600), `--text-body` 1.0625, `--text-callout` 1, `--text-subhead` 0.9375, `--text-footnote` 0.8125, `--text-caption` 0.75 | Mapped to iOS text styles at Large (34, 28, 22, 20, 17, 17, 16, 15, 13, 12). `h1` grows to 2.75rem from 600 px. Weights used: 500, 600, 700 (and 400). Nothing smaller than 12 px. |
| Space | `--space-1` 4, `-2` 8, `-3` 12, `-4` 16, `-5` 20, `-6` 24, `-7` 32, `-8` 48, `-9` 72 px (in rem) | Page margin `--page-margin`: 16 px, 20 px from 390 px, 24 px from 600 px, 32 px from 1000 px (a LumenAI choice; HIG gives no iOS value). |
| Layout | `--page-max` 68rem, `--reading-max` 42rem, `--target-min` 44px, `--topbar-h` 3.5rem (4rem from 600 px), `--tabbar-h` 4rem | Phone breakpoint logic uses widths only: tab bar below 768 px, header nav from 768 px, org tree and crew row from 900 px. |
| Radius | `--radius-xs` 6, `-chip` 8, `-control` 12, `-card` 20, `-sheet` 28, `-capsule` 999 | Concentric rule: inner = outer minus padding. Card 20 with 12 padding gives 8 (chip). Sheet 28 with 16 padding gives 12 (control). Tab bar radius is half its height, items are half of that minus the 6 px padding. |
| Motion | `--motion-fast` 150 ms, `--motion-base` 240 ms, `--ease-standard`, `--ease-spring` | Everything under 300 ms. All animation ends under `prefers-reduced-motion: reduce` (see 7). |
| Surfaces | `--color-bg`, `--color-surface`, `--color-surface-sunken`, `--color-surface-elevated`, `--color-bg-glow`, `--color-scrim` | Cards and tables use `--color-surface` (opaque). Sheets in dark mode use the lighter `--color-surface-elevated`. |
| Text | `--color-text`, `--color-text-secondary` | Secondary is for supporting text and still passes 4.5:1 everywhere. There is no tertiary text color on purpose. |
| Lines | `--color-border` (decorative hairline), `--color-control-border` (3:1, for inputs and outlined buttons), `--color-border-strong` | Never use `--color-border` alone to mark a control. |
| Accent | `--color-accent`, `--color-accent-strong`, `--color-on-accent`, `--color-accent-soft`, `--color-focus` | One accent. Text on accent uses `--color-on-accent`. |
| Status | `--color-danger`, `--color-on-danger`, and `-bg`/`-fg` pairs for danger, success, warning, info | Always paired with an icon (see `.status`, `.banner`). |
| Verdict badges | `--badge-agent-bg/-fg`, `--badge-hybrid-bg/-fg`, `--badge-human-bg/-fg` | Use `.badge--agent/-hybrid/-human`; never use the tokens directly for a verdict. |
| Diff | `--diff-add-bg/-fg`, `--diff-del-bg/-fg` | Used with a `+` or `-` sign in the gutter. |
| Glass | `--glass-fill`, `--glass-fill-sheet`, `--glass-blur`, `--glass-saturate`, `--glass-edge`, `--glass-hairline`, `--glass-shadow`, `--glass-text`, `--glass-text-secondary`, `--glass-border` | Used only by `.topbar`, `.tabbar`, `.sheet`, `.glass`. Never on a card. |
| Shadow | `--shadow-1` (card), `--shadow-2` (toast, composer) | Gentle depth. Removed in print. |

### Glass materials

One variant only: "regular" (blur 20 px, saturate 160%, fill alpha 0.80 light / 0.86 dark; sheets 0.92 / 0.94). No clear glass: our backdrops are text, not photos (HIG Materials).

| Fallback | Trigger | Result |
|---|---|---|
| Default | none (this is what Safari and iPhone users get) | Dense translucent fill. Passes AA on a pure black or pure white backdrop (section 9). |
| No `backdrop-filter` | `@supports not (backdrop-filter: blur(1px))` | Solid `--color-surface-elevated`. |
| Reduce Transparency | `prefers-reduced-transparency: reduce` (Chromium only, Safari ignores it) | Solid fill, no blur, no glass shadow. A bonus, not the safety net (D-24). |
| Increase Contrast | `prefers-contrast: more` (works on iOS Safari) | Solid fill, 1 px strong border, secondary text becomes primary ink, darker accent. |
| Low-end phone | `<html data-glass="solid">` set by script | Solid fill, no blur, a plain shadow. Kit sets it after measuring scroll performance (for example `navigator.hardwareConcurrency <= 4` or a janky-frame check). Ask Sable for new thresholds, not new colors. |

Rules: do not put `opacity`, `filter` or `will-change: opacity` on any ancestor of a glass bar (it becomes a backdrop root and the blur sees nothing). Do not stack glass on glass (the tab bar and a sheet never overlap: the sheet's scrim covers the tab bar). Do not put accent-colored text on the default glass in light mode: it measures 3.61:1. The selected tab and header link use a solid accent pill with `--color-on-accent`, which is why they are solid.

## 4. Page shell (copy this)

```html
<body>
  <a class="skip-link" href="#main">Skip to content</a>

  <header class="topbar">
    <div class="topbar__inner">
      <a class="brand" href="/">
        <img class="brand__mark" src="/assets/brand/logo-mark.svg" alt="" width="32" height="32">
        <span>LumenAI <span class="brand__sub">Org Designer</span></span>
      </a>
      <nav class="topbar__nav" aria-label="Main">
        <ul>
          <li><a href="/sample/" aria-current="page">Sample report</a></li>
          <li><a href="/diagnose/">Diagnose</a></li>
          <li><a href="/crew/">Meet the crew</a></li>
          <li><a href="/how-it-works/">How it works</a></li>
          <li data-nav="resources"><a href="/resources/">Resources</a></li>
          <li data-nav="guide"><a href="/guide/">Guide</a></li>
          <li data-nav="agents"><a href="/console/">Agents</a></li><!-- super_admin only: Juno hides it for everyone else -->
        </ul>
      </nav>
      <div class="topbar__actions">
        <a class="btn btn--sm" href="/signin/">Sign in</a>
      </div>
    </div>
  </header>

  <main id="main" class="page" tabindex="-1">
    <!-- page content -->
  </main>

  <footer class="site-footer">
    <div class="site-footer__inner">
      <nav aria-label="Footer">
        <ul class="footer-links">
          <li><a href="/how-it-works/">How it works</a></li>
          <li><a href="/resources/">Resources</a></li>
          <li><a href="/guide/">Guide</a></li>
          <li><a href="/crew/">Meet the crew</a></li>
        </ul>
      </nav>
      <p>We scope where AI agents could help and what they would cost. We don't connect to your systems.</p>
    </div>
  </footer>

  <nav class="tabbar" aria-label="Primary">
    <ul>
      <li><a href="/sample/" aria-current="page"><span class="icon icon--sample" aria-hidden="true"></span>Sample</a></li>
      <li><a href="/diagnose/"><span class="icon icon--run" aria-hidden="true"></span>Diagnose</a></li>
      <li><a href="/crew/"><span class="icon icon--crew" aria-hidden="true"></span>Crew</a></li>
      <li><a href="/console/"><span class="icon icon--agents" aria-hidden="true"></span>Agents</a></li>
    </ul>
  </nav>

  <div class="toast-region" role="region" aria-label="Notifications" aria-live="polite"></div>
</body>
```

- Tab bar: at most 5 items; labels stay visible (12 px, semibold); the selected item uses `aria-current="page"`. It is hidden from 768 px, where `.topbar__nav` takes over. The `Agents` item and the header link appear only for a signed-in `super_admin`.
- The bars never hide focus: `html` has `scroll-padding` for both bars (WCAG 2.4.11). If you add another sticky element, extend `scroll-padding` through Sable.
- Safe areas: the top bar pads `env(safe-area-inset-top)`, the tab bar floats `env(safe-area-inset-bottom)` above the edge, and `body` gets bottom padding on phones.
- Do not collapse the title or shrink the tab bar on scroll in this release (it needs script and must be off with reduced motion). A large title is just an `h1` in `.hero` or `.page`.
- Top bar fit (no wrapping). Links, buttons and the brand are `white-space: nowrap`; the bar is `flex-wrap: nowrap`. To make five links fit, the bar adapts by width, with no script:

  | Width | Brand | Header links | Buttons |
  |---|---|---|---|
  | 320-359 px | mark + "LumenAI" | hidden (tab bar) | Menu + Sign in, tighter padding |
  | 360-519 px | mark + "LumenAI" | hidden (tab bar) | Menu + Sign in |
  | 520-767 px | mark + "LumenAI Org Designer" | hidden (tab bar) | Menu + Sign in |
  | 768-899 px | mark only (name kept for screen readers) | 15 px, 10 px side padding | Sign in |
  | 900-999 px | mark + "LumenAI" | 15 px, 12 px padding | Sign in |
  | 1000 px and up | mark + "LumenAI" | all seven links, 15 px, 12 px padding | Sign in or Account |

  Revised after the full UI review: the header now has seven links (Sample report, Diagnose, Meet the crew, How it works, Resources, Guide, Agents for admins), not five. Below 1000 px `Resources` and `Guide` are hidden by CSS (`[data-nav]`); they stay in the footer and the Menu sheet. The "Org Designer" sub-title shows only at 520-767 px. Fit is estimated from text widths (about 690 px of links at 15 px in 936 px of room at 1000 px), not measured in a browser. Piper should check 320, 390, 768, 900, 1000 and 1280 px (and 200% text) for no wrapped label and no horizontal scroll, with and without the Agents link.
- Tab bar vs header labels: the tab bar is short on purpose (Sample, Diagnose, Crew, Agents; the fifth slot never exists) because 12 px labels sit under icons. The header uses the longer names (Sample report, Meet the crew). Same destinations, same order. If Wren wants them identical, the tab bar fits "Sample report" only at 12 px on two lines, which I advise against.
- `.btn--flush` (with `.btn--quiet`) pulls a text-like quiet button to the page edge so it lines up with headings: `btn btn--quiet btn--flush` ("All agents", "New chat", "Back to chat", "Show password", "Forgot password?"); add `btn--sm` too where used.
- Footer: `.footer-groups` lays the three link groups in columns from 600 px; the footer text column now lines up with the page column.
- `.list-plain` is the list reset for `ul` and `ol` (no bullets, no margin, no padding). Write `<ul class="list-plain" role="list">`; add `stack` (and `stack--sm`) for spacing. Keep `role="list"`: Safari/VoiceOver can stop announcing a list when `list-style: none` is set (from memory of WebKit behavior; not in the knowledge folder, so keep the attribute, it is harmless).

### 4.1 Back chevron and collapsing large title (not built)

Neither exists yet. Verdict for a web PWA:

- **Collapsing large title: not needed.** Its job in a native app is to keep context while the title shrinks into the bar. Our pages are short and the bar already carries the brand, so the `h1` can simply scroll away. A scroll-driven collapse adds script, an animation to switch off under reduced motion, and a focus-obscured risk (WCAG 2.4.11) for no gain. Revisit only if report pages get long enough that readers lose track of where they are. If so: when the `h1` leaves the viewport (an `IntersectionObserver`, not a scroll listener), the bar shows the page title in `--text-headline`; the swap is a plain text change, with no animation when reduced motion is on.
- **Back chevron: needed only in one case.** In the browser, the browser's Back button does the job. In an installed app (`<html data-display="standalone">`, set by `pwa.ts`) there is no browser chrome, and iOS has no hardware Back, so drill-down pages need an on-screen way back. Drill-down pages today: a saved report opened from My reports, and a proposal opened from the Agents list. Everything else is a top-level page reachable from the tab bar and header.
  Spec, for when Juno builds it:
  - A real link to the parent page (`<a class="back" href="/reports/">`), never `history.back()`, so it works after a reload or a deep link.
  - Shown only when `html[data-display="standalone"]` and the page is a drill-down. Hidden in the browser.
  - Placed first inside `.topbar__inner`; the brand collapses to its mark beside it. Label is the parent page name ("My reports"), not the word "Back", with a left-pointing chevron before it (the existing chevron icon rotated 90 degrees, mirrored in right-to-left). 44 px high, capsule hover state like `.topbar__nav a`, `white-space: nowrap`, text `--glass-text-secondary` (7.02 light / 7.49 dark on the bar).
  - Do not hijack the iOS edge-swipe (no custom gesture); the control is a link, so no dragging is needed (WCAG 2.5.7).
  I have not verified whether iOS Safari standalone mode offers an edge-swipe back for in-app navigation; Kit should confirm before we rely on it either way.

## 5. Components

### 5.1 Buttons

```html
<button class="btn btn--primary" type="submit">Run diagnostic</button>
<button class="btn" type="button">View as table</button>
<button class="btn btn--quiet" type="button">Cancel</button>
<button class="btn btn--danger" type="button">Reject</button>
<button class="btn btn--primary btn--block" type="button" aria-busy="true">Working…</button>
<a class="btn" href="/sample/"><span class="icon icon--sample" aria-hidden="true"></span>See the sample report</a>
<button class="btn btn--icon" type="button" aria-label="Print scope summary"><span class="icon icon--print" aria-hidden="true"></span></button>
```

| State | Look |
|---|---|
| Default | Capsule, 44 px high, 1 px `--color-control-border` (primary has none, a soft shadow instead) |
| Hover | Tinted `--color-accent-soft` (primary darkens to `--color-accent-strong`) |
| Focus | 3 px `--color-focus` ring, 2 px offset (all themes; passes 3:1 on surface, page and glass) |
| Pressed | Scale 0.97 over 150 ms (off with reduced motion) |
| Disabled | Half opacity, no pointer events. Prefer `aria-disabled="true"` plus a visible reason when the reason matters (for example the offline notice). |
| Loading | `aria-busy="true"` shows a ring; change the label to "Working…" so reduced motion still reads |
| Error | Buttons do not change. Show a `.banner--error` or `.field__error`. |

One primary button per screen. Verb plus object, sentence case. `.btn--sm` (36 px) is only for dense places such as the top bar and diff headers. Icon-only buttons need `aria-label`.

### 5.2 Fields

```html
<form class="form" novalidate>
  <div class="field">
    <label class="field__label" for="industry">Industry</label>
    <select class="select" id="industry" name="industry"><option>Property management</option></select>
  </div>
  <div class="form__row">
    <div class="field">
      <label class="field__label" for="headcount">Number of employees</label>
      <input class="input" id="headcount" name="headcount" type="number" inputmode="numeric" min="1">
    </div>
    <div class="field field--invalid">
      <label class="field__label" for="metro">Florida metro</label>
      <select class="select" id="metro" name="metro" aria-invalid="true" aria-describedby="metro-err"><option value="">Choose a metro</option></select>
      <p class="field__error" id="metro-err">Choose the metro closest to your business.</p>
    </div>
  </div>
  <div class="field">
    <label class="field__label" for="desc">Who does what?</label>
    <p class="field__hint" id="desc-hint">Describe your team and a typical week in plain words. 80 to 6,000 characters.</p>
    <textarea class="textarea" id="desc" name="desc" aria-describedby="desc-hint desc-count"></textarea>
    <p class="field__count" id="desc-count">0 of 6,000</p>
  </div>
  <button class="btn btn--primary btn--block" type="submit">Run diagnostic</button>
</form>
```

- Visible labels always; hints under the label; errors under the field with `aria-describedby`, and the typed value is kept (3.3.7). The error text has an alert icon, so it is never color alone.
- Sign-in: `autocomplete="email"`, `"current-password"`, `"new-password"`; allow paste. "Continue with Google" is a plain `.btn` with text (no Google logo drawn by us). Separate it from the form with `<p class="divider">or</p>`.
- Segmented control (Chart | Table): `<div class="segmented" role="group" aria-label="View"><button type="button" aria-pressed="true">Chart</button><button type="button" aria-pressed="false">Table</button></div>`. The selected segment is a solid accent pill with bold white text.
- Checkbox: `<label class="check"><input type="checkbox"> I understand this is an estimate</label>`.

### 5.3 Banners, status, chips

```html
<div class="banner banner--sample" role="note">
  <div class="banner__body">Sample report for a hypothetical 14-person property management company.</div>
</div>
<div class="banner banner--warn" role="status"><div class="banner__body">You have 2 live runs left today. Runs reset at midnight Eastern.</div></div>
<div class="banner banner--error" role="alert"><div class="banner__body">Step 3 took too long. Tap Resume to continue.</div></div>

<span class="status status--ok">Done</span>
<span class="status status--busy">Working</span>
<span class="status status--wait">Waiting</span>
<span class="status status--error">Couldn't finish</span>
<span class="chip chip--mono">claude-sonnet-5-5</span>
<span class="chip chip--warn">Unverified connector</span>
```

Always use a `.status--*` modifier (the icon comes from it). Variants: `banner--sample`, `--warn`, `--error`, `--success`; default is info. Errors say what happened and what to do next, no codes.

### 5.4 Verdict badge (Agent, Hybrid, Human)

```html
<span class="badge badge--agent">Agent</span>
<span class="badge badge--hybrid">Hybrid</span>
<span class="badge badge--human">Human</span>
```

The CSS draws the icon (`::before`): Agent = filled diamond, Hybrid = half-filled circle, Human = outlined person. Never write the badge without its word. Hybrid means "agent drafts, a human approves". Badges are not interactive (24 px high is allowed). Under increased contrast each badge gains a 1 px outline.

### 5.5 Role card (opaque; D-24)

```html
<article class="card role-card" aria-labelledby="role-leasing">
  <div class="role-card__head">
    <span class="badge badge--agent">Agent</span>
    <span class="role-card__dept">Leasing</span>
  </div>
  <div>
    <h3 class="role-card__title" id="role-leasing">Leasing agent</h3>
    <p class="role-card__summary">Answers rental inquiries and books showings. A person approves lease terms.</p>
  </div>
  <div class="role-card__cost">
    <p class="estimate-label">Estimate</p>
    <p class="estimate-range" aria-label="Estimated agent cost, $310 to $540 a month">$310–$540 a month</p>
    <p class="wage-line">Median local wage for these task hours: $1,420 a month
      (derived from the BLS median hourly wage, <code>{seriesId}</code>, May 2025).</p>
  </div>
  <details class="disclosure">
    <summary>Assumptions</summary>
    <div class="disclosure__body">
      <dl class="kv">
        <dt>Model</dt><dd>Claude Sonnet 5.5</dd>
        <dt>Tasks per month</dt><dd>…</dd>
        <dt>Wage source</dt><dd>BLS OEWS median hourly, series <code>{seriesId}</code>, data year 2025</dd>
      </dl>
    </div>
  </details>
  <div class="role-card__actions">
    <a class="btn btn--sm" href="#gates-leasing">2 approval gates</a>
  </div>
</article>
```

- The sample figures above are layout placeholders. Real numbers come from `economics.ts` and the snapshot.
- Human verdict: replace `.role-card__cost` with `<p class="role-card__summary">Stays with your team.</p>` (no cost for an agent that wouldn't exist).
- Missing wage: the `.wage-line` says why and shows the fallback, never blank. Lower-fidelity source: end the line with "(lower-fidelity source)".
- Cost always reads as an estimate: the `Estimate` label, a range, assumptions one tap away. No single "savings" number, no green.
- Grid: put role cards in `<div class="grid grid--2">` (or `grid--3` for wide pages). At 200% text the card stacks naturally; the action buttons go full width below 340 px.
- Skeleton: same size blocks using `.skeleton` (see 5.14).

### 5.6 Cost comparison table and range bar

```html
<section aria-labelledby="costs-h">
  <h2 id="costs-h">Estimated agent cost next to the local wage</h2>
  <p class="muted small">All agent figures are estimates. Monthly and annual wages are derived from the BLS median hourly wage (hourly × 173.33 and × 2,080).</p>
  <div class="table-wrap" role="region" aria-labelledby="costs-h" tabindex="0">
    <table class="table table--stack">
      <thead><tr><th scope="col">Role</th><th scope="col" class="num">Agent estimate / month</th><th scope="col" class="num">Median wage for these hours / month (derived)</th><th scope="col">BLS series and year</th></tr></thead>
      <tbody>
        <tr>
          <th scope="row">Leasing agent</th>
          <td class="num" data-label="Agent estimate">$310–$540</td>
          <td class="num" data-label="Median local wage">$1,420</td>
          <td data-label="BLS series"><code>{seriesId}</code>, 2025</td>
        </tr>
      </tbody>
    </table>
  </div>
</section>

<!-- per role, inside a card: a bar. Script sets three numbers 0 to 100 (percent of the shared scale). -->
<div class="range-bar" role="img" aria-label="Agent estimate $310 to $540 a month; local wage for these hours $1,420 a month">
  <span class="range-bar__agent"></span>
  <span class="range-bar__wage"></span>
</div>
<p class="range-legend"><span class="is-agent">Agent estimate (range)</span><span class="is-wage">Median wage for these hours</span></p>
```

```js
bar.style.setProperty('--lo', '12');   // left edge of the agent range, percent of the scale
bar.style.setProperty('--hi', '28');   // right edge
bar.style.setProperty('--wage', '70'); // wage marker
```

- `table--stack` turns rows into labeled blocks below 600 px (each `td` needs `data-label`). Keep the real `<table>` markup. The wrapper is a focusable scroll region so wide tables stay reachable on a keyboard.
- Numbers are printed next to every bar and the table repeats them (no information in color or length alone). The agent range is a capsule, the wage a tick with a diamond: different shapes, not different hues.
- Label units: "a month". Use an en dash in ranges. Never "save".

### 5.7 Org chart (nested list, table alternative)

```html
<section aria-labelledby="chart-h">
  <div class="cluster cluster--between">
    <h2 id="chart-h">Org chart</h2>
    <div class="segmented" role="group" aria-label="View">
      <button type="button" aria-pressed="true">Chart</button>
      <button type="button" aria-pressed="false">Table</button>
    </div>
  </div>
  <div class="card orgchart" id="chart-view">
    <ul class="org-tree">
      <li>
        <a class="org-node" href="#role-owner">
          <span class="badge badge--human">Human</span>
          <span class="org-node__title">Owner and broker</span>
          <span class="org-node__meta">SOC 11-9141</span>
        </a>
        <ul>
          <li>
            <a class="org-node" href="#role-leasing">
              <span class="badge badge--agent">Agent</span>
              <span class="org-node__title">Leasing agent</span>
              <span class="org-node__meta">2 gates · 3 connectors</span>
            </a>
          </li>
        </ul>
      </li>
    </ul>
  </div>
  <!-- table view: use the .table-wrap/.table markup from 5.6 with columns Role, Staffing, SOC title, Approval gates, Connectors; toggled with the hidden attribute -->
</section>
```

Phone: an indented outline with connector lines. From 900 px: a tree centered, scrolls sideways inside the card if wide (the scroll area gets `tabindex="0"` in the script). Nodes may be `<a>`, `<button>` or `<div>`. The tree comes from `reportsTo` in code. Nodes are opaque and carry badge, title and one meta line; the badge always includes its word. If you add `role="tree"`, you must add arrow-key handling; the plain nested list needs none.

### 5.8 Live crew view

```html
<section class="crew-run" aria-labelledby="run-h">
  <h2 id="run-h">Your diagnostic is running</h2>
  <p class="sr-only" id="run-live" role="status" aria-live="polite">Step 2 of 5: Org Designer is working.</p>
  <progress class="progress" max="5" value="1" aria-label="Crew progress">1 of 5</progress>

  <ol class="crew-steps">
    <li class="crew-step" data-state="done">
      <span class="crew-step__avatar"><img src="/assets/brand/crew/margo.svg" alt="" width="56" height="56"></span>
      <span class="crew-step__name">Margo</span>
      <span class="crew-step__body">
        <span class="crew-step__role">Process Archaeologist</span>
        <span class="crew-step__status">Done</span>
      </span>
    </li>
    <li class="crew-step" data-state="working"> … Felix, Org Designer … <span class="crew-step__status">Working</span></li>
    <li class="crew-step" data-state="waiting"> … Bridget … <span class="crew-step__status">Waiting</span></li>
    <!-- Grace (Approval Officer), Penny (Unit Economist) -->
  </ol>
</section>
```

`data-state` values and what they show:

| State | Ring | Status text (you write it) | Icon (CSS) | Motion |
|---|---|---|---|---|
| `waiting` | dashed neutral, avatar grayed | Waiting | clock | none |
| `working` | solid accent | Working | spinning ring | soft pulse on the avatar |
| `handoff` | solid green (done) | Passing to Bridget | arrow | a dot travels down (phone) or across (900 px+) the connector to the next step |
| `done` | solid green | Done | check | none |
| `error` | solid red | Couldn't finish | alert | none |

- Set `handoff` on the finished step for about 1 s while the next step flips to `working`, then set it to `done`.
- State is never color alone: the status line has an icon and a word, and waiting has a dashed ring.
- With reduced motion: no spin, no pulse, no travelling dot; the connector turns accent for `handoff`, and the status text still changes. Announce changes in the `role="status"` region ("Step 2 of 5: Org Designer done"), not by moving focus; move focus to the report heading when the run completes.
- Crew avatars: `site/assets/brand/crew/{margo,felix,bridget,grace,penny}.svg`, abstract glyphs, decorative (`alt=""`).
- Meet the crew cards (static page): `<article class="card crew-card"><img class="crew-avatar" src="/assets/brand/crew/margo.svg" alt="" width="72" height="72"><div><h3>Margo</h3><p class="muted">Process Archaeologist · AI agent</p><p>…personality…</p></div></article>`. Say plainly they are AI agents.

### 5.9 90-day hiring sequence (timeline)

```html
<section aria-labelledby="plan-h">
  <h2 id="plan-h">90-day sequence for adding agents</h2>
  <ol class="timeline">
    <li class="timeline__phase">
      <span class="timeline__marker" aria-hidden="true">1</span>
      <div class="timeline__head"><h3 class="timeline__title">Start with low-risk work</h3><p class="timeline__range">Days 1–30</p></div>
      <div class="card">
        <ul class="timeline__tasks"><li>Pilot the leasing agent on inquiries only. A person approves every reply.</li></ul>
      </div>
    </li>
    <!-- phases 2 (Days 31–60) and 3 (Days 61–90) -->
  </ol>
</section>
```

Approval gates inside a phase use `<div class="gate"><div><p class="gate__title">Lease terms</p><p class="gate__text">A person approves before anything is sent.</p></div></div>` (human icon, amber ink).

### 5.10 Diff view and proposals (Agents page)

```html
<article class="card proposal" aria-labelledby="p1">
  <div class="cluster cluster--between">
    <h3 class="card__title" id="p1">Update the leasing agent's tone</h3>
    <span class="status status--busy">Waiting for you</span>
  </div>
  <div class="diff">
    <div class="diff__file">.claude/agents/frontend-engineer.md</div>
    <div class="diff__body" role="region" aria-label="Changes to frontend-engineer.md" tabindex="0">
      <div class="diff__hunk">@@ -12,3 +12,4 @@</div>
      <div class="diff__line"><span class="diff__no">12</span><span class="diff__sign"> </span><code class="diff__code">Keep sentences short.</code></div>
      <div class="diff__line diff__line--del"><span class="diff__no">13</span><span class="diff__sign" aria-hidden="true">-</span><code class="diff__code"><span class="sr-only">Removed: </span>Use a formal tone.</code></div>
      <div class="diff__line diff__line--add"><span class="diff__no">13</span><span class="diff__sign" aria-hidden="true">+</span><code class="diff__code"><span class="sr-only">Added: </span>Use a warm, plain tone.</code></div>
    </div>
  </div>
  <div class="proposal__actions">
    <button class="btn btn--primary" type="button">Approve</button>
    <button class="btn" type="button">Reject</button>
  </div>
</article>
```

Monospace, tinted lines plus a `+` / `-` sign (never tint alone), screen-reader text for added and removed lines, horizontal scroll for long lines (no wrapping). Approve is primary; Reject is the plain secondary (a destructive confirmation would use `.btn--danger`). If a re-sign-in is required, show a `.banner--warn` with the reason (D-40).

Agent list: `<article class="card agent-card"><div class="agent-card__head"><span class="avatar" aria-hidden="true">Q</span><div><h3 class="card__title">Quill</h3><p class="muted small">meta-agent</p></div></div><div class="agent-card__meta"><span class="chip chip--mono">sonnet</span></div><p>Personality line.</p><details class="disclosure"><summary>Knowledge</summary><div class="disclosure__body">…</div></details><a class="btn" href="…">Chat with Quill</a></article>` inside `.grid.grid--2`.

### 5.11 Chat

```html
<section class="chat" aria-labelledby="chat-h">
  <h2 id="chat-h">Chat with Quill</h2>
  <ul class="chat__list" role="log" aria-live="polite" aria-label="Conversation">
    <li class="bubble bubble--user"><p>Tighten the intro.</p></li>
    <li class="bubble bubble--agent"><p class="bubble__meta">Quill</p><p>Here is a proposal.</p></li>
    <li class="bubble bubble--agent" aria-label="Quill is typing"><span class="typing" aria-hidden="true"><i></i><i></i><i></i></span></li>
  </ul>
  <form class="chat__composer">
    <label class="sr-only" for="msg">Message</label>
    <textarea class="textarea" id="msg" rows="1"></textarea>
    <button class="btn btn--primary" type="submit">Send</button>
  </form>
</section>
```

The composer is an opaque card stuck above the tab bar (it is not glass: two glass layers would stack). A proposal in the chat is a `.proposal` card in place of a bubble.

### 5.12 Toast

```html
<div class="toast toast--success" role="status"><p class="toast__body">Your report is ready.</p>
  <button class="icon-btn" type="button" aria-label="Dismiss"><span class="icon icon--close" aria-hidden="true"></span></button></div>
```

Toasts never auto-dismiss (HIG cognitive guidance; run results matter). They are opaque, sit above the tab bar, and have a close button. Variants: `toast--success`, `toast--error`, default info.

**PWA update toast (`.pwa-toast`, built by `src/web/pwa.ts`).** Markup is fixed by that file: `div.pwa-toast[role=status]` holding `span.pwa-toast__message`, `button.pwa-toast__action` (Reload to update) and `button.pwa-toast__dismiss` (Dismiss), appended to `<body>`; Juno adds no classes. Opaque `--color-surface-elevated` (not glass: it is content-like text with actions, D-24), fixed above the tab bar on phones and bottom center from 768 px. When a regular `.toast` is also on screen it moves up 5.5 rem so the two don't overlap (`:has()`). Reload is a solid accent capsule, Dismiss a quiet accent capsule; both 44 px. The message and buttons wrap at 320 px and at 200% text. States: default, hover, pressed (scale 0.97, off under reduced motion), focus (3 px ring); no disabled or loading state (Reload reloads the page). Under `prefers-contrast: more` the border is solid ink and Dismiss gains an outline; in forced colors every part gets a `CanvasText` border. Hidden in print.

### 5.13 Sheets (sign in, install, assumptions detail)

```html
<dialog class="sheet" aria-labelledby="sheet-t">
  <div class="sheet__grabber" aria-hidden="true"></div>
  <div class="sheet__header">
    <h2 class="sheet__title" id="sheet-t">Install LumenAI</h2>
    <button class="btn btn--quiet btn--sm" type="button" data-close>Done</button>
  </div>
  <div class="sheet__body prose"><p>Open the Share menu in Safari, then choose Add to Home Screen.</p></div>
</dialog>
```

Use `dialog.showModal()`; Esc and Done both close it; there is always a visible close button (the grabber is decoration, no drag needed, WCAG 2.5.7). On phones the sheet floats inset 8 px from the edges with a 28 px radius; from 600 px it centers. Use `class="sheet sheet--full"` for long forms: it turns fully opaque. Return focus to the opener on close. Do not place another glass element inside.

**PWA install sheet (`.pwa-sheet`, built by `src/web/pwa.ts`).** A `<dialog class="pwa-sheet">` with `div.pwa-sheet__grabber`, an `h2`, an `ol` of steps and `button.pwa-sheet__done`; no other classes are needed. It is the same glass as `.sheet` (same fill, blur, radius, scrim and fallbacks: solid for no `backdrop-filter`, reduced transparency, increased contrast and `data-glass="solid"`), so the contrast rows for "Sheet text" in section 9 apply. Layout: grabber, title (`--text-title-3`, bold), numbered steps (native `ol` numbering, 16 px, bold markers), then Done as a solid accent capsule, full width on phones and right-aligned from 600 px. Concentric radii: sheet 28, 16 padding, so inner controls are capsules or radius 12. Esc and Done both close it (pwa.ts calls `showModal()`).

### 5.14 Skeletons, empty and error states

```html
<div class="card" aria-busy="true"><span class="skeleton skeleton--title"></span><span class="skeleton skeleton--medium"></span><span class="skeleton skeleton--block"></span></div>

<div class="state">
  <span class="state__icon"><span class="icon icon--info icon--lg" aria-hidden="true"></span></span>
  <h2 class="state__title">No reports yet</h2>
  <p class="state__text">Run a diagnostic and your report will appear here.</p>
  <a class="btn btn--primary" href="/diagnostic/">Run diagnostic</a>
</div>

<div class="state state--error" role="alert">
  <span class="state__icon"><span class="icon icon--alert icon--lg" aria-hidden="true"></span></span>
  <h2 class="state__title">You're offline</h2>
  <p class="state__text">Live diagnostics need a connection. The sample report still works.</p>
  <a class="btn" href="/sample/">Open the sample report</a>
</div>
```

The shimmer stops under reduced motion (the blocks stay as flat placeholders).

### 5.15 Content pages (Meet the Crew, How it works, Resources, Guide)

```html
<main id="main" class="page page--narrow">
  <div class="hero">
    <p class="eyebrow">How it works</p>
    <h1>Five AI agents scope your org chart</h1>
    <p class="lead">We scope where AI agents could help and what they would cost. We don't connect to your systems.</p>
    <div class="cta-row"><a class="btn btn--primary" href="/diagnostic/">Run diagnostic</a><a class="btn" href="/sample/">See the sample report</a></div>
  </div>
  <div class="prose">…h2, p, ul, ol, code…</div>
  <ol class="steps"><li><div><h3>Describe your business</h3><p class="muted">…</p></div></li></ol>
</main>
```

Report summary figures: `<div class="grid grid--3"><div class="card kpi"><p class="kpi__label">Roles an agent could staff</p><p class="kpi__value">6</p><p class="kpi__note">of 14 roles</p></div>…</div>`. Never a "savings" figure (D-16).

### 5.16 Scope summary and printing

- `print.css` loads with `media="print"`. In print it removes the bars, buttons, sheets and toasts, uses white paper, black ink and gray rules, avoids splitting cards and table rows, and keeps each badge's icon, word and outline.
- One page: put `<section class="scope-summary print-only">` as a direct child of `<main>`. It holds the company line, a two-column body (`.scope-summary__cols`) with roles and verdicts (use `.table`), approval gates, the 90-day sequence in three lines, and `.scope-summary__note` for the estimate disclaimer, wage source and data year. Wrap the rest of the report in `.report-full` if it is not already a direct child of `main`.
- Script: on the "Print scope summary" button, `document.body.classList.add('print-summary'); window.print();` and remove the class on `afterprint`. On `beforeprint`, set `open` on every `details`. Plain Ctrl/Cmd+P prints the whole report instead.
- Size: it uses 10.5 pt text, `@page` margin 0.5 in, no fixed paper size, so Letter and A4 both work. The summary is capped to 10 in of height; Piper should check it fits one page in Chromium and WebKit with the longest sample (Bayside Keys).

## 6. Do and don't

| Do | Don't |
|---|---|
| Glass on the top bar, tab bar and sheets | Glass on cards, role cards, tables, chart nodes, banners, toasts or the composer |
| One accent; solid accent pill for selected state | Tint several controls; accent-colored text on light-mode glass |
| Color, icon and word on every badge and status | A colored dot alone; red and green as the only difference |
| Cost as a range labeled Estimate with assumptions one tap away | A single big number, a "good" green, or any D-16 banned word in a claim |
| `--color-text-secondary` for support text | Gray text below 4.5:1, or light font weights |
| Concentric radii; 44 px targets | Mixed radii in one component; targets under 24 px (36 px only for `.btn--sm`) |
| `data-state`, classes and CSSOM custom properties | Inline `style` attributes or `<style>` (CSP) |
| `rem` sizes so browser text scaling works | Fixed px font sizes; `maximum-scale` or `user-scalable=no` |
| Respect `prefers-reduced-motion` (already in the CSS) | Looping glow, pulsing glass, animated blur |
| Fade between states | Page-wide gradients behind data; full-bleed photos |

## 7. Motion

Durations 150 ms (press, hover) and 240 ms (sheet, toast). Springs only on toasts. Reduced motion: every animation and transition is cut to about 0 ms, the spinner and pulse stop, the handoff dot is hidden (the connector turns accent), skeleton shimmer is hidden, sheets appear without sliding, press scale is off. Run progress is always readable as text. Nothing blocks input while it animates. Glass is never faded in or out (no animated blur).

## 8. Accessibility checklist for the build

- Contrast: section 9. Text 4.5:1, UI parts 3:1, measured on the worst-case backdrop for glass.
- Targets: all controls 44 px except `.btn--sm` (36 px), the diff/segmented parts (38 px), all above 24 px (WCAG 2.5.8).
- Focus: 3 px ring in `--color-focus`, 2 px offset, never removed. Keyboard order follows DOM order. `.skip-link` is first. `main` has `tabindex="-1"` so script can move focus to the report heading.
- Zoom: layouts are rem-based and reflow at 320 px and at 200% text; tables stack below 600 px, the org chart is an outline below 900 px.
- `prefers-contrast: more` and `forced-colors: active` are handled (borders, solid fills, `CanvasText` outlines).
- Every icon-only control has an accessible name; icons beside text are `aria-hidden`.
- Dynamic Type: not verified for iOS Safari web content (see the knowledge note on typography). `rem` plus browser zoom is the path until Juno or Kit confirms otherwise.

## 9. Contrast measurements (WCAG 2.2, unrounded ratio, computed by hand)

Method: relative luminance L = 0.2126 R + 0.7152 G + 0.0722 B on linearized sRGB (W3C Understanding 1.4.3). Ratio = (L1 + 0.05) / (L2 + 0.05). Glass is checked on its fill composited over a pure black and a pure white backdrop (blur only averages between those two); the lower ratio is reported. I computed these by hand from the token values; the sandbox gave this task no shell, so nothing was run by machine. Piper should re-run a computed-style check against the real CSS (pattern: `knowledge/ui-designer-apple-liquid-glass/examples/01-glass-tokens.test.mjs`); my own checker, written but not executed, is described in the handoff. Values are rounded to two decimals; all pass, with thin margins only where noted below. Where a value equals one from the knowledge folder's measured example (badge Human 5.94, badge Agent dark 8.57, accent on white 5.80) it agrees with that run.

| Pair | Min | Light | Dark | Light, more contrast | Dark, more contrast |
|---|---|---|---|---|---|
| Text on surface (card) | 4.5 | 17.96 | 16.15 | 17.96 | 16.15 |
| Text on page background | 4.5 | 16.50 | 17.65 | 16.50 | 17.65 |
| Secondary text on surface | 4.5 | 7.85 | 9.31 | 17.96 | 16.15 |
| Secondary text on page background | 4.5 | 7.19 | 10.18 | 16.50 | 17.65 |
| Secondary text on sunken surface | 4.5 | 6.75 | 9.90 | 15.46 | 17.17 |
| Accent link on surface | 4.5 | 5.80 | 8.09 | 8.48 | 12.06 |
| Accent link on page background | 4.5 | 5.32 | 8.84 | 7.77 | 13.18 |
| Accent link on sunken surface | 4.5 | 4.99 | 8.59 | 7.30 | 12.82 |
| Accent link on accent-soft | 4.5 | 5.05 | 6.94 | 7.38 | 10.36 |
| On-accent on accent (primary button, selected tab, user bubble) | 4.5 | 5.80 | 8.50 | 8.48 | 12.69 |
| On-accent on accent-strong (hover) | 4.5 | 8.48 | 11.05 | 11.58 | 14.96 |
| On-danger on danger (danger button) | 4.5 | 6.54 | 8.29 | 6.54 | 8.29 |
| Danger text on surface | 4.5 | 6.54 | 8.07 | 6.54 | 8.07 |
| Danger text on danger-bg (error banner, field error) | 4.5 | 7.97 | 9.51 | 7.97 | 9.51 |
| Success text on success-bg | 4.5 | 6.64 | 9.27 | 6.64 | 9.27 |
| Warning text on warning-bg | 4.5 | 7.14 | 9.16 | 7.14 | 9.16 |
| Info text on info-bg | 4.5 | 8.75 | 9.64 | 8.75 | 9.64 |
| Badge Agent | 4.5 | 7.05 | 8.57 | 7.05 | 8.57 |
| Badge Hybrid | 4.5 | 7.14 | 9.16 | 9.73 | 10.50 |
| Badge Human | 4.5 | 5.94 | 8.98 | 5.94 | 8.98 |
| Diff added text | 4.5 | 7.98 | 10.74 | 7.98 | 10.74 |
| Diff removed text | 4.5 | 8.13 | 10.73 | 8.13 | 10.73 |
| Control border on surface (UI) | 3 | 4.83 | 5.75 | 17.96 | 16.15 |
| Control border on page background (UI) | 3 | 4.43 | 6.28 | 16.50 | 17.65 |
| Focus ring on surface (UI) | 3 | 5.80 | 9.71 | 11.58 | 12.06 |
| Focus ring on page background (UI) | 3 | 5.32 | 10.61 | 10.62 | 13.18 |
| Accent fill on surface (UI) | 3 | 5.80 | 8.09 | 8.48 | 12.06 |

Glass, default styles, worst of black or white backdrop:

| Pair | Min | Light | Dark |
|---|---|---|---|
| Bar text (top bar, tab bar) | 4.5 | 11.18 (black backdrop) | 10.65 (white backdrop) |
| Bar secondary text (unselected tab, header link) | 4.5 | 7.02 | 7.49 |
| Selected tab: on-accent on solid accent | 4.5 | 5.80 | 8.50 |
| Focus ring on the bar (UI) | 3 | 3.61 | 6.40 |
| Sheet text (fill 0.92 / 0.94) | 4.5 | 15.0 | 12.37 |
| Sheet secondary text | 4.5 | 9.42 | 8.70 |
| Accent link inside a sheet | 4.5 | 4.85 | 6.19 |
| Danger text inside a sheet | 4.5 | 5.46 | 6.18 |
| Control border inside a sheet (UI) | 3 | 4.04 | 4.40 |
| Accent-colored text on the bar | 4.5 | 3.61 (fails: not allowed, never used) | 5.33 |

PWA toast (opaque `--color-surface-elevated`: white light, `#1d2127` dark), computed by hand like the rest:

| Pair | Min | Light | Dark |
|---|---|---|---|
| Message text on toast | 4.5 | 17.96 | 14.67 |
| Dismiss (accent text) on toast | 4.5 | 5.80 | 7.34 |
| Dismiss hover (accent-strong on accent-soft) | 4.5 | 7.38 | 9.02 |
| Reload (on-accent on accent) | 4.5 | 5.80 | 8.50 |
| Reload hover (on-accent on accent-strong) | 4.5 | 8.48 | 11.05 |
| Focus ring on toast (UI) | 3 | 5.80 | 8.82 |

The install sheet's text, secondary text, Done button (on-accent on accent, 5.80 / 8.50) and focus ring reuse the sheet and bar rows above; its step text is `--glass-text`, so it takes the "Sheet text" row (15.0 light / 12.37 dark).

Solid fallbacks (reduced transparency, no `backdrop-filter`, `data-glass="solid"`, increased contrast): the bar becomes `--color-surface-elevated`. Bar text 17.96 light and 14.7 dark; bar secondary text 11.27 light and 10.33 dark. Increased contrast raises secondary text to primary ink.

Known margins to watch: light bar accent text (3.61, so banned); light sheet accent links 4.85; light accent on sunken 4.99. If a token changes, recompute these rows.

## 10. Brand assets (`site/assets/brand/`)

| File | Use |
|---|---|
| `logo-mark.svg` | The mark: a lens ring with three linked nodes (an org tree inside a lens). Header `.brand__mark`, favicon source. |
| `logo-wordmark.svg` | Mark plus "LumenAI" and "Org Designer". Follows light and dark through a `prefers-color-scheme` rule inside the SVG (works when loaded with `<img>`). Text is live system-font text, so it varies slightly by device. |
| `app-icon.svg` | 1024 x 1024 master for Kit. Full-bleed square (no rounded corners; the OS masks it). The mark's outer radius is 285 px, inside the maskable safe circle of radius 410 px (80%). Use it as is for the maskable 512, and for 192, 512 and the 180 px apple-touch icon. For `purpose: any` you may reuse the same file. |
| `crew/margo.svg` … `penny.svg` | Five abstract glyphs: layers and a lens (Margo), a small tree (Felix), a bridge arch (Bridget), a shield with a check (Grace), rising bars (Penny). Decorative; the name is real text. |

Original shapes only. The mark and glyphs are simple geometry drawn for this project; no Apple artwork or SF Symbols.

## 11. Size and performance

Update (top bar fit, `.list-plain`, PWA toast and sheet): `app.css` grew by roughly 3 KB (estimate, not counted); the totals below predate it.

- CSS weight: `tokens.css` 7.1 KB, `app.css` 43.1 KB, `print.css` 4.1 KB, total 54.3 KB unminified (counted characters). The brief's target was under 40 KB: it is missed by about 14 KB. Expect roughly 10 to 12 KB gzipped for tokens plus app (estimate, not measured). Minify and compress at build (Kit, Nico). If Piper's budget needs less, the first things to cut are the optional org-tree wide layout and the unused icon masks.
- Glass cost: two fixed blurred layers (top bar and tab bar) plus one sheet at a time. Kit should measure scroll on a mid-range phone; the fix is `data-glass="solid"`, not a visual redesign.
- No web fonts, no images except small SVGs.
