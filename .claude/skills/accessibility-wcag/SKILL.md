---
name: accessibility-wcag
description: "WCAG 2.2 AA requirements for LumenAI's UI and how to test them. Use when designing, building or reviewing any screen."
user-invocable: false
---
# Accessibility (WCAG 2.2 AA)

Source: `docs/07-testing-and-accessibility.md`.

- Org chart: a tree or nested list with a table alternative; keyboard navigation (arrow keys if using `role="tree"`).
- Live run: an `aria-live="polite"` region announces "Step 2 of 5: Org Designer done". Move focus to the report heading when the run completes.
- Forms: visible labels, inline errors tied to inputs with `aria-describedby`, and the input preserved on error (3.3.7 Redundant Entry).
- WCAG 2.2 additions to meet:
  - 2.4.11 Focus Not Obscured: sticky glass bars must not hide focus
  - 2.5.7 Dragging Movements: no drag-only actions
  - 2.5.8 Target Size: ≥ 24 × 24 px
  - 3.2.6 Consistent Help
  - 3.3.8 Accessible Authentication: email and password with paste and password managers allowed (`autocomplete="email"`, `"current-password"`, `"new-password"`), plus Continue with Google; no cognitive tests (D-43)
- Contrast: text 4.5:1 and UI components 3:1, **measured on top of glass/blur backgrounds** in both themes. Provide solid fallbacks.
- Respect `prefers-reduced-motion` and `prefers-reduced-transparency` (Safari lacks the latter, so default glass must pass contrast on its own, D-24); support 200% zoom and 320 px reflow.
- Test: axe in Playwright on every page (zero serious or critical violations; minor and moderate reviewed), then manual checks with VoiceOver (iOS), TalkBack (Android) and keyboard only.
