# prefers-reduced-motion and prefers-color-scheme
Source: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion
https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-color-scheme
https://web.dev/articles/cls
Retrieved: 2026-12-11

## prefers-reduced-motion
- Values: `no-preference` (evaluates false) and `reduce` (true), so `@media (prefers-reduced-motion)` ≡ `(prefers-reduced-motion: reduce)`.
- Purpose: the user wants non-essential motion removed, reduced or replaced. Scaling and panning large objects can trigger vestibular disorders (MDN).
- Where users set it (MDN): iOS: Settings > Accessibility > Motion. Android 9+: Settings > Accessibility > Remove animations. macOS 26: System Settings > Accessibility > Motion > Reduce motion. Windows 11: Accessibility > Visual Effects > Animation Effects.
- JS: `matchMedia('(prefers-reduced-motion: reduce)').matches`, and listen for `change`.
- web.dev (CLS article): animate with `transform` (`scale()`, `translate()`), not `width`/`height`/`top`/`left`, so animations don't cause layout shifts. Respect reduced motion.

Pattern: motion is opt-in.
```css
.step-indicator { transition: none; }
@media (prefers-reduced-motion: no-preference) {
  .step-indicator { transition: transform 200ms ease-out, opacity 200ms ease-out; }
}
```

## prefers-color-scheme
- Values: `light` (also the value when the user has no active preference) and `dark`.
- Set by the OS or the browser. Also applies inside embedded SVG (`<img src=...svg>`) and iframes, based on the parent's `color-scheme`.
- Common pattern: light defaults, overridden in `@media (prefers-color-scheme: dark)`, or the reverse.
- Pair with `color-scheme: light dark` on `:root` so form controls and scrollbars match.

```css
:root { color-scheme: light dark; --surface: #fff; --text: #111; }
@media (prefers-color-scheme: dark) { :root { --surface: #0b0f17; --text: #f2f4f8; } }
body { background: var(--surface); color: var(--text); }
```

## What this means for LumenAI
- Liquid Glass visuals (Sable) must degrade under `prefers-reduced-motion: reduce`: no parallax or springy transitions. The five-step progress view uses a static check icon with text instead of animation.
- Dark mode switches token values only. Contrast must meet WCAG 2.2 AA in **both** schemes (accessibility-wcag skill). Test both with axe.
- `theme-color` meta can take `media="(prefers-color-scheme: dark)"` variants. Coordinate with the pwa-mobile-engineer, who owns the manifest.
