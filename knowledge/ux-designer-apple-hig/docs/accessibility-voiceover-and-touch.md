# Accessibility for flows: VoiceOver, touch targets, cognition (HIG)
Source: https://developer.apple.com/design/human-interface-guidelines/accessibility
Source: https://developer.apple.com/design/human-interface-guidelines/voiceover
Retrieved: 2026-12-11

HIG VoiceOver page created March 7, 2025 (guidance moved out of Accessibility).

## Principles
Accessible interfaces are **intuitive**, **perceivable** (never one channel only) and **adaptable**.

## VoiceOver
- **Alternative labels for all key elements**; make generic system labels more descriptive; label custom
  elements; keep labels current when content changes.
- **Describe meaningful images** (only what the image itself conveys); **exclude decorative images**.
- **Charts and infographics**: a concise description of what they convey, and make their interactions
  available to VoiceOver.
- **Titles and headings**: a unique title per screen is the first thing VoiceOver reads; accurate section
  headings build the mental model.
- **Group, order and link** related elements (an image with its caption) so they're read together;
  VoiceOver reads in the language's reading order.
- **Announce visible content or layout changes**; unexpected changes break people's mental map.
- **Support the rotor** (navigate by headings, links, etc.).

## Mobility and touch
| Platform | Default control size | Minimum |
|---|---|---|
| iOS, iPadOS | 44×44 pt | 28×28 pt |
| watchOS | 44×44 pt | 28×28 pt |
- Spacing: about 12 pt padding around bezeled elements, 24 pt around borderless ones.
- Simple gestures for frequent actions; **always an on-screen alternative to gestures** (e.g. a button as
  well as swipe-to-dismiss).
- Support Voice Control (good labels), Full Keyboard Access, Switch Control.

## Vision (flow-relevant)
- Support **≥ 200% text**; WCAG AA contrast (4.5:1 up to 17 pt, 3:1 at 18 pt or bold, per Apple's table).
- Never convey information by color alone.

## Cognitive
- Simple, consistent, familiar interactions.
- **Minimize time-boxed UI**; prefer explicit dismissal.
- Respect **Reduce Motion** (fades instead of movement; no blur animations).
- Assistive Access guidance: one interaction per screen for multistep flows; confirm twice for hard-to-undo
  actions.

## What this means for LumenAI
- Screen titles are unique: "Sample report", "New run", "Run in progress", "Report", "Reports".
- Focus order on Run: title → description field → Run button → remaining-runs line. After tapping Run,
  focus moves to the progress heading "Run in progress".
- Live-region plan (polite): announce each step change once ("Step 2 of 5 done: Designing roles");
  announce failure and completion; no announcement for every animation tick.
- Org chart: a text summary ("14 roles: 5 Agent, 6 Hybrid, 3 Human") plus a Chart | Table switch; the table
  is the full accessible equivalent (HIG: make charts fully accessible).
- Every tappable control ≥ 44×44 CSS px, including the tab bar items, sheet grabber area and the
  Assumptions disclosure.
- Sheets dismiss by swipe **and** a visible Close/Cancel button.
- Nothing auto-dismisses: the "report ready" banner stays until dismissed.
- Badges are read as words ("Agent"), icons are hidden from VoiceOver.
- Test with VoiceOver on iOS Safari and with keyboard only on desktop (qa-engineer).
