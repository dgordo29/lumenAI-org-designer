# Example 01 — Main flow spec: describe → live run → results → sign-in gate → sample (Wren)

What it shows: the core LumenAI flow as Wren hands it to Sable and the frontend engineer: screens, every
state (loading, step failure, quota reached, offline), focus and announcements, and the exact UI copy.

Why it's good: each decision traces to an HIG rule (cited inline as [HIG page]) or an owner decision
(D-xx). All user-facing strings live in ```copy blocks so a script can check them against D-16's banned
words and HIG style rules (`01-check-banned-words.test.mjs`).

Conventions: `[Button]` = button label; *(a11y)* = accessibility note; ⟶ = transition. Inside a ```copy block, a line that starts with `[Button]` or `[Control]` is a control label: D-28 exempts it from the D-16 banned words (a "Save" button is fine), but HIG style rules still apply.

---

## Map

```
Sample report (S0, first screen, no account) ──[Try It With Your Business]──▶ Describe (S1)
Describe (S1) ──[Run]── signed out ──▶ Sign-in sheet (S2) ──link opened──▶ back to S1, text kept
Describe (S1) ──[Run]── signed in, runs left ──▶ Run in progress (S3) ──▶ Report (S4)
S3 ── step fails ──▶ S3-F (retry that step)          S1/S3 ── no runs left ──▶ S1-Q states
S1/S3 ── offline ──▶ S-OFF states                    Tab bar: Sample · Run · Reports (S5)
```

## S0 — Sample report (landing, D-15)
- Loads static `site/sample/report.json`: no API call, instant [HIG Launching: launch instantly; Onboarding:
  let people experience the app first].
- Same layout as S4, plus a persistent banner.

