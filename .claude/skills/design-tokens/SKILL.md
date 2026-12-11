---
name: design-tokens
description: "Design system and tokens: CSS custom properties, component specs and the handoff from design to code. Use when defining or using colors, spacing, radii, type or components."
user-invocable: false
---
# Design systems and tokens

- Tokens live in `site/assets/tokens.css` as CSS custom properties, with light/dark values: `--color-*`, `--glass-*` (fill, blur, border, highlight), `--radius-*`, `--space-*` (4 px scale), `--font-*`, `--shadow-*`, `--motion-*`.
- Components specified in `docs/design/components.md`: purpose, anatomy, states (default, hover, focus, pressed, disabled, loading, error), sizes, tokens used and accessibility notes.
  - Core set: button, tab bar, sheet, card, role card, badge, step list, range bar, table, text field, toast, banner.
  - `--glass-*` tokens are for navigation, toolbars, tab bars and sheets only; cards and role cards use opaque surface tokens (D-24).
- Handoff: Sable writes the token values and component specs; the frontend engineer implements them without hard-coded values; Wren checks behavior. Changes to tokens go through Sable.
- Contrast pairs are documented with measured ratios for both themes.
