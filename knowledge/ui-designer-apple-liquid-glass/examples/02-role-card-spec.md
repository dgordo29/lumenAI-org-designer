# Example 02 — Role card component spec (Sable)

What it shows: a complete visual spec for the report's role card, the way Sable hands it to the
frontend engineer: anatomy, measurements in CSS px, token references (from `01-glass-tokens.css`),
every state, light/dark/increased-contrast behavior and accessibility notes.

Why it's good: it applies the sourced rules directly. The card is **content**, so it is an opaque
surface, never Liquid Glass (HIG Materials; owner decision **D-24**: role cards are opaque, glass is
only for navigation, toolbars, tab bars and sheets). The badge pairs color with an icon and a word (HIG Color,
"inclusive color"). Cost is labeled **Estimate**, shown as a range, with assumptions and the wage source
one tap away (D-16). Targets are ≥ 44 px (HIG Accessibility). Text reflows at 200% (HIG Typography).

---

## 1. Anatomy (compact width, 390 px viewport)

```
┌──────────────────────────────────────────────┐  ← .surface, radius 20, 1px --color-border
│ [◆ Agent]                         Leasing    │  row 1: badge chip (leading), department (trailing, footnote)
│                                              │
│ Leasing agent                                │  row 2: role title (headline 17/22 semibold)
│ Answers rental inquiries, books showings     │  row 3: summary (subhead 15/20, secondary, max 2 lines then wrap)
│                                              │
│ Estimate                                     │  row 4: label (caption 12/16, semibold, uppercase OFF)
│ $310–$540 a month                            │  row 5: range (title-2 22/28 semibold, tabular numerals)
│ Median local wage for these task hours:      │  row 6: comparison (footnote 13/18, secondary)
│ $1,420 a month (BLS OEWS, May 2025, derived) │
│                                              │
│ [ Assumptions  ⌄ ]          [ Approvals: 2 ] │  row 7: two 44px-tall capsule buttons
└──────────────────────────────────────────────┘
```

Figures above are placeholders for layout; real numbers come from `economics.ts` and the snapshot.

## 2. Measurements and tokens

| Part | Value | Token |
|---|---|---|
| Card width | viewport − 2 × 16 (compact); 1 of 2 columns ≥ 600 px | `--space-4` margins |
| Card padding | 12 all sides (16 at ≥ 600 px) | `--space-3` / `--space-4` |
| Card radius | 20 | `--radius-card` |
| Card fill / border | opaque surface, 1 px hairline | `--color-surface`, `--color-border` |
| Badge chip | height 24, padding 0 8, radius 8 (concentric: 20 − 12), icon 14 + gap 4 | `--radius-chip`, `--badge-*-bg/fg` |
| Department label | footnote 13/18, secondary | `--text-footnote`, `--color-text-secondary` |
| Role title | 17/22 semibold, primary | `--text-headline` |
| Summary | 15/20 regular, secondary | `--text-subhead` |
| "Estimate" label | 12/16 semibold, secondary | `--text-caption` |
| Range | 22/28 semibold, `font-variant-numeric: tabular-nums` | `--text-title-2` |
| Wage line | 13/18 regular, secondary | `--text-footnote` |
| Row gaps | 4 between title/summary; 12 between groups | `--space-1`, `--space-3` |
| Buttons | min-height 44, padding 0 16, capsule, 1 px border | `--target-min`, `--radius-capsule` |
| Gap between buttons | ≥ 8 (HIG suggests ~12 around bezeled controls; we use 12) | `--space-3` |

## 3. Badge variants (always icon + word + color)

| Verdict | Word | Icon shape (original, not SF Symbols) | Light bg / fg | Dark bg / fg |
|---|---|---|---|---|
| Agent | Agent | filled diamond ◆ | `#e8e6fd` / `#3b2fc9` | `#2b2650` / `#c9c4ff` |
| Hybrid | Hybrid | half-filled circle ◐ | `#fdf0d5` / `#7a4200` | `#3d2e12` / `#ffd08a` |
| Human | Human | outlined person ○ | `#dcf3f1` / `#00665c` | `#0f3532` / `#8fe3d8` |

- Shapes differ, so the badges stay distinct in grayscale and for color-blind readers.
- Measured in example 01: lowest badge text contrast 5.94:1 (light), 8.57:1 (dark).
- Under `prefers-contrast: more`: badge gets a 1 px border in its fg color; Hybrid fg darkens to `#5c3200`
  (light) / lightens to `#ffe2b3` (dark).

## 4. States

| State | Visual change |
|---|---|
| Default | as above |
| Pressed (whole card is not a button; only the two buttons are) | button fill `--color-border` at 100%, no scale animation |
| Focus-visible (buttons) | 2 px outline `--color-accent`, 2 px offset, follows the capsule radius |
| Assumptions expanded | disclosure chevron rotates 180° (instant under reduced motion); list appears below row 7 inside the card: model, tasks/month, tokens/task, review minutes, connector subscriptions, wage source and data year (D-16) |
| Wage missing (suppressed BLS cell) | wage line reads "Local wage not published for this role in this area. Showing Florida median (derived)." — never blank |
| Lower-fidelity wage (PayCrunch fallback, D-06) | wage line ends with "(lower-fidelity source)" and links to the source credit |
| Human verdict | range row replaced by "Stays with your team"; no cost shown for an agent that wouldn't exist |
| Loading (report still arriving) | skeleton bars at the same sizes, opaque `--color-border` fill, no shimmer under reduced motion |

## 5. Light, dark, increased contrast
- Light: white card on `#f2f2f7` page. Dark: `#1c1c1e` card on black page, hairline `rgba(235,235,245,.18)`.
- Increased contrast: border becomes `--color-border-strong`; secondary text becomes primary color.
- No translucency anywhere in the card, so Reduce Transparency changes nothing here (by design).

## 6. Accessibility and content
- Markup: `<article aria-labelledby="role-title-…">` with the title as an `<h3>`; badge icon `aria-hidden="true"`,
  badge word is real text.
- The range reads naturally: render "$310–$540 a month" with an en dash and add a visually hidden
  "to" via `aria-label="Estimated agent cost, $310 to $540 a month"` on the range element.
- At 200% text or < 340 px width: department label moves under the badge; the two buttons stack full-width.
- Banned words (D-16) never appear: no "save", "savings", "replace your staff", "headcount reduction".
  The comparison is framed as "Median local wage for these task hours", not as a difference.

## 7. Hand-off checklist for the frontend engineer
- [ ] Uses `.surface`, never `.glass`
- [ ] All colors via tokens; no hex values in component CSS
- [ ] Buttons ≥ 44 px tall; focus ring visible in all themes
- [ ] Assumptions list present for every agent or hybrid cost
- [ ] Checked at 320 px wide, 200% text, light, dark, `prefers-contrast: more`

Not run: this is a design spec, not code. Its color pairs are the badge tokens verified by example 01
(`node --test 01-glass-tokens.test.mjs` → 6 passed, 2026-12-11).
