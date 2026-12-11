# Writing: voice, tone and clarity (HIG)
Source: https://developer.apple.com/design/human-interface-guidelines/writing
Source: https://developer.apple.com/design/human-interface-guidelines/alerts
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-28

HIG Writing change log: new page February 27, 2023; language patterns and possessive pronouns clarified
December 16, 2025.

## Getting started
- **Determine your app's voice**: who you talk to, the vocabulary they know, how they should feel. Keep
  a list of common terms and use them consistently.
- **Match tone to context**: direct for serious situations (Fall Detection), light for celebrations.
- **Be clear**: every word earns its place; fewer words when possible; read it out loud.
- **Write for everyone**: simple, plain language; no jargon or gendered terms; write with accessibility
  and localization in mind.

## Best practices
- **Consider each screen's purpose**: most important information first; split ideas across screens.
- **Be action oriented**: active voice; buttons and links use verbs. "Send" beats "Let's do it!".
  Avoid "Click here"; describe the destination ("Learn more about UX Writing"), which also helps screen
  readers.
- **Build language patterns** and reuse them.
- **Pick capitalization rules per element type** and apply them consistently (title case is more
  formal, sentence case more casual).
- **Multi-step flows**: start with something like "Get Started", be consistent with "Continue" or "Next",
  finish with "Done".
- **Possessive pronouns sparingly** ("Favorites", not "Your Favorites"); **avoid "we"** entirely,
  especially in errors.
- **Write for the device**: "tap" on touch devices, not "click"; small screens need brevity.
- **Empty states**: give clear next steps and a button or link; don't put crucial info in a temporary
  empty state.
- **Clear error messages**: close to the problem, no blame, say how to fix; no "oops".
- **Choose the right delivery method** for urgency (notification, alert, action sheet).
- **Settings labels**: describe what the setting does when on; link directly to settings rather than
  describing where they are.
- **Text field hints**: label every field, give format hints, put errors next to the field, instruct
  rather than scold.

## From Alerts
- Neutral, approachable, direct tone; never accusatory or masking severity.
- Button titles: one or two words naming the result; "Cancel" for cancel; title-style capitalization.

## LumenAI voice sheet (applies the above)
- Voice: a calm, plain-spoken advisor for a busy owner. Honest about uncertainty.
- Terms list (use exactly these): **live run**, **sample report**, **role**, **Agent / Hybrid / Human**,
  **approval**, **connector**, **Estimate**, **Assumptions**, **median local wage**, **derived**.
- Capitalization: buttons and alert titles that are fragments in title case ("Run Again", "Stop Run");
  body, banners, and full-sentence titles in sentence case.
- Flow verbs: "Get Started" → "Run" → "Done". Not "Submit", "Go", "Let's do it".
- "Tap", never "click". No "we"; no "oops".
- Cost language (D-16): "Estimate", ranges "$X–$Y a month", "Assumptions", "median local wage for these
  task hours (BLS, derived)". **Banned:** "save", "savings", "replace your staff", "headcount reduction"
  (D-16), and "guaranteed" (the `ux-writing` skill adds it). The ban covers claims and marketing copy;
  control labels are exempt (D-28), so a "Save" button or "Save Draft" action is fine. Mark them
  `[Button]`/`[Control]` in copy blocks so the checker can tell them apart.
- Scope language (D-02): "LumenAI recommends tools. It never connects to your systems or asks for their
  passwords."

## What this means for LumenAI
- Every string in a flow spec is checked by a script against the banned list (see
  `examples/01-check-banned-words.test.mjs`), mirroring QA's build-time test.
- Reports never claim outcomes; they describe what an agent could do and what it would cost, as a range.
