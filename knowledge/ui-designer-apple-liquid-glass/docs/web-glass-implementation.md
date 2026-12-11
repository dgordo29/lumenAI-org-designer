# Building glass on the web: backdrop-filter, preference queries, contrast math
Source: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/backdrop-filter
Source: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-transparency
Source: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-contrast
Source: https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-24

Apple's material guidance (see `liquid-glass-materials.md`) says *what*; these sources say *how* on the web.

## `backdrop-filter` (MDN)
- Applies filter effects to what is painted **behind** an element. The element or its background must be
  (partly) transparent to see the effect.
- Values: `none`, an SVG `url()`, or a space-separated list of `blur()`, `brightness()`, `contrast()`,
  `drop-shadow()`, `grayscale()`, `hue-rotate()`, `invert()`, `opacity()`, `saturate()`, `sepia()`.
  Example from MDN: `backdrop-filter: url("filters.svg#filter") blur(4px) saturate(150%);`
- Baseline 2024 ("newly available" since September 2024). MDN's compat table: Chrome/Edge 76/79,
  Firefox 103, Safari and Safari on iOS **18** (unprefixed; the table marks earlier Safari history as
  "more"), Samsung Internet 12.
- **Backdrop roots** limit what gets blurred: the root element, and any element with `filter`,
  `opacity < 1`, `mask`/`mask-image`/`mask-border`/`clip-path`, `backdrop-filter`, a non-normal
  `mix-blend-mode`, or `will-change` on any of these. A parent with `opacity: 0.9` means a child's blur
  only sees content between the two, which is a common "blur does nothing" bug.

## `prefers-reduced-transparency` (MDN)
- Values: `no-preference`, `reduce`. Detects the OS setting to reduce transparent/translucent layers.
- OS settings: Windows (Personalization > Colors > Transparency effects), macOS (Accessibility > Display >
  Reduce transparency), iOS (Accessibility > Display & Text Size > Reduce Transparency).
- **Status: experimental, not Baseline.** Supported in Chrome/Edge 118, Opera, Samsung Internet 25,
  WebView Android 118. **Not supported in Safari, Safari on iOS or WebView on iOS**; Firefox has it
  behind a flag.
- Spec: Media Queries Level 5.

## `prefers-contrast` (MDN)
- Values: `no-preference`, `more`, `less`, `custom` (custom matches users of `forced-colors: active`
  whose palette is neither more nor less).
- **Baseline, widely available since May 2022**: Chrome 96, Firefox 101, Safari 14.1, Safari on iOS 14.5.
- MDN example swaps a dashed outline for a solid one under `more`.

## WCAG 2.2 SC 1.4.3 Contrast (Minimum), Level AA (W3C)
- Text and images of text: **at least 4.5:1**. **Large-scale** text: **at least 3:1**. Exempt:
  incidental text and logotypes.
- Large scale = **18 point, or 14 point bold** (W3C notes "point" and "bold" vary by font).
- Ratios must **not be rounded**: 4.499:1 fails 4.5:1.
- Known failure F83: background images that don't give enough contrast with the text over them, which is
  exactly the glass risk.
- Contrast ratio = (L1 + 0.05) / (L2 + 0.05), L1 = lighter color's relative luminance. The page's
  definition: L = 0.2126 R + 0.7152 G + 0.0722 B, where each channel c = v/255 is linearized as
  c ≤ 0.04045 ? c/12.92 : ((c + 0.055)/1.055)^2.4 (the threshold was 0.03928 before May 2021; no practical
  effect). Example 01 implements exactly this.

## Practical consequences
1. **iOS gets no `prefers-reduced-transparency` signal.** On iPhone, a user with Reduce Transparency on
   will still see our blur. So the default glass must already pass contrast on the worst-case backdrop;
   the reduced-transparency fallback is a bonus for Chromium users, not our safety net.
2. Use `prefers-contrast: more` (supported on iOS) as a second route to the opaque surface.
3. Guard with `@supports not (backdrop-filter: blur(1px))` → opaque surface for old browsers.
4. Never put `opacity` on a glass element's ancestor (backdrop root), and animate the glass's
   `transform`, not its `opacity`.
5. Worst-case contrast for translucent fills: composite the fill over pure black and pure white
   backdrops and check text against both. Blur averages backdrop pixels, so the result sits between
   those two extremes; `saturate()` changes chroma, so we keep it modest (≤ 180%) and recheck if raised.

## What this means for LumenAI
- Token pattern (example `01-glass-tokens.css`): `--glass-fill` alpha ≥ 0.72 in both themes so text passes
  over black or white; blur 20 px, saturate 160%.
- Order of overrides: default → `prefers-color-scheme: dark` → `@supports not` → `prefers-reduced-transparency:
  reduce` → `prefers-contrast: more` (last wins: opaque + border + stronger text).
- QA can emulate these in Chromium via Playwright `emulateMedia` (color scheme, contrast) and CDP
  `Emulation.setEmulatedMedia` for `prefers-reduced-transparency`, as example 01 does.
- Discrepancy to flag: `.claude/skills/liquid-glass-visual-design/SKILL.md` treats
  `prefers-reduced-transparency` as the fallback trigger; per MDN it does nothing on iOS Safari, our main
  target, so it cannot be the only safeguard. Resolved by D-24: the default glass must pass contrast without
  relying on `prefers-reduced-transparency`.