```copy
Sample report for a hypothetical company.
Bayside Keys Property Management · 14 people · Tampa Bay area
Try It With Your Business
```
*(a11y)* Banner is the first item after the title; not a live region (it's static).

## S1 — Describe your business (intake)
- Large title "New run" [HIG Toolbars: large title]. One text view, one primary button [HIG Toolbars: one
  prominent action].
- Hint text is not the label [HIG Text fields]. Errors under the field, saying what to do [HIG Writing].
- Remaining-runs line is always visible under the button so the limit is never a surprise [HIG Feedback:
  integrate status].

```copy
New run
Describe your business
What you do, how many people work there, and the tools you use today.
Run
3 of 3 live runs left today. Runs reset at midnight Eastern.
LumenAI recommends tools. It never connects to your systems or asks for their passwords.
```

Field errors:
```copy
Add a few words about what your team does each day.
About 200 characters left.
That's over the limit. Shorten it by 120 characters to continue.
```

### S1-Q — Quota states (D-11), shown inline on S1 before typing where possible
```copy
You've used today's 3 live runs.
Runs reset at midnight Eastern. The sample report is always available.
See the Sample
```
```copy
Live runs are paused for today because the daily limit for all users was reached.
Runs reset at midnight Eastern. The sample report is always available.
See the Sample
```
```copy
Live runs are paused for the rest of this month.
The sample report and your past reports are still available.
See the Sample
```
- The Run button stays visible but inactive, with the reason directly above it [HIG Tab bars: explain why
  content is unavailable rather than hiding]. Not an alert [HIG Alerts: avoid alerts that only inform].

## S2 — Sign-in gate (sheet)
- Appears only when a signed-out person taps Run; the description text is kept [HIG Onboarding: postpone
  setup until needed]. Email and password, or Continue with Google (D-43; magic links are off).
- Single-step sheet: Cancel (leading) + primary action [HIG Sheets]. Grabber; medium detent.

```copy
Sign in to run a live diagnostic
Live runs use real AI calls, so each account gets 3 a day. The sample report needs no account.
Email
name@example.com
Send Link
Continue with Google
Cancel
Check your email. Open the link on this device to continue.
That email address looks incomplete. Check it and try again.
```
*(a11y)* Focus moves to the sheet title on open and returns to Run on close.

## S3 — Run in progress (5 visible steps, 60–120 s)
- Step-based determinate progress [HIG Progress indicators: prefer determinate; be accurate]. Detailed
  timing pattern: `02-progress-wait-pattern.md`.
- The person can leave; the run keeps going and the Run tab shows status [HIG Loading: let people do other
  things].

```copy
Run in progress
Step 1 of 5: Mapping your daily work
Step 2 of 5: Designing roles
Step 3 of 5: Choosing tools for each role
Step 4 of 5: Placing human approvals
Step 5 of 5: Estimating workload and cost
Done
Working…
Waiting
Most runs take 1 to 2 minutes. You can leave this screen; the run keeps going.
Stop Run
```
Stop confirmation (alert; deliberate action, so not destructive style) [HIG Alerts]:
```copy
Stop this run?
It still counts toward today's 3 runs.
Cancel
Stop Run
```

### S3-F — Step failure
- Inline on the failed step; finished steps are kept; retry resumes from that step (runs are resumable).
- No "Error", no "oops", no "we" [HIG Writing; HIG Alerts].

```copy
Couldn't finish choosing tools for each role.
Your first 2 steps are kept. Trying this step again doesn't use another run.
Try Step Again
This step took longer than expected and stopped.
This step couldn't finish after 3 tries. This run won't count toward today's 3 live runs. Your finished steps are kept in Reports.
```
*(a11y)* Failure is announced once (polite); focus moves to [Try Step Again].
- Resolved by D-27: a run counts once, at start; retrying a failed step inside the run is free (the
  step runner makes up to 2 retries per step, 3 attempts). A run that still fails because of our error
  doesn't count toward the user's 3 a day, which the last line says. A refusal or off-topic input is
  not refunded, so that state uses different copy.

### S-OFF — Offline
- Nonintrusive banner, never an alert at launch [HIG Alerts]. Sample and past reports work from cache.

```copy
You're offline. The sample report and past reports still work.
Connect to the internet to start a live run.
You went offline during the run. It keeps going on the server; progress will update when you're back online.
```

## S4 — Results (report)
- Large title "Report"; company name and date in content. Chart | Table switch; the table is the full
  accessible equivalent [HIG VoiceOver: make charts accessible].
- Sections in order: Summary → Org chart → Roles (role cards) → Connectors → Approvals → Assumptions.

```copy
Report
14 roles: 5 Agent, 6 Hybrid, 3 Human
Chart
Table
Agent
Hybrid
Human
Estimate
$310–$540 a month
Median local wage for these task hours: $1,420 a month (BLS OEWS, May 2025, derived)
Assumptions
Model, tasks per month, tokens per task, review minutes, connector subscriptions, wage source and year.
Approvals: 2
Connectors
Recommended tools only. LumenAI never connects to them.
Human approval needed
A person approves rent refunds over $250 before they're sent.
Run Again
```
- Every dollar figure is labeled "Estimate" with Assumptions one tap away (D-16). Ranges only, no single
  difference figure. Figures above are placeholders; real values come from `economics.ts`.

## S5 — Reports tab (empty states) [HIG Writing: clear next steps]
```copy
Sign in to keep your reports here.
Sign In
Your reports will appear here after your first live run.
Start a Run
```

## State checklist (all screens)
| State | Where | Covered |
|---|---|---|
| Loading | S0 skeleton; S3 steps; S4 sections render as they arrive | yes |
| Step failure | S3-F | yes |
| Quota reached (user / all users / monthly) | S1-Q | yes |
| Offline (before / during run) | S-OFF | yes |
| Signed out | S2, S5 | yes |
| Empty | S5 | yes |

Verified: `node --test knowledge/ux-designer-apple-hig/examples/01-check-banned-words.test.mjs` → 3 passed,
0 problems in 13 copy blocks / 75 lines of this file, 2026-12-11.
