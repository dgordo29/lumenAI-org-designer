# Feedback and error states (HIG)
Source: https://developer.apple.com/design/human-interface-guidelines/feedback
Source: https://developer.apple.com/design/human-interface-guidelines/writing
Source: https://developer.apple.com/design/human-interface-guidelines/alerts
Retrieved: 2026-12-11

## What feedback communicates
- Current **status**; **success or failure** of an important task; a **warning** about negative
  consequences; a chance to **correct a mistake**.
- Match delivery to significance: status can be passive (people check when they want); a warning about
  data loss must interrupt.

## Best practices (Feedback)
- **Make all feedback accessible**: combine color, text, sound and haptics so it reaches people who mute,
  look away, or use VoiceOver.
- **Integrate status feedback into the interface**, near the items it describes (Mail's toolbar shows the
  last update and unread count).
- **Alerts for critical, ideally actionable information** only; overuse kills their impact.
- **Warn before unexpected, irreversible data loss**; don't warn when loss is the expected result.
- **Confirm significant completed actions** when it matters (Apple Pay); people expect success and mainly
  need to hear about failure.
- **Show when a command can't be carried out, and why** (Maps: can't route from a place to itself).
- watchOS: avoid indeterminate spinners; reassure people that a notification will arrive.

## Error messages (Writing)
- Best is to **help people avoid errors**. When needed, show the error **close to the problem**, **avoid
  blame**, say **what to do** to fix it.
- Skip interjections like "oops!" or "uh-oh"; they can sound insincere.
- If language can't fix a common error, **rethink the interaction**.
- Avoid "we": "We're having trouble loading this content" is less clear than "Unable to load content."

## Startup problems (Alerts)
- Don't alert at launch. With no network, show cached or placeholder data plus a **nonintrusive label**
  describing the problem.

## What this means for LumenAI
| Situation | Delivery | Example copy |
|---|---|---|
| Run step working | passive, inline in the step list, plus a polite live-region update | "Step 3 of 5: Choosing tools for each role" |
| Run step failed | inline on that step, with a recovery action; Run tab badge | "Couldn't finish choosing tools. Your other steps are kept." [Try Step Again] |
| Run finished | inline result + polite announcement; no alert | "Your report is ready." |
| Daily limit reached | inline state on Run, before the person types anything if possible | "You've used today's 3 live runs. Runs reset at midnight Eastern." |
| All-users limit reached | inline state on Run | "Live runs are paused for today. They reset at midnight Eastern." |
| Offline | nonintrusive banner; cached sample and past reports stay usable | "You're offline. The sample report and past reports still work." |
| Form error | under the field, says what to do | "Add a few words about what your team does each day." |

- Never "Error", "Something went wrong" alone, "Oops", or "We…". Name what didn't happen and the next step.
- Status uses icon + text + color, never color alone; announcements use `aria-live="polite"`
  (implementation detail for the frontend engineer).
- Costs stay labeled "Estimate" in every success state (D-16).
