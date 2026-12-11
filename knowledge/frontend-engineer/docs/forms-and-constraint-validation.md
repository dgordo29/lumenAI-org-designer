# Forms: labels, constraint validation and error messages
Source: https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Constraint_validation
https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/maxlength
https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/label
https://www.w3.org/WAI/tutorials/forms/notifications/
Retrieved: 2026-12-11

## Labels (MDN `<label>`)
- Clicking or tapping a label focuses or activates its control, which gives a bigger touch target.
- **Explicit** association: `<label for="desc">` plus `<textarea id="desc">`. **Implicit**: nest the control inside the label.
- MDN recommends explicit `for`/`id`, because not all assistive tech supports implicit association. You may do both.

## Built-in constraints
- Attributes: `required`, `minlength`, `maxlength`, `min`, `max`, `step`, `pattern`, plus `type` (`email`, `url` -> `typeMismatch`).
- Each failure sets a `ValidityState` flag on `el.validity`: `valueMissing`, `tooShort`, `tooLong`, `typeMismatch`, `patternMismatch`, `rangeUnderflow`, `rangeOverflow`, `stepMismatch`, `customError`, and `valid`.
- `maxlength` is measured in **UTF-16 code units**, which is not always the number of characters: an emoji can count as 2. Its value must be ≥ `minlength`.
- **`minlength`/`maxlength` are only checked on user-edited values**, not when script sets `.value`, even if you call `checkValidity()`.

## Validation API
- `el.checkValidity()` returns a boolean (static validation; this also drives `:valid`/`:invalid`).
- `el.reportValidity()` validates **and** shows the browser's message (interactive).
- The same two methods exist on `<form>`. Submitting the form also validates interactively.
- `el.setCustomValidity(msg)`: a non-empty string marks the field invalid with that message; `''` clears it. Clear it on every input, or the field stays invalid.
- `<form novalidate>` turns off interactive validation (constraints still exist and can be checked by script).
- `form.submit()` **skips** validation. Use `form.requestSubmit()` or a submit button click.
- Styling: `:required`, `:optional`, `:placeholder-shown`, `:valid`, `:invalid`.

## Accessible error feedback (W3C WAI Forms tutorial, "User Notification")
- Keep messages concise and clear, and say how to fix the problem.
- On submit with errors: list them at the top under a clear heading. Each item references the field label, describes the error, says how to correct it, and **links to the field**. If the list is inserted dynamically, give the container `role="alert"`.
- Tie each field to its message with `aria-describedby`.
- After a failed submit, move focus to the first invalid field.
- Inline feedback while typing is helpful for some checks (availability, strength). For format checks (dates), validate on blur instead.
- Use more than color: text plus icon plus border.

## Pattern for LumenAI's intake form
```html
<form id="intake" novalidate>
  <label for="desc">Describe your business</label>
  <p id="desc-hint">Who you serve, your team, and what eats your week.</p>
  <textarea id="desc" name="description" required minlength="80" maxlength="2000"
            aria-describedby="desc-hint desc-count desc-error"></textarea>
  <p id="desc-count" aria-live="polite">0 of 2,000 characters</p>
  <p id="desc-error" hidden></p>
  <button type="submit">Run diagnostic</button>
</form>
```
`novalidate` lets us show our own WAI-style messages, while the native constraints stay the source of truth (`checkValidity()`).

## What this means for LumenAI
- The business description is **untrusted input**. Client limits are UX only. The Netlify Function re-validates length (zod) and treats the text as data for prompt-injection defenses. Never echo it with `innerHTML`.
- Count characters the way the server limit counts them. If the server counts UTF-16 `.length`, the browser's `maxlength` agrees. Document whichever choice is made.
- Errors in plain language (ux-writing skill), linked and focusable. Zero serious axe violations (agent role).
