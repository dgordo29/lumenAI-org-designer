# Core Web Vitals: LCP, INP, CLS thresholds
Source: https://web.dev/articles/vitals
https://web.dev/articles/lcp
https://web.dev/articles/inp
https://web.dev/articles/cls
Retrieved: 2026-12-11

## The three metrics (all "stable")
| Metric | Measures | Good | Notes |
|---|---|---|---|
| **LCP** (Largest Contentful Paint) | loading | ≤ **2.5 s** from navigation start | Render time of the largest image, text block or video in the viewport |
| **INP** (Interaction to Next Paint) | responsiveness | ≤ **200 ms** | 200–500 ms = needs improvement; **> 500 ms = poor** (web.dev INP) |
| **CLS** (Cumulative Layout Shift) | visual stability | ≤ **0.1** | Largest burst ("session window": shifts < 1 s apart, ≤ 5 s total) |

- Assess at the **75th percentile** of page loads, separately for mobile and desktop. A page passes only if all three meet "good" at p75.
- Field data beats lab data. Lighthouse can't measure INP; use **TBT** as the lab proxy.
- Measure in the field with the `web-vitals` library (`onLCP`, `onINP`, `onCLS`), sending with `navigator.sendBeacon` or `fetch(..., { keepalive: true })`.

## LCP details
- Candidates: `<img>`, `<image>` in SVG, `<video>` (poster or first frame), elements with a `url()` background image, and block elements with text.
- Excluded heuristically: opacity 0, full-viewport "background" elements, low-entropy placeholders.
- Only the element's **initial** size and position count. Images that haven't loaded and text still in the web-font block period aren't "rendered" yet.

## INP details
- Observes all **click, tap and keyboard** interactions over the page's life (not hover or scroll). Value = the longest, ignoring one outlier per 50 interactions.
- Latency = from input until the next frame is painted (input delay + processing + presentation).

## CLS details
- Shift score = impact fraction × distance fraction.
- Shifts within **500 ms of user input** are flagged `hadRecentInput` and excluded. So reserve space immediately when a click starts a slow request.
- New elements that don't move existing ones don't count. Animate with `transform`, not layout properties.

## What this means for LumenAI
- Budgets (mobile, p75): LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1, enforced with the qa-engineer via Lighthouse CI (TBT for INP) plus `web-vitals` field data.
- Landing page: the D-15 sample report is static JSON. Render its headline text first (likely the LCP element). Don't block it on fonts or the org chart module.
- Live run: the 5-step progress list is in the DOM, at full height, **before** the request starts. Each step updates text in place, so CLS stays 0 while results arrive over 30+ s.
- Keep handlers short. Build big org charts in chunks or after `requestAnimationFrame`, to protect INP on mid-range Android phones.
- Liquid Glass `backdrop-filter` is expensive on low-end devices. Measure INP with it on and offer a solid fallback (coordinate with Sable).
