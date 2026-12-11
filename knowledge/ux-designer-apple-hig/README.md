# Knowledge: ux-designer-apple-hig (Wren)

Reference notes from Apple's Human Interface Guidelines and worked flow examples for LumenAI. All HIG
pages retrieved 2026-12-11 via Firecrawl (JavaScript-rendered pages scraped with waitFor).

## docs/
- `docs/navigation-tab-bars-and-toolbars.md` — tab bars (navigation not actions, always visible, labels, badges), toolbars/navigation bars (titles < 15 chars, standard Back/Close, one prominent action, large titles).
- `docs/sheets-alerts-and-action-sheets.md` — sheets (Cancel/Done/Back placement, detents, grabber, swipe to dismiss), alerts (when not to use, titles, button titles), action sheets.
- `docs/loading-and-progress.md` — loading pattern and progress indicators (determinate first, accuracy, keep moving, cancel, avoid "loading").
- `docs/text-fields-and-keyboards.md` — text fields, keyboard types, keyboard layout guide, field hints and errors.
- `docs/feedback-and-errors.md` — feedback types and delivery, error message rules, LumenAI state table.
- `docs/writing.md` — voice, tone, clarity, action-oriented labels, no "we", empty states; LumenAI voice sheet and banned words.
- `docs/onboarding-launching-and-empty-states.md` — launch instantly, launch screen rules, optional onboarding, empty states with next steps.
- `docs/accessibility-voiceover-and-touch.md` — VoiceOver labels/headings/announcements, 44×44 pt targets, gesture alternatives, cognitive rules.

## examples/
- `examples/01-main-flow-spec.md` — describe → 5-step run → results → sign-in gate (3/day) → public sample, with loading, step failure, quota (user/global/monthly) and offline states; all UI copy in ```copy blocks.
- `examples/01-check-banned-words.test.mjs` — copy linter for that spec: D-16 banned words (+ "guaranteed"), HIG style (no "we", "oops", "click", bare "Error"), "$" requires "Estimate"; D-28 exemption for lines marked `[Button]`/`[Control]` (HIG rules still apply); with a self-test.
- `examples/02-progress-wait-pattern.md` — progress/wait pattern for a 60–120 s multi-step run: indicator choice, timeline, cancel, live regions, reduced motion, resume.

## How examples were verified
- 01: `node --test knowledge/ux-designer-apple-hig/examples/01-check-banned-words.test.mjs` → **4 passed, 0 failed**
  (2026-12-11, re-run after adding the D-28 control-label exemption): 13 copy blocks / 75 lines, 0 problems; self-test
  catches 9 known-bad strings; "Save" on a `[Button]`/`[Control]` line passes, the same word in copy fails.
- 02: interaction spec, not run; its strings appear in 01's copy blocks and pass the check.
- Optional heuristic review (example 3) was not written.

## Contradictions and cautions found
- HIG no longer has a separate "Navigation bars" page; it's part of Toolbars.
- HIG Toolbars: use the standard Back/Close symbols, not text labels "Back"/"Close".
- HIG Writing advises against possessive pronouns; the `apple-hig` skill's tab name "My reports" becomes "Reports" here.
- The `apple-hig` skill says "show progress for anything over 1 s"; HIG says "more than a moment or two" — no fixed threshold.
- Resolved by D-27: retrying a failed step is free (up to 2 retries per step); a run that fails because of our error doesn't count toward the user's 3 a day. Example 01's step-failure copy says so.
- Resolved by D-28: the D-16 banned words apply to claims and marketing copy, not to controls; a "Save" button label is fine.
