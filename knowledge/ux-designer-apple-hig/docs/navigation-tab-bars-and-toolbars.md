# Navigation: tab bars and toolbars / navigation bars (HIG)
Source: https://developer.apple.com/design/human-interface-guidelines/tab-bars
Source: https://developer.apple.com/design/human-interface-guidelines/toolbars
Source: https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass
Retrieved: 2026-12-11

HIG Tab bars change log: Liquid Glass guidance July 28 and December 16, 2025; terminology/art June 8, 2026.
Note: the HIG no longer has a separate "Navigation bars" page. Toolbars covers it: "In iOS, a
navigation-specific toolbar is sometimes called a navigation bar."

## Tab bars
- Purpose: move between **top-level sections** while preserving each section's navigation state.
- **Navigation, not actions.** Controls that act on the current view go in a toolbar.
- **Keep the tab bar visible** across sections; only a modal may cover it.
- **Fewer tabs are easier**; avoid overflow (the trailing tab becomes "More" when space runs out, which
  hides content). For customizable tab bars, a default of **five or fewer**.
- **Don't disable or hide tabs** when their content is unavailable; explain why the section is empty.
- **Label every tab**, single words where possible. Prefer filled icons.
- **Badges** (red oval with number or "!") only for critical information.
- Over colorful content, prefer a monochrome tab bar or an accent with clear differentiation.
- iOS: the tab bar **floats above content** at the bottom on a Liquid Glass background; it can
  **minimize on scroll** (people restore it by tapping a tab or scrolling to top). A search tab can sit
  at the trailing end.

## Toolbars and navigation bars
- A toolbar holds the **view title**, **navigation controls** (back, search) and **actions**.
- **Avoid overcrowding**; overflow goes to a More menu, used only if needed.
- **Reduce custom toolbar backgrounds and tinted controls**; let content inform the look.
- **Titles:** useful per view, **not the app name**, concise, **under 15 characters**.
- **Use the standard Back and Close buttons** with standard symbols; "don't use a text label that says
  Back or Close". Custom versions must look and behave the same.
- **Actions:** support the main tasks; symbols over text except for actions like Edit; borderless
  system-style symbols.
- **One primary action** with the prominent style (e.g. Done, Submit), on the **trailing** side.
- Groupings: leading (back, title), center (common controls), trailing (primary action, search, More).
  Aim for at most **three groups**; separate text-labeled actions with space.
- iOS: prioritize only essential items; **use a large title** that shrinks to a standard title on scroll
  and grows again at the top.

## Liquid Glass navigation layer (Adopting Liquid Glass)
- Navigation floats in the topmost glass layer; keep a navigation structure clearly distinct from content.
- Every toolbar icon needs an accessibility label.

## What this means for LumenAI
- Tab bar (phone): **Sample · Run · Reports** (three single-word labels, filled icons, always visible).
  Admin users get a fourth tab, **Console**. No tab is ever hidden or disabled when signed out: Run
  and Reports show a sign-in empty state instead (HIG: explain why content is unavailable).
- The tab bar does not minimize while a run is in progress, so the Run tab's status badge stays visible.
- Badge on the Run tab only for something that needs attention (a step failed, or the run finished while
  the person was in another tab). Not for marketing.
- Top bar: large title per screen ("Run", "Report", "Sample"), collapsing on scroll. The business name
  goes in the content, not the title (keeps titles < 15 characters).
- Back uses a chevron icon with `aria-label="Back"`, not a text button, matching the standard control.
- One prominent action per toolbar: "Run" on intake, "Done" in sheets.
- Web caveat: we evoke the pattern; we must not fake native behaviors we can't deliver (the
  `apple-hig` skill already says this). Swipe-back is left to the browser.
