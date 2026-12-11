# Example 02 — Progress/wait pattern for a 60–120 s, 5-step run (Wren)

What it shows: a reusable pattern for LumenAI's live run, where five crew steps run in order (each p95
≤ 30 s, ≤ 15 s for Haiku steps, 45 s hard timeout; D-08/D-09), so the whole run usually takes 1–2 minutes.

Why it's good: it follows HIG Progress indicators and Loading point by point — determinate where we
honestly can be, always moving, accurate, cancellable, never blocking — and it works with VoiceOver and
Reduce Motion. Every rule cites its source.

---

## 1. Choice of indicator
| Option | Verdict | Reason |
|---|---|---|
| Single spinner | No | Indeterminate for 2 minutes; HIG: prefer determinate when possible |
| Percentage bar | No | We only know step boundaries; a smooth % would be invented. HIG: "be as accurate as possible"; uneven pace "can even feel deceptive" |
| **Step list "Step N of 5" + per-step activity** | **Yes** | Determinate at the step level (true information), indeterminate inside a step, consistent location |

HIG: "Don't switch from the circular style to the bar style" → the per-step indicator is always the same
small circular activity glyph; the overall indicator is always the step list.

## 2. Layout (compact width)
```
Run in progress                       ← large title, h1, focus target on start
Most runs take 1 to 2 minutes. You can leave this screen; the run keeps going.
┌ step list (opaque surface) ─────────────────────────┐
│ ✓ Step 1 of 5: Mapping your daily work      Done     │
│ ◌ Step 2 of 5: Designing roles              Working… │  ← current step, bold
│ ○ Step 3 of 5: Choosing tools for each role Waiting  │
│ ○ Step 4 of 5: Placing human approvals      Waiting  │
│ ○ Step 5 of 5: Estimating workload and cost Waiting  │
└─────────────────────────────────────────────────────┘
While you wait: what each step does  ⌄                 ← optional, collapsed
[ Stop Run ]                                            ← secondary button, 44 px tall
```
- Status is icon + word + weight, not color alone [HIG Accessibility].
- Step names describe the work in plain words; never "Loading…" [HIG Progress indicators: avoid vague
  terms like "loading"].

## 3. Timeline and behavior
| Time | What the person sees | Source |
|---|---|---|
| 0 s (tap Run) | Screen switches immediately; step 1 "Working…"; focus to title | HIG Loading: show something as soon as possible |
| each step boundary | Previous step ✓ Done; next step Working…; one polite announcement | HIG VoiceOver: inform about content changes |
| 30 s into one step | Line under the step: "This step is taking a little longer than usual." | HIG Progress: keep moving; explain stalls |
| 45 s (hard timeout) | Step shows failure state with [Try Step Again] (see example 01, S3-F) | HIG Progress: help people understand the problem and what to do |
| any time | Person may switch tabs or lock the phone; Run tab shows "Step 3 of 5" badge-free status; on return the list is current | HIG Loading: let people do other things |
| finish | "Your report is ready." + [View Report]; focus moves to it; no alert, no auto-navigation timer | HIG Feedback: confirm significant completion; HIG Accessibility: avoid time-boxed UI |

- "While you wait" disclosure explains each step in one sentence (HIG Loading: give people something
  interesting during an unavoidably long wait). It never auto-expands.
- No fake ETA countdown. The only time statement is the honest range "1 to 2 minutes" (HIG: accuracy).

## 4. Cancel
- [Stop Run] is offered because stopping is safe for data, but it has a cost (the run was charged at start,
  D-11), so it confirms with an alert: "Stop this run?" / "It still counts toward today's 3 runs." /
  Cancel · Stop Run [HIG Progress: let people halt; warn when halting has a negative consequence].

## 5. Accessibility details
- Live region: one `polite` region containing only the latest sentence, e.g. "Step 2 of 5 done: Designing
  roles." Updated at step boundaries, failure and completion only (5–7 announcements per run).
- The step list is an ordered list; the current item has `aria-current="step"`.
- Reduce Motion: the activity glyph becomes static and the word "Working…" carries the state; step
  transitions fade instead of sliding [HIG Accessibility: Reduce Motion].
- Text at 200%: status words wrap under step names rather than truncating [HIG Typography].
- Targets: [Stop Run], [Try Step Again], [View Report] ≥ 44 × 44 px [HIG Accessibility].

## 6. Resume and failure recovery
- Runs are resumable: the client polls the run record; reopening the app returns to this screen with the
  real state [HIG Launching: restore previous state].
- Offline mid-run: banner "You went offline during the run. It keeps going on the server; progress will
  update when you're back online." The list keeps its last known state; nothing pretends to advance.

## 7. Engineering hooks needed (for the orchestrator to route)
- netlify/diagnostic-crew engineers: expose per-step status (`waiting|working|done|failed`) and step
  start time in the run record so the client can show the 30 s "longer than usual" line.
- frontend engineer: poll interval and live-region wiring; never advance a step on a timer.
- Resolved by D-27: a run counts once, at start; step retries inside the run are free (up to 2 per
  step), and a run that fails because of our error doesn't count. Example 01's copy follows this.

Not run: interaction spec. Its strings are included in example 01's copy blocks, which pass the
banned-words check (`node --test 01-check-banned-words.test.mjs` → 4 passed, 2026-12-11).
