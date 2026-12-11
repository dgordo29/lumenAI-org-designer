# Modal views: sheets, alerts and action sheets (HIG)
Source: https://developer.apple.com/design/human-interface-guidelines/sheets
Source: https://developer.apple.com/design/human-interface-guidelines/alerts
Source: https://developer.apple.com/design/human-interface-guidelines/action-sheets
Retrieved: 2026-12-11

HIG Sheets change log: button placement guidance updated March 24, 2026.

## Sheets
- For a **scoped task closely related to the current context** (supply info, pick a location).
- iOS sheets can be **modal** or **nonmodal** (nonmodal lets people keep working in the parent view).
- Buttons: **Cancel** (or Close) dismisses without saving; **Done** dismisses after completing or saving;
  **Back** goes to a previous step and does not dismiss.
- **Always pair Done** with Cancel (or Back on later steps). **Never show Cancel, Done and Back together.**
- iOS placement: Cancel on the **leading** edge, Done on the **trailing** edge. In a multi-step sheet,
  step 1 has Cancel (leading) + inactive Done; later steps replace Cancel with Back; Done becomes active
  on the final step.
- **One sheet at a time**; close the first before opening another.
- For complex or long flows, consider a full-screen modal instead.
- **Detents:** `large` (full height) and `medium` (about half). Medium allows progressive disclosure;
  compose-like content should be large only.
- **Include a grabber** on resizable sheets; it works with VoiceOver and can be tapped to cycle detents.
- **Support swipe to dismiss**; if there are unsaved changes, confirm with an action sheet.
- Adopting Liquid Glass adds: half sheets are inset from the screen edge; at full height the sheet
  becomes more opaque.

## Alerts
- For **critical information people need right away**: problems, warnings about destroying data,
  confirming an important action they started.
- **Use sparingly.** Don't use an alert merely to inform; show non-actionable info in context.
- **Don't alert on common, undoable actions**, even destructive ones. Do alert on uncommon,
  irreversible ones.
- **Don't show an alert at launch.** For startup problems such as no network, show cached or placeholder
  data with a nonintrusive label.
- Content: title, optional message, **up to three buttons**. Direct, neutral, approachable tone; don't be
  oblique, accusatory or hide severity.
- **Title:** describe what happened, the context and why. Not "Error" or "Error 329347 occurred"; no more
  than two lines. Sentence case with punctuation for full sentences; title case for fragments.
- **Message:** only if it adds value; short, complete sentences. Don't explain the buttons.
- **Buttons:** one or two words describing the result ("View All", "Reply"). "OK" only for purely
  informational alerts; avoid "Yes"/"No". **"Cancel"** always titles the cancel button. Title-style
  capitalization, no ending punctuation.
- Placement: likely/default button on the **trailing** side (or top of a stack); Cancel leading/bottom.
- **Destructive style** only for destructive actions the person didn't deliberately choose. Include
  Cancel whenever there's a destructive action; never make Cancel the default.
- iOS: use an **action sheet, not an alert, for choices tied to an intentional action**; avoid alerts that
  scroll.

## Action sheets
- Modal choices related to an action the person started (e.g. cancel a draft → Delete Draft / Save Draft).
- Use sparingly; single-line title; message only if needed.
- Cancel button at the **bottom**; destructive choices styled destructive and placed at the **top**.
- iOS: use an action sheet, not a menu, for action-related choices; avoid scrolling action sheets.
- With Liquid Glass, action sheets originate from the element that triggered them.

## What this means for LumenAI
- Sheets: Sign in, Assumptions detail, Install instructions, Wage source detail. Each has a grabber, a
  medium detent where content is short, Cancel/Close leading and (where something is confirmed) Done
  trailing. Sign-in is a single-step sheet: Cancel + "Send Link".
- Alerts are rare. Leaving the Run screen needs no alert, because runs keep going on the server and can
  be resumed. (1) Tapping "Stop Run" during a live run → alert "Stop this run?", message "It still counts
  toward today's 3 runs.", buttons **Cancel** (leading) and **Stop Run** (trailing). Stop Run is not given
  the destructive style because the person deliberately chose it (HIG rule above). (2) Console: "Approve
  and Deploy" confirm. Quota-reached and offline are **not** alerts; they are inline states.
- No alert on first launch, ever; the sample report loads instead (D-15).
- Discarding a typed business description uses an action sheet: "Discard Description" (destructive, top)
  / "Keep Editing" (bottom).
