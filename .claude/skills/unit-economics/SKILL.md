---
name: unit-economics
description: "Cost-comparison math done in code: agent monthly cost ranges vs local wages, pricing.json, assumptions, labeling as estimates. Use when writing or reviewing economics.ts, pricing.json or cost UI."
user-invocable: false
---
# Unit economics (code only, never the model)

`netlify/functions/_lib/economics.ts` (D-31): pure functions in USD, computed at low/expected/high. Golden values (D-39): $24.18/h → $4,191.12/month and $50,294.40/year, both labeled derived. Tests: `tests/economics.test.mjs`.

```
modelCost  = tasksPerMonth × (inTok × P_in + outTok × P_out) / 1e6     # outTok includes thinking
review     = humanReviewMinutesPerMonth / 60 × medianHourly(approverSOC, area)
platform   = Σ connector subscriptions from data/connectors.json allocated to the role
agentMonthly = modelCost + review + platform
humanTaskMonthly = Σ tasks(volumePerMonth × minutesPerOccurrence / 60) × medianHourly(soc, area)
humanFullTimeMonthly = medianHourly(soc, area) × 173.33            # D-04, derived
annual = medianHourly × 2,080                                       # D-04, derived
```

- Inputs come from the crew (counts, tokens, minutes), the snapshot (wages) and `data/pricing.json` (versioned, reviewed by PR).
- Output: `{ low, expected, high, assumptions[], wageSource }`. Round to whole dollars for display and keep cents internally.
- **D-16:** label every agent cost "Estimate" and show its assumptions. Never output or display "savings", "save" or "replace" in claims, cost labels or report text (control labels such as a "Save" button are exempt, D-28). Present it as "estimated monthly agent cost vs. the median wage for these task hours".
- Golden tests with a fixed snapshot and pricing; edge cases: missing wage, annual-only occupation, zero volume, suppressed metro (fallback label).
