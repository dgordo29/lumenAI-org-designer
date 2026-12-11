# Liquid Glass and standard materials (HIG Materials)
Source: https://developer.apple.com/design/human-interface-guidelines/materials
Source: https://www.apple.com/newsroom/2025/06/apple-introduces-a-delightful-and-elegant-new-software-design/
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-24

HIG Materials page change log: Liquid Glass guidance added June 9, 2025, updated September 9, 2025.

## What a material is for
- A material separates foreground (text, controls) from background (content, solid colors) and lets
  some background color pass through, so people keep a sense of place.
- Apple platforms have two kinds: **Liquid Glass** and **standard materials**.
  - Liquid Glass: "a distinct functional layer for controls and navigation elements — like tab bars and
    sidebars — that floats above the content layer".
  - Standard materials (blur, vibrancy, blending modes): for visual differentiation **within the content layer**.
- The June 9, 2025 Apple press release introduced Liquid Glass with iOS 26, iPadOS 26, macOS Tahoe 26,
  watchOS 26 and tvOS 26. It describes the material as translucent, taking its color from surrounding
  content, adapting between light and dark, and reacting to movement with specular highlights. Controls
  "act as a distinct functional layer that sits above apps" and tab bars shrink on scroll, then expand again.

## The rules that matter most
1. **Don't use Liquid Glass in the content layer.** It muddles the hierarchy. Use standard materials for
   content-layer elements such as app backgrounds. The exception is a transient interactive part of a
   content control: a slider or toggle knob takes on glass *while it is being used*.
2. **Use Liquid Glass sparingly.** Standard components pick it up automatically. On custom controls,
   keep it to "the most important functional elements"; overuse distracts from content.
3. **Only use clear glass over visually rich backgrounds** (photos, video).

## Two variants: regular and clear
| Variant | Behavior | Use for |
|---|---|---|
| `regular` (most system components) | Blurs and adjusts the luminosity of what's behind it to keep text legible. Scroll edge effects add more blur and reduced opacity under bars. | Anything where the backdrop might hurt legibility, and components with a lot of text: alerts, sidebars, popovers. |
| `clear` | Highly translucent, keeps the backdrop prominent. | Components floating over media (photos, video) for an immersive feel. |

- Both variants can look different when people pick a preferred Liquid Glass look in Settings, or turn
  on **Reduce Transparency** or **Increase Contrast**.
- Dimming for clear glass: if the content below is bright, consider a **dark dimming layer at 35% opacity**.
  If the content is dark enough (or AVKit's own dimming is present), no dimming layer is needed.
- The regular variant appears darker over a dark backdrop and lighter over a light one (HIG artwork).

## Standard materials (content layer)
- Choose by **semantic meaning and recommended use**, not by the color they seem to give; system settings
  can change their look.
- Put **vibrant colors** on top of materials for legibility. Apple's example of failure: a `systemGray3`
  symbol on a translucent material is hard to see.
- Thicker (more opaque) materials give better contrast for text and fine detail; thinner (more translucent)
  ones keep more context visible.
- iOS/iPadOS keep four standard materials: `ultraThin`, `thin`, `regular` (default), `thick`.
- Vibrancy levels for labels: `label` (default, highest contrast), `secondaryLabel`, `tertiaryLabel`,
  `quaternaryLabel` (lowest). Avoid `quaternaryLabel` on `thin` and `ultraThin`: contrast is too low.
  Fills: `fill`, `secondaryFill`, `tertiaryFill`. Separators: one level.

## Related color rule (from HIG Color, "Liquid Glass color")
- Glass has no color of its own; it takes color from the content behind it.
- Tint sparingly: reserve color for status or the primary action, and tint the **background** of a primary
  button rather than its text. Don't tint the backgrounds of several controls.
- Small bars (tab bars, toolbars) switch between a light and dark look depending on what's beneath,
  with monochrome labels. Larger elements such as sidebars are more opaque.

## What this means for LumenAI
- Glass belongs only on the **floating functional layer**: the bottom tab bar (Sample, Run, My reports),
  the top bar with the large title, sheets (sign-in, assumptions, install), and the run-progress toast if
  it floats. **Role cards, the org chart, cost tables and the report body are content**: they get opaque
  or standard-material surfaces, never Liquid Glass.
  - This contradicts `.claude/skills/liquid-glass-visual-design/SKILL.md`, which lists "cards" among glass
    surfaces. Per Apple, cards in the report are content. Resolved by D-24: role cards are opaque; glass is for
    navigation, toolbars, tab bars and sheets only.
- Our backdrops are mostly text and an org chart, not photos, so LumenAI uses only the **regular**
  variant. No clear glass.
- On the web we emulate "regular" with `backdrop-filter` blur plus a semi-opaque fill (see
  `web-glass-implementation.md`), and give a solid fallback for Reduce Transparency and Increase Contrast.
- Original styling only: we evoke the material and never copy Apple artwork, SF Symbols or icon shapes.
