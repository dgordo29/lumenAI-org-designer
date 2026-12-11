# Example 03 — Before/after critique: glass misused on content (Sable)

What it shows: how Sable reviews a screen against the HIG material rules and fixes it, with each finding
tied to a source. The "before" is a plausible first draft of LumenAI's report screen.

Why it's good: it explains *why* each change is made, cites the rule, and keeps the beauty where it
belongs (the floating controls) while making the content readable.

---

## Before (draft)

```
[ page background: full-bleed purple→teal gradient ]
┌ top bar: glass ──────────────────────────────┐
│ Bayside Keys report                          │
└──────────────────────────────────────────────┘
┌ role card: glass, rgba(255,255,255,0.25), blur 30 ┐
│ Leasing agent  (badge: green dot only)            │
│ Save up to $1,100 a month                         │
└───────────────────────────────────────────────────┘
┌ role card: glass ┐ ┌ role card: glass ┐  ...12 more glass cards
┌ tab bar: glass, tinted brand purple, purple labels ┐
```

## Findings

| # | Problem | Rule and source | Fix |
|---|---|---|---|
| 1 | Role cards are Liquid-Glass-style panels | "Don't use Liquid Glass in the content layer" — HIG Materials | Cards become opaque `.surface` (example 01/02) |
| 2 | 14+ glass panels on one screen | "Use Liquid Glass effects sparingly… limit these effects to the most important functional elements" — HIG Materials; "avoid overcrowding or layering Liquid Glass elements on top of each other" — Adopting Liquid Glass | Glass only on top bar, tab bar, sheets |
| 3 | 25% white fill over a saturated gradient: text contrast depends on what scrolls behind | WCAG 1.4.3 needs 4.5:1; F83 failure (background images with insufficient contrast) — W3C | Content is opaque; glass fill alpha 0.78, verified worst-case ≥ 4.5:1 |
| 4 | Badge is a green dot only | "Avoid relying solely on color…" — HIG Color; "Convey information with more than color alone" — HIG Accessibility | Icon + word + color badge (example 02 §3) |
| 5 | "Save up to $1,100 a month", single number | D-16: banned word "save"; ranges, labeled Estimate, with assumptions | "Estimate · $310–$540 a month" + wage line + Assumptions |
| 6 | Tab bar tinted brand purple with purple labels over a purple backdrop | "Avoid using similar colors in control labels if your app has a colorful background… prefer a monochromatic appearance" — HIG Color (Liquid Glass color); tab bars page says the same | Monochrome tab bar; accent only on the selected tab's label/icon |
| 7 | Full-bleed gradient behind a data report | Glass "seeks to bring attention to the underlying content" — here the content is text and numbers, so a busy backdrop only competes | Calm neutral page background (`--color-bg`) |
| 8 | Bar title "Bayside Keys report" is 19 characters and crowds the bar | HIG Toolbars: "keep the title under 15 characters long so you leave enough room for other controls" | Large title "Report", company name as subtitle in content |

## After

```
[ page: --color-bg, neutral ]
┌ top bar: glass (regular), large title "Report" collapses on scroll ┐
Sample report for a hypothetical company.        ← banner, opaque (D-15)
┌ role card: opaque surface ───────────────────┐
│ [◆ Agent]                          Leasing   │
│ Leasing agent                                │
│ Estimate                                     │
│ $310–$540 a month                            │
│ Median local wage for these task hours: …    │
│ [ Assumptions ⌄ ]           [ Approvals: 2 ] │
└──────────────────────────────────────────────┘
┌ tab bar: glass, monochrome; selected tab in --color-accent ┐
```

Result: three glass surfaces instead of 16; every text pair measurable and passing; the material still
reads as Liquid-Glass-inspired because it sits where Apple puts it — on the floating controls.

Not run: design critique; figures in "Before" are illustrative. Token values referenced in the fixes are
the ones verified by example 01 (6 passed, 2026-12-11).
