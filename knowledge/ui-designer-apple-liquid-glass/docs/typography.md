# Typography and Dynamic Type (HIG)
Source: https://developer.apple.com/design/human-interface-guidelines/typography
Retrieved: 2026-12-11

## Legibility
- Default and minimum text sizes per platform:

| Platform | Default | Minimum |
|---|---|---|
| iOS, iPadOS | 17 pt | 11 pt |
| macOS | 13 pt | 10 pt |
| visionOS | 17 pt | 12 pt |
| watchOS | 16 pt | 12 pt |

- Thin custom fonts need larger sizes. **Avoid light weights** (Ultralight, Thin, Light); prefer Regular,
  Medium, Semibold or Bold, especially at small sizes.

## Hierarchy
- Use weight, size and color for hierarchy, and keep the hierarchy intact when text size changes.
- **Minimize the number of typefaces.**
- When text grows, prioritize content people care about; not every label must grow (e.g. tab titles).

## System fonts
- **San Francisco (SF)**: SF Pro, SF Compact, SF Mono and script variants, plus rounded variants.
  **New York (NY)** is the serif companion. Both are variable fonts; weights range Ultralight to Black.
- SF Pro is the system font on iOS, iPadOS, macOS, tvOS and visionOS; watchOS uses SF Compact.
- A **text style** fixes weight, size and leading per text size; styles give a hierarchy and scale with
  Dynamic Type. Emphasized variants (bold trait) can be medium, semibold, bold or heavy.
- The system adjusts tracking at every point size; mockups may need tracking adjusted manually.

## iOS text styles at the default "Large" Dynamic Type size
| Style | Weight | Size (pt) | Leading (pt) | Emphasized |
|---|---|---|---|---|
| Large Title | Regular | 34 | 41 | Bold |
| Title 1 | Regular | 28 | 34 | Bold |
| Title 2 | Regular | 22 | 28 | Bold |
| Title 3 | Regular | 20 | 25 | Semibold |
| Headline | Semibold | 17 | 22 | Semibold |
| Body | Regular | 17 | 22 | Semibold |
| Callout | Regular | 16 | 21 | Semibold |
| Subhead | Regular | 15 | 20 | Semibold |
| Footnote | Regular | 13 | 18 | Semibold |
| Caption 1 | Regular | 12 | 16 | Semibold |
| Caption 2 | Regular | 11 | 13 | Semibold |

Range of Body across sizes: xSmall 14/19, Small 15/20, Medium 16/21, Large 17/22, xxxLarge 23/29,
and the largest accessibility size AX5 53/62 (Large Title at AX5 is 60/70). Point sizes assume 144 ppi
@2x and 216 ppi @3x designs.

## Dynamic Type
- System-level text size setting on iOS, iPadOS, tvOS, visionOS, watchOS (not macOS).
- **Layouts must adapt to every size**: test with Larger Accessibility Text Sizes on.
- Grow meaningful icons with text.
- **Minimize truncation**: show as much text at the largest accessibility size as at the largest
  standard size; let labels wrap.
- At large sizes, **stack** inline items (glyphs, timestamps) under the text and reduce columns.
- Keep primary elements near the top regardless of size.
- Custom fonts must support Dynamic Type and Bold Text like the system fonts.
- The HIG Accessibility page adds: let people enlarge text by **at least 200 percent**.

## What this means for LumenAI
- Font stack: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif`. On Apple
  devices this resolves to SF via the system; we never bundle or self-host SF font files.
- Map text styles to `rem` so browser text-size settings scale them: Body 17 px = 1.0625rem with
  line-height 22/17 ≈ 1.294; Large Title 34/41; Headline 17 semibold; Footnote 13/18; Caption 1 12/16.
  Nothing below Caption 2 (11 px) and no body copy below 15 px on phones.
- Weights 400, 500, 600, 700 only (no light weights on glass, where contrast is already reduced).
- Role cards and the cost table must reflow at 200% text: the estimate range stacks under the role name
  instead of sitting beside it; the wage source line wraps, never truncates.
- Not covered by this page: how (or whether) iOS Safari passes the system Dynamic Type size to web
  content. The frontend engineer must verify that from WebKit/MDN docs before we rely on it; until then,
  rem-based sizes plus browser zoom are our scaling path.
