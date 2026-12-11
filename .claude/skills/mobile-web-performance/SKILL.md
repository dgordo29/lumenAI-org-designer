---
name: mobile-web-performance
description: "Mobile performance for the PWA: Core Web Vitals budgets, small bundles, image and icon pipeline, real-device checks. Use when adding front-end code or assets, or reviewing performance."
user-invocable: false
---
# Mobile web performance

- Budgets (4G mid-range phone): LCP < 2.5 s, INP < 200 ms, CLS < 0.1, JS < 100 KB gzipped on first load, total first load < 300 KB.
- No framework by default. Vanilla JS modules (or a tiny library if the architect approves). Code-split the console from the public app.
- System font stack (SF Pro on Apple devices). No web-font download unless Sable requires one.
- Images: SVG icons; PNG app icons generated at build time; `loading="lazy"` below the fold.
- Translucent "glass" effects (`backdrop-filter`) are costly. Limit blur layers, and provide a solid fallback for `prefers-reduced-transparency` and low-power devices. Safari ignores that query, so the default glass must already pass contrast (D-24); glass stays on navigation and sheets only.
- Live-run UX: show step-by-step progress quickly; never block the UI thread while waiting on functions.
- Measure with Lighthouse CI (performance and accessibility) on deploy previews, plus a real iPhone and a real Android phone before each release.
