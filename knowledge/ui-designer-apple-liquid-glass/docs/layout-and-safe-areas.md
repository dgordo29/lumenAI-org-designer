# Layout, safe areas and adaptability (HIG)
Source: https://developer.apple.com/design/human-interface-guidelines/layout
Source: https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass
Retrieved: 2026-12-11

## Visual hierarchy
- **Order content by importance**: top and leading side first; prefer components that flip for
  right-to-left languages.
- **Align** to aid scanning; **indent** to show subordination.
- **Group** related items with negative space, container shapes or separators.
- **Progressive disclosure**: disclosure controls, menus or nested views reduce what shows at first.
- **Differentiate controls from content.** Use Liquid Glass for controls; "Instead of applying a solid
  or semi-opaque background color beneath controls, use a scroll edge effect to visually elevate
  controls above content." Extend full-screen backgrounds under sidebars, toolbars and tab bars.

## Adaptability
- Handle size classes, screen sizes, orientations, Dynamic Island, Display Zoom, resizable windows,
  text-size changes and localization (direction, number/date formats, text length).
- Respect system **safe areas, margins and guides** so the layout adapts gracefully.
- **Be prepared for text-size changes**: stack horizontally adjacent views, let rows grow in height.
- Test the largest and smallest layouts first.
- Scale background art to fill; don't change its aspect ratio.

## Size classes (iOS/iPadOS)
- Each dimension is **compact** or **regular**. Decide layout on size class, **not on device type or
  orientation**.
- Keep functionality the same across size classes; only how much is visible changes (e.g. tab bar
  becomes a sidebar on wide layouts).

## Guides and safe areas
- A **layout guide** is a rectangle for positioning content, including standard margins and a readable
  text width.
- A **safe area** is the part of a window not covered by hardware features or bars (toolbar, tab bar,
  status bar). "Respecting the safe area is essential" so the Dynamic Island and system UI don't cover
  content and controls.
- Numeric margins: the current HIG Layout page gives numbers only for tvOS (60 pt top/bottom, 80 pt
  sides) and visionOS (button centers ≥ 60 pt apart). It gives **no fixed iOS margin value**; margins
  come from the system layout guides.

## Related spacing facts from the HIG Accessibility page
- Default control size on iOS/iPadOS **44×44 pt**, minimum 28×28 pt.
- Padding: about **12 pt** around bezeled elements, about **24 pt** around elements without a bezel.

## Concentric shapes (Adopting Liquid Glass)
- Corner radii of nested elements should be concentric with their container; sheets have larger radii;
  half sheets are inset from the screen edge.

## What this means for LumenAI
- Use `viewport-fit=cover` and pad the tab bar and top bar with `env(safe-area-inset-*)` so the bars
  sit clear of the home indicator and notch. (Web mechanics are for the frontend engineer to confirm on
  MDN; the requirement to respect the safe area is Apple's.)
- Our spacing scale is ours, not Apple's: 4, 8, 12, 16, 20, 24, 32. Page side margin 16 px at < 390 px
  wide and 20 px above; documented as a LumenAI choice since the HIG no longer publishes iOS margins.
- Concentric radii: radius(inner) = radius(outer) − padding. Card radius 20 with 12 padding → inner
  chips radius 8; sheet radius 28 with 16 padding → inner controls radius 12.
- Layout decisions use width breakpoints (compact < 600 px, regular ≥ 600 px), never user-agent sniffing.
- Report reflows at 320 px wide and at 200% text without horizontal scrolling (WCAG reflow, also
  Apple's "be prepared for text-size changes").
- Content scrolls under the floating bars; the bars get a top/bottom fade ("scroll edge") rather than a
  solid stripe behind them.
