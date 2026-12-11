# Accessibility as it affects visuals (HIG)
Source: https://developer.apple.com/design/human-interface-guidelines/accessibility
Source: https://developer.apple.com/design/human-interface-guidelines/dark-mode
Source: https://developer.apple.com/design/human-interface-guidelines/materials
Retrieved: 2026-12-11

HIG Accessibility change log: expanded March 7, 2025; Assistive Access and Nutrition Labels June 9, 2025.

## Principles
An accessible interface is **intuitive**, **perceivable** (doesn't rely on one method to convey
information) and **adaptable** (respects system accessibility settings).

## Vision
- **Larger text**: let people enlarge text by **at least 200%** (Dynamic Type or custom UI).
- Default/minimum text sizes: iOS 17/11 pt (full table in `typography.md`).
- **Contrast minimums.** Apple names WCAG and APCA. Accessibility Inspector uses these WCAG AA values:

| Text size | Weight | Minimum ratio |
|---|---|---|
| Up to 17 pt | All | 4.5:1 |
| 18 pt | All | 3:1 |
| All | Bold | 3:1 |

  If the default scheme can't meet this, at least provide a higher-contrast scheme **when Increase
  Contrast is on**. Check both light and dark appearances.
- Note the table is Apple's simplification. WCAG 1.4.3 defines large text as 18 pt or **14 pt bold**
  (see `web-glass-implementation.md`); Apple's "All / Bold / 3:1" row is looser than WCAG for small
  bold text. LumenAI follows WCAG: small bold text still needs 4.5:1.
- **Prefer system-defined colors**; they have accessible variants for Increase Contrast and dark mode.
- **Don't convey information by color alone** (red-green, blue-orange); add shapes or icons; consider
  letting people customize chart colors.
- Describe the interface for VoiceOver.

## Settings that change visuals
| Setting | What Apple says | Source page |
|---|---|---|
| Reduce Transparency | Glass variants can look different; test custom elements with it on. Test dark mode with it on: dark text on dark backgrounds can lose legibility. | Materials, Adopting Liquid Glass, Dark Mode |
| Increase Contrast | Custom colors need an increased-contrast variant for light and dark with significantly more differentiation. In dark mode it can sometimes *reduce* contrast between dark text and dark background, so test it. | Color, Dark Mode |
| Reduce Motion | Reduce automatic/repetitive animation, zoom, scale, peripheral motion; use fades; avoid animating into and out of blurs. | Accessibility |
| Bold Text | System fonts respond automatically; custom fonts must too. | Typography |
| Dim Flashing Lights | Video playback should respond. | Accessibility |

## Mobility (affects visual sizing)
| Platform | Default control | Minimum control |
|---|---|---|
| iOS, iPadOS | 44×44 pt | 28×28 pt |
| macOS | 28×28 pt | 20×20 pt |
| visionOS | 60×60 pt | 28×28 pt |

- Spacing matters as much as size: about **12 pt** padding around bezeled elements, **24 pt** around
  borderless ones.
- Offer on-screen alternatives to gestures (e.g. a Close button as well as swipe-to-dismiss).

## Cognitive
- Avoid time-boxed UI that auto-dismisses; prefer explicit dismissal.
- Be cautious with fast-moving and blinking animation.

## What this means for LumenAI
- Contrast targets: body and small text ≥ 4.5:1 (aim 7:1 on solid surfaces), large text and icons
  ≥ 3:1, measured against the **worst-case backdrop** for any translucent surface.
- Reduce Transparency → glass becomes an opaque surface (`backdrop-filter: none`, alpha 1).
- Increase Contrast (`prefers-contrast: more`) → opaque surface **and** a 1 px visible border, stronger
  secondary text, and the increased-contrast accent values.
- Both fallbacks are tested in example `01-glass-tokens.test.mjs`.
- Every tappable thing is ≥ 44×44 CSS px; badge chips that aren't tappable may be smaller.
- Agent / Hybrid / Human: icon shape + text + color; never color alone.
- Toasts with the run result never auto-dismiss.
