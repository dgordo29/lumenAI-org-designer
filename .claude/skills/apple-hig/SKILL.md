---
name: apple-hig
description: "Apple Human Interface Guidelines applied to a web PWA: navigation, controls, sheets, feedback and iOS conventions. Use when designing flows and interactions."
user-invocable: false
---
# Apple Human Interface Guidelines (for a web app)

- Clarity, deference and depth: content first, chrome recedes; hierarchy through type size and weight, not decoration.
- Navigation: a bottom tab bar for the main areas on phones (Sample, Run, My reports; plus Console for the admin), large titles that collapse on scroll, a back affordance at the top left.
- Use sheets for focused subtasks (sign in, install instructions, assumptions detail), with a grabber and a clear Done/Cancel.
- Controls: 44 × 44 pt touch targets; segmented controls for view switches (Chart | Table); clear primary button per screen.
- Feedback: show progress for anything over 1 s (the five crew steps as a step list with status); reversible actions over confirmations; destructive actions in red with confirmation.
- Respect safe areas (`env(safe-area-inset-*)`), Dynamic Type (rem-based type), dark mode and reduced motion.
- Writing: short, plain, direct sentences; sentence case; verbs on buttons ("Run diagnostic", "Approve and deploy").
- It's a web app: don't fake native UI that doesn't behave natively (no fake status bar or swipe-back conflicts).
