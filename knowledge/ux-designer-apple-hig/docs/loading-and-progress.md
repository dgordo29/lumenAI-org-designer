# Loading and progress indicators (HIG)
Source: https://developer.apple.com/design/human-interface-guidelines/progress-indicators
Source: https://developer.apple.com/design/human-interface-guidelines/loading
Retrieved: 2026-12-11

## Loading (pattern)
- "The best content-loading experience finishes before people become aware of it."
- **Show something as soon as possible**: placeholder text, graphics or animation, replaced as content
  arrives. A blank screen reads as a broken app.
- **Let people do other things** while content loads in the background.
- **If loading is unavoidably long, give people something interesting to look at**: tips, hints, intro to
  features. Estimate remaining time well enough to size that content.
- **Communicate that content is loading and how long it might take.** Determinate indicator when you
  know the duration, indeterminate when you don't.

## Progress indicators (component)
- Two types: **determinate** (known duration; bar fills leading→trailing, circle fills clockwise) and
  **indeterminate** (activity indicator / spinner).
- All progress indicators are transient: shown only while the operation runs.
- Best practices:
  - **Prefer determinate** where possible; it lets people decide whether to wait, come back or abandon.
  - **Be accurate**; even out the pace. "Showing 90 percent completion in five seconds and the last
    10 percent in 5 minutes" feels deceptive.
  - **Keep indicators moving**; a stationary indicator looks stalled. If the process stalls, explain the
    problem and what people can do.
  - **Switch indeterminate → determinate** once the duration becomes known.
  - **Don't switch between the circular and bar styles.**
  - Optional description: accurate and succinct. **Avoid vague terms like "loading" or
    "authenticating"**; they seldom add value.
  - **Consistent location** for the indicator.
  - **Let people halt processing** with Cancel when that's safe; add Pause if cancelling loses work.
  - **Warn when halting has a negative consequence** (alert to confirm or resume).
- iOS refresh control: pull-to-refresh is a hidden activity indicator; still update automatically; a
  title only if it adds value (e.g. last update time), not instructions.
- macOS: prefer a spinner for background tasks or tight spaces, and don't label it.

## Related (Feedback, Accessibility)
- Status feedback works best integrated near what it describes (see `feedback-and-errors.md`).
- Avoid UI that auto-dismisses on a timer (HIG Accessibility, Cognitive).

## What this means for LumenAI
- The 5-step crew run (60–120 s) is a **determinate, step-based** indicator: "Step 2 of 5" with five named
  steps, not a percentage bar we would have to fake. Each step has its own indeterminate state while
  working, so something always moves (or, under reduced motion, a "Working…" text label changes).
- Never invent smooth percentages inside a step; the crew reports step boundaries only. Accurate > smooth.
- Step descriptions say what is happening in plain words ("Mapping your daily tasks"), never "Loading…".
- People can leave the screen; the run continues server-side and the Run tab shows status (HIG: let people
  do other things). Coming back resumes the progress view.
- Cancel is offered ("Stop Run") with an alert, because stopping still uses a daily run (D-11).
- First paint shows the intake form or the sample report shell immediately; report sections render as
  skeletons, then content (HIG: show something as soon as possible).
- Full pattern: `examples/02-progress-wait-pattern.md`.
