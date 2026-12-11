# Knowledge: ui-designer-apple-liquid-glass (Sable)

Reference notes from Apple's official design docs (plus MDN/W3C for web mechanics only) and worked
examples for LumenAI's visual language. All pages retrieved 2026-12-11 via Firecrawl.

## docs/
- `docs/liquid-glass-materials.md` — HIG Materials: Liquid Glass vs standard materials, regular vs clear, controls/navigation layer only, 35% dimming rule, vibrancy levels.
- `docs/adopting-liquid-glass.md` — Apple's adoption overview: fewer custom backgrounds, concentric shapes, scroll edge effect, sheets/insets, test with accessibility settings.
- `docs/color-and-dark-mode.md` — HIG Color + Dark Mode: semantic colors, system color values (light/dark/increased contrast), Liquid Glass color, 4.5:1 minimum and 7:1 target.
- `docs/typography.md` — SF/NY, text styles, iOS Dynamic Type sizes (xSmall…AX5), min/default sizes, 200% enlargement.
- `docs/layout-and-safe-areas.md` — hierarchy, size classes, safe areas, control vs content separation, spacing facts and what HIG no longer specifies.
- `docs/motion.md` — purposeful/optional/cancellable motion, Reduce Motion techniques (fades, no blur animation).
- `docs/accessibility-visuals.md` — contrast table, Reduce Transparency, Increase Contrast, Reduce Motion, 44×44 pt targets, spacing.
- `docs/web-glass-implementation.md` — MDN `backdrop-filter` (backdrop roots, Baseline 2024), `prefers-reduced-transparency` (not in Safari/iOS), `prefers-contrast`, WCAG 1.4.3 and the luminance formula.

## examples/
- `examples/01-glass-tokens.css` — glass + content-surface tokens for light/dark with fallbacks for no-`backdrop-filter`, reduced transparency and `prefers-contrast: more`.
- `examples/01-glass-tokens.test.mjs` — Playwright/Chromium test: 6 emulated scenarios, computed styles, worst-case WCAG contrast.
- `examples/02-role-card-spec.md` — role card spec: anatomy, measurements, tokens, Agent/Hybrid/Human badges, Estimate label, wage source, states.
- `examples/03-glass-misuse-critique.md` — before/after critique of glass misused on content, each finding cited.

## How examples were verified
- 01: `node --test knowledge/ui-designer-apple-liquid-glass/examples/01-glass-tokens.test.mjs` → **6 passed, 0 failed**
  (Playwright 1.63 Chromium, 2026-12-11). Emulation via CDP `Emulation.setEmulatedMedia` (color scheme, reduced
  transparency, contrast), confirmed in-page with `matchMedia`. Negative control: light glass alpha 0.40 → fails at 2.96:1.
  Re-run 2026-12-11 for D-24: **6 passed**. The default `light`/`dark` scenarios (no reduced transparency, as in
  Safari) pass on the worst-case backdrop by themselves: glass text 10.05 / 7.45, secondary 6.46 / 4.82.
- 02 and 03: design documents, not run; their colors are the tokens checked by 01.

## Contradictions and cautions found
- Resolved by D-24: `.claude/skills/liquid-glass-visual-design/SKILL.md` listed "cards" as glass surfaces; HIG Materials says no Liquid Glass in the content layer. Role cards are **opaque**; glass is only for navigation, toolbars, tab bars and sheets (example 02 follows this).
- Resolved by D-24: the same skill relied on `prefers-reduced-transparency`, which Safari and iOS Safari don't support. The default glass must pass WCAG AA contrast on the worst-case backdrop with the default styles; example 01's `light`/`dark` scenarios test exactly that.
- Dark default glass secondary text is 4.82:1 — above 4.5 but with little margin; keep it in mind if the dark fill or secondary color changes.
- The HIG Layout page no longer publishes iOS margin values; LumenAI's 16/20 px margins are our own choice.
