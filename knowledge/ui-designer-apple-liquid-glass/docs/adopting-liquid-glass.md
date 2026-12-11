# Adopting Liquid Glass (Apple developer overview)
Source: https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass
Retrieved: 2026-12-11

Apple's adoption checklist for existing apps. It is written for SwiftUI/UIKit/AppKit, so the API names
below are Apple's; the design intent is what we carry over to the web.

## Visual refresh
- Liquid Glass "combines the optical properties of glass with a sense of fluidity" and forms a distinct
  functional layer for controls and navigation.
- Standard bars, sheets, popovers and controls adopt it automatically and adapt to overlap and focus.
- **Reduce custom backgrounds in controls and navigation elements.** Custom backgrounds can interfere with
  the glass and the scroll edge effect. Apple lists tab bars, toolbars, navigation stacks and split views.
- **Test with display and accessibility settings.** People can choose a preferred glass look, and turn on
  settings that reduce transparency or motion; those "can remove or modify certain effects". Test custom
  elements, colors and animations under each configuration.
- **Avoid overusing Liquid Glass effects** on custom controls; limit them to the most important ones.

## Controls
- Controls get rounder shapes informed by the hardware corners; sliders/toggles turn into glass during
  interaction; buttons can morph into menus and popovers; an extra-large control size exists.
- **Color in controls:** be judicious. Use system colors, or a custom color with light and dark variants
  **and an increased-contrast option for each**.
- **Avoid crowding or layering Liquid Glass elements on top of each other.** Prefer standard spacing.
- **Legibility under scrolling content:** use a scroll edge effect that obscures content scrolling under
  bars (`safeAreaBar(...)`, `UIScrollEdgeElementContainerInteraction`).
- **Concentric shapes:** align control corner radii so they are concentric with their containers
  (`ConcentricRectangle`, `UICornerConfiguration`).
- Prefer the built-in glass button styles (`glass`, `glassProminent`, ...) over hand-made glass.

## Navigation
- Glass applies to the **topmost layer**, where navigation lives. Tab bars and sidebars float in it.
- **Establish a clear navigation hierarchy** distinct from content.
- Tab bars can **minimize on scroll** (`.tabBarMinimizeBehavior(.onScrollDown)`) and expand when people
  scroll the other way.
- Toolbars group items; don't mix text and icons in items that share a background; **provide an
  accessibility label for every icon**.

## Windows and modals
- Sheets get a larger corner radius; **half sheets are inset from the display edge** so content peeks
  through; when a half sheet expands to full height it becomes **more opaque** to keep focus on the task.
- Check content near the rounder sheet corners, and remove custom background views from sheets/popovers.
- Action sheets now originate from the element that triggered them.

## Organization and layout
- Lists, tables and forms get larger row height and padding; sections get larger corner radii.
- Section headers use **title-style capitalization**, no longer all caps.

## Platform notes
- Combine custom glass effects in a `GlassEffectContainer` for rendering performance.
- **Performance-test** on each platform. Apple TV 4K (2nd gen) and newer render the effects; older
  devices keep the previous look, so the material degrades by device capability.

## What this means for LumenAI
- Our web "glass" is three surfaces only: tab bar, top bar, sheets. Content (role cards, chart, tables)
  stays opaque. That mirrors "glass for the top layer, not the content".
- Every color token we define has four values: light, dark, light increased-contrast, dark
  increased-contrast (`prefers-contrast: more`). See example `01-glass-tokens.css`.
- Sheets: inset bottom sheet with large radius at the medium detent; fully opaque surface at full height.
- Tab bar may shrink on scroll, but never with Reduce Motion on (it then stays put).
- Mid-range Android phones are our "older device": the pwa-mobile-engineer should measure scroll
  performance with `backdrop-filter` on, and we drop to the solid surface if it janks (Apple's own
  practice of degrading by device capability supports this).
- Icons in bars always get an accessible name (`aria-label`), matching Apple's "label every icon" rule.
