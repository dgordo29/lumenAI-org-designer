# Color and Dark Mode (HIG)
Source: https://developer.apple.com/design/human-interface-guidelines/color
Source: https://developer.apple.com/design/human-interface-guidelines/dark-mode
Retrieved: 2026-12-11

HIG Color change log: system color values updated June 9, 2025; Liquid Glass guidance updated December 16, 2025.

## Best practices (Color)
- **Don't use one color to mean different things.** If the accent marks interactive text, don't also use
  it for static text.
- **Every color must work in light, dark and increased-contrast contexts.** For a custom color supply
  light and dark variants **plus an increased-contrast option for each** with "significantly higher"
  differentiation. Provide both light and dark even if you ship one appearance.
- Test under bright and dim lighting and on different displays (True Tone, P3 vs sRGB).
- Translucent elements change how nearby colors look; colors behind or on a toolbar look different.
- **Inclusive color:** never rely on color alone to show state, interactivity or key information; add text
  labels or glyph shapes. Remember red/green and blue/orange confusion and cultural meanings of color.
- **Don't hard-code system color values**; the documented values are reference only and can change.
- **Don't repurpose semantic colors** (e.g. don't use the separator color for text).

## iOS semantic colors (names to mirror in our tokens)
- Backgrounds: `systemBackground`, `secondarySystemBackground`, `tertiarySystemBackground`, and the
  grouped set `systemGroupedBackground` / `secondary...` / `tertiary...`. Primary = whole view,
  secondary = groups within it, tertiary = groups within groups.
- Foreground: `label`, `secondaryLabel`, `tertiaryLabel`, `quaternaryLabel`, `placeholderText`,
  `separator`, `opaqueSeparator`, `link`.

## Reference system color values (RGB, from the HIG Specifications table)
| Name | Light | Dark | Inc. contrast light | Inc. contrast dark |
|---|---|---|---|---|
| Red | 255,56,60 | 255,66,69 | 233,21,45 | 255,97,101 |
| Orange | 255,141,40 | 255,146,48 | 197,83,0 | 255,160,86 |
| Green | 52,199,89 | 48,209,88 | 0,137,50 | 74,217,104 |
| Teal | 0,195,208 | 0,210,224 | 0,129,152 | 59,221,236 |
| Blue | 0,136,255 | 0,145,255 | 30,110,244 | 92,184,255 |
| Indigo | 97,85,245 | 109,124,255 | 86,74,222 | 167,170,255 |
| Purple | 203,48,224 | 219,52,242 | 176,47,194 | 234,141,255 |
| Gray (`systemGray`) | 142,142,147 | 142,142,147 | 108,108,112 | 174,174,178 |
| Gray 6 | 242,242,247 | 28,28,30 | 235,235,240 | 36,36,38 |

Note: the default light system colors are bright fills, not text colors. For example, light Blue
(0,136,255) on white is below 4.5:1, so we never use the default value as body-size text on white.

## Liquid Glass color
- Glass has no inherent color; it can be tinted like stained glass to emphasize one control (the system
  does this for prominent buttons).
- **Apply color sparingly**; to emphasize the primary action, tint the **background**, not the label.
  Don't tint the backgrounds of several controls.
- Over colorful content, prefer monochrome toolbars/tab bars or an accent with enough differentiation.
- Make sure the **resting state** (top of a scroll view) keeps legible controls, even if colorful content
  sometimes scrolls under them.

## Dark Mode
- People expect apps to follow the system appearance. **Avoid an app-specific appearance setting.**
  Support Auto switching, which can happen while the app runs.
- Dark palettes use dimmer backgrounds and brighter foregrounds; they are **not simple inversions**.
- Use colors that adapt to appearance; avoid hard-coded values that don't.
- **Contrast:** at minimum 4.5:1; for custom foreground/background pairs, **strive for 7:1**, especially
  for small text.
- Test Dark Mode with Increase Contrast and Reduce Transparency on, separately and together: dark text on
  dark backgrounds can become less legible.
- Soften white image backgrounds in dark mode so they don't glow.
- Icons may need a subtle outline in one appearance only.
- iOS uses **base** (dimmer) and **elevated** (brighter) background sets; elevated is used for
  foreground layers like sheets and popovers so they read as closer.

## What this means for LumenAI
- Tokens follow the system appearance via `prefers-color-scheme`; no in-app theme toggle (HIG says avoid it).
- Each color token gets four values (light, dark, light+more contrast, dark+more contrast).
- Agent / Hybrid / Human badges: color **plus** icon **plus** text label, as Apple's inclusive-color rule
  and our agent file require. Don't use red/green as the only contrast between two badges.
- Our own values are chosen and measured for WCAG; we don't ship Apple's system values verbatim as text
  colors. Body text aims for 7:1 on solid surfaces, never below 4.5:1 (checked in example 01).
- Sheets in dark mode use a slightly lighter "elevated" surface than the page, mirroring base/elevated.
- The cost range (an estimate, D-16) uses a neutral color; no green "good" color that suggests a gain.
