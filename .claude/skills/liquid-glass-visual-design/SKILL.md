---
name: liquid-glass-visual-design
description: "Apple-style Liquid Glass visual language for LumenAI: translucent materials, depth, type, color and motion, done accessibly on the web. Use when creating or reviewing visual design."
user-invocable: false
---
# Liquid Glass visual design (web)

- Materials: layered translucent surfaces (`backdrop-filter: blur() saturate()` with a tinted semi-opaque fill), soft specular edge highlights, gentle shadows for depth. Glass is for **controls and navigation floating over content** (tab bar, toolbars, sheets), not for cards or long body text. **Role cards are opaque (D-24).**
- Content stays crisp: text sits on surfaces opaque enough to meet contrast. Add a scrim when the backdrop is busy.
- Type: the system font stack (SF Pro where available); large bold titles, clear hierarchy, generous line height.
- Color: neutral base with one accent; semantic colors for Agent / Hybrid / Human badges (always paired with an icon and a label); full light and dark themes.
- Shape: continuous rounded corners, concentric radii for nested elements, capsule buttons.
- Motion: fluid, physics-like transitions under 300 ms; morphing between states; disabled with `prefers-reduced-motion`.
- The default glass must pass WCAG AA contrast on the worst-case backdrop **without** relying on `prefers-reduced-transparency`, which Safari doesn't support (D-24). Fallbacks: `prefers-reduced-transparency` and `@supports not (backdrop-filter: blur(1px))` → solid surfaces.
- Original work only: evoke the style; never copy Apple's assets, icons or trademarks.
