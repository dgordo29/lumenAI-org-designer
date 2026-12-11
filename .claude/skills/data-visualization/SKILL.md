---
name: data-visualization
description: "Render the org chart and cost comparison so they read well on a phone and work for screen readers. Use when building or designing the org chart, role cards or cost views."
user-invocable: false
---
# Data visualization: org chart and cost comparison

- Org chart = a tree built **in code** from the Org Designer's `reportsTo` links. Render it as a nested list (`<ul role="tree">` pattern, or plain nested lists with headings), styled as a chart on wide screens and as an indented outline on phones. No canvas-only charts.
- Role cards and chart nodes sit on opaque surfaces, not glass (D-24).
- Node badges: Agent, Hybrid (agent drafts, human approves), Human. Never rely on color alone: use icon + text label.
- Every chart has a table alternative (a "View as table" toggle): role, staffing, SOC title, approval gates, connector count.
- Cost comparison: a horizontal range bar per role (agent estimate low–high vs. the median wage for those task hours), with the numbers printed next to the bar. The table view lists the same numbers. Label everything "Estimate"; show "derived" next to monthly and annual wages.
- Keep it legible at 320 px wide and at 200% zoom. Tap targets ≥ 24 px (44 px preferred, per Apple HIG).
- Use `d3-hierarchy` only if the architect approves; otherwise a simple CSS grid or flex tree.
