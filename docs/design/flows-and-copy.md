# LumenAI flows and copy

**Owner:** Wren (`ux-designer-apple-hig`). **Status:** v1 for the build, 2026-12-12. **Reviewers:** Sable (visual), qa-engineer, security-engineer (sign-in and Agents flows).

**Source of truth for UI words:** [`site/content/copy.json`](../../site/content/copy.json). This doc says *where* each string appears and *what happens next*. Strings in the `copy` blocks below are quoted from copy.json and must match it exactly. If they ever differ, copy.json wins and this doc gets fixed in the same commit. Owner decisions (`docs/decisions.md`) win over both.

**Conventions.** `[Button]` marks a control label (D-28 exempts it from the D-16 banned words; HIG style rules still apply). `{token}` is filled in by code. In copy.json every object named `btn` holds control labels. Sources: Apple HIG notes in `knowledge/ux-designer-apple-hig/`, WCAG 2.2 AA (doc 07 §6).

## 0. Decisions applied, and conflicts resolved

| Topic | Rule used | Where it differs from an older note |
|---|---|---|
| Run limits | 3 per user per day, **15** per day for all users, reset at midnight America/New_York; dollar caps $5/day and $20/month (D-42) | The `ux-writing` skill and the knowledge example still say 30 a day. D-42 wins. |
| Voice | No "we", "our" or "us". "LumenAI recommends tools." | The `ux-writing` skill example "We scope where AI agents could help" and "How we estimated this" break the HIG rule in my knowledge folder. The knowledge folder wins: "How this was estimated". |
| Offline | Only the sample report works offline. Live runs and reports need a connection (D-44). | The knowledge example says "past reports still work". `/api/*` is network-only (D-26), so they don't. |
| Leaving a run | The browser drives the five steps (doc 04 §3, "client-orchestrated"), so leaving **pauses** the run. Copy says "Keep this page open. If you leave, come back and it picks up where it stopped." | The knowledge examples say the run keeps going on the server. Not true for the chosen design. |
| Stop run | No stop button in v1 (no endpoint). Leaving is the way out. | Knowledge example 02 has "Stop Run". |
| Tab bar | Sample · Diagnose · Crew, plus Agents for the owner | Knowledge note says Sample · Run · Reports. The routes have no Reports page, so Reports became "Recent runs on this device" on Diagnose. |
| Cost words | "Estimate", ranges, "derived", "median local wage". Never the D-16 list. A Print "save as PDF" button label is exempt (D-28). | none |
| Duration | "About 2 to 3 minutes" (owner brief). | Knowledge examples say 1 to 2 minutes. |

## 1. Site map and navigation

### 1.1 Routes

| Route | Screen | Needs sign-in | Header nav | Footer |
|---|---|---|---|---|
| `/` | Landing (sample first, D-15) | no | logo | yes |
| `/sample/` | Full sample report | no | Sample report | yes |
| `/diagnose/` | Intake form, quota states, recent runs | no to view; **yes to run** | Diagnose | yes |
| `/run/?id=` | Live run | yes (owner of the run) | none | yes |
| `/report/?id=` | Live report and scope summary | yes (owner of the run) | none | yes |
| `/signin/` | Sign in, create account, reset, new password, Google, sign in again | no | Sign in / Account | yes |
| `/console/` | **Agents**: list, chat, review, Approve | yes, `super_admin` | Agents (owner only) | no |
| `/crew/` | Meet the crew (5 crew and 15 build agents) | no | Meet the crew | yes |
| `/how-it-works/` | How it works | no | How it works | yes |
| `/resources/` | Resources | no | Resources | yes |
| `/guide/` | Owner setup and deploy guide | no | Guide | yes |
| `/offline.html` | Offline fallback | no | none | none |
| `/404.html` | Not found | no | logo | yes |

Old names redirect with 301 (`netlify.toml`): `/diagnostic` to `/diagnose/`, `/agents` to `/console/`, `/how` to `/how-it-works/`.

### 1.2 Header (every page except `/offline.html`)

- **Wide screens (768 px and up):** logo (links home), then text links in this order: Sample report, Diagnose, Meet the crew, How it works, Resources, Guide, then **Agents** (owner only, after the role check). Far right: **Sign in** button when signed out, **Account** button when signed in.
- **Phones (under 768 px):** a compact top bar with a back chevron (inner pages only, `aria-label="Back"`), the page's large title, and two icon buttons at the trailing edge: **Menu** and **Account / Sign in**. Navigation is the **bottom tab bar**.
- The large title collapses to a small title on scroll. Titles are short (HIG: under 15 characters): Sample report, Diagnose, Run, Report, Sign in, Agents, Meet the crew, How it works, Resources, Guide.
- Glass is allowed on the header, tab bar and sheets only (D-24).
- The current page link has `aria-current="page"`.

### 1.3 Bottom tab bar (phones)

| Tab | Goes to | Notes |
|---|---|---|
| Sample | `/sample/` | |
| Diagnose | `/diagnose/` | also the active tab on `/run/` and `/report/` |
| Crew | `/crew/` | |
| Agents | `/console/` | **Only shown to a signed-in `super_admin`.** The browser reads the person's own `profiles.role` (row level security lets them read only their row). The server still checks on every request. |

- Never hidden or disabled for other reasons. If a section has nothing to show, it explains why.
- Always visible except under a sheet. It doesn't minimize while a run is in progress. A badge appears on Diagnose only when a run needs attention: a step failed, or the run finished while the person was on another tab.
- Targets are at least 44 × 44 px. Safe-area padding applies at the bottom.
- Tab labels: Sample, Diagnose, Crew, Agents.

### 1.4 Menu sheet (phones) and the same links on wide screens

Opened by **Menu**. A medium sheet with a grabber, a Close button, and these rows in order: How it works, Resources, Guide, Meet the crew (also a tab, repeated so the list is complete), Install app (hidden when already installed). Plus one line: the scope sentence.

```copy
LumenAI recommends tools. It never connects to your systems or asks for their passwords.
```

### 1.5 Account sheet

- Signed out: "You're not signed in." plus the line "The sample report needs no account. Live runs do." and buttons **Sign in** (to `/signin/`) and **Close**.
- Signed in: "Signed in as {email}", **Sign out** (single tap; reversible, so no confirmation), **Close**.

```copy
You're not signed in.
The sample report needs no account. Live runs do.
Signed in as {email}
[Button] Sign in
[Button] Sign out
[Button] Close
```

Sign out returns to `/signin/` with the "You're signed out" message. The service worker never caches account data.

### 1.6 Footer (every page except `/console/` and `/offline.html`)

Three groups, then the notes. Links: **Product** (Sample report, Diagnose), **Learn** (Meet the crew, How it works), **Help** (Resources, Guide, Source code on GitHub). Footer and top-bar labels match (WCAG 3.2.4 Consistent Identification). The phone tab bar keeps the short labels "Sample" and "Crew" (HIG: one-word tab labels); the tab bar and the top bar are never on screen together (tab bar below 768 px, top bar from 768 px). Under the groups, in this order: the scope line, the planning-aid line, the cost note, the wage credit, the privacy note. "How it works" is in the footer and in the menu on every page, in the same place (WCAG 3.2.6 Consistent Help).

```copy
A planning aid. Not legal, tax, employment or financial advice.
Costs are estimates under stated assumptions. They are not promises.
Wage data: U.S. Bureau of Labor Statistics, Occupational Employment and Wage Statistics (OEWS), {dataYear}.
Descriptions and reports are stored for 30 days, then deleted. Don't include customer names or account numbers.
```

The GitHub link opens in a new tab and says so for screen readers (`Resources.externalLabel`).

### 1.7 Global states (any screen)

| State | Where it shows | Behaviour |
|---|---|---|
| Offline | Non-modal status banner under the header (`role="status"`) | Appears when the browser reports offline or an API call returns the offline error. Run button disabled with the reason beside it. Sample works. Never an alert at launch. |
| Back online | Same banner for a few seconds is **not** used (nothing auto-dismisses); it changes to a dismissible "You're back online." | Dismiss button. |
| New version | Banner above the tab bar | "Reload to update" button. Never reloads on its own. |
| Session ended | Banner, then the sign-in sheet if the person tries a signed-in action | Draft input stays. |

```copy
You're offline. The sample report still works. Live runs and reports need a connection.
You're back online.
A new version of LumenAI is ready.
You were signed out. Sign in to continue.
[Button] Reload to update
[Button] Dismiss
```

## 2. Landing `/`

**Purpose:** let anyone see value without an account (D-15). **Next action for the owner:** open the sample, or describe their business.

Layout, top to bottom: hero (title, two sentences, scope line), two buttons (primary **See the sample report**, secondary **Describe your business**), "What you get" (four cards), "Five agents, one hand-off at a time" (a row of the five crew names with their jobs, link to Meet the crew), "Estimates, not promises", footer. No splash screen, no sign-in wall, no API call.

```copy
See where AI agents could help your business.
LumenAI recommends tools. It never connects to your systems or asks for their passwords.
Estimates, not promises
[Button] See the sample report
[Button] Describe your business
```

Install prompt: see §10.

## 3. Sample report `/sample/`

Loads `/sample/report.json` (precached, works offline, no API call). Same layout as a live report (§6) plus a banner at the top that is always visible on this page and is not a live region.

```copy
Sample: Bayside Keys, a hypothetical company
Sample report for a hypothetical 14-person property management company in the Tampa–St. Petersburg–Clearwater area. It was made by running the real crew once. No real business is described, and opening it makes no AI calls.
Bayside Keys Property Management · 14 people · Tampa–St. Petersburg–Clearwater
Tap a role card to see its reasoning, tools and approvals.
Want this for your own business?
[Button] Describe your business
```

- One dismissible tip ("Tap a role card…"). Once dismissed it doesn't return.
- Bottom of the page: "Want this for your own business?" with the button to `/diagnose/`.
- Load failure (rare, offline before first cache): "The sample report didn't load. Check your connection and try again." with **Try again**.
- The sample's dollar figures and wages are real outputs of `economics.ts` (D-15). Copy never adds a claim to them. Estimates are labeled "Estimate" exactly as in a live report.

## 4. Diagnose (intake) `/diagnose/`

**Purpose:** collect four things, then start a run. **Next action:** fill the form and tap **Run diagnostic**.

### 4.1 Fields (top to bottom, one column)

| # | Field | Control | Rules | Autofill / keyboard |
|---|---|---|---|---|
| 1 | Industry | select, 17 options (last is Other) | required | |
| 2 | People on your team | text input, numeric keypad | whole number 5 to 50, includes the owner | `inputmode="numeric"`, no spinner, `autocomplete="off"` |
| 3 | Where most of your team works | select: the 10 Florida metros, then "Elsewhere in Florida (statewide wages)" | required; the pick wins over the model's guess (D-45) | |
| 4 | Describe your business | textarea, about 8 lines, grows | 80 to 6,000 characters (doc 06 §4, D-48); dollar amounts the owner writes are allowed (D-45) | `autocomplete="off"`, `spellcheck="true"`, sentence capitalization |

**Industries** (copy.json `diagnose.fields.industry.options`): Property management · Real estate sales and brokerage · Home services (HVAC, plumbing, electrical, cleaning) · Landscaping and pool service · Construction and contracting · Dental or medical office · Veterinary or pet care · Accounting, legal or consulting · Insurance agency · Restaurant or café · Retail store · Hospitality and short-term rentals · Salon, spa or fitness studio · Auto repair or dealership · Marketing or creative agency · Nonprofit or association · Other.

**Metros** (value is the OEWS area code; labels are shortened from `docs/data/oews-series-plan.json`): Miami–Fort Lauderdale–West Palm Beach `0033100` · Tampa–St. Petersburg–Clearwater `0045300` · Orlando–Kissimmee–Sanford `0036740` · Jacksonville `0027260` · North Port–Bradenton–Sarasota `0035840` · Cape Coral–Fort Myers `0015980` · Lakeland–Winter Haven `0029460` · Deltona–Daytona Beach–Ormond Beach `0019660` · Palm Bay–Melbourne–Titusville `0037340` · Port St. Lucie `0038940` · Elsewhere in Florida `1200000` (statewide, never a nearby metro, D-45).

```copy
Industry
Choose your industry
People on your team
Include yourself. LumenAI is built for teams of 5 to 50 people.
Where most of your team works
Choose a metro area
Florida only for now. Wages come from the area you pick. If yours isn't listed, choose Elsewhere in Florida and the report uses the statewide wage.
Describe your business
What you do, who does what, how often, and the tools you use today. A few paragraphs is plenty.
Don't include customer names, account numbers or passwords.
You can mention your own limits, like “repairs over $500 need my OK”.
{count} of 6,000 characters
About {left} characters left.
```

### 4.2 Validation

- Validate **on blur and on submit**, never on each keystroke. The description counter updates politely and only announces when 500 or fewer characters are left.
- No `maxlength`. The text can go past 6,000, and the message tells the person how much to cut (never a silent hard stop).
- On submit with errors: an **error summary** at the top gets focus (a link to each field); each field shows its message under it, linked with `aria-describedby`. Input is kept (WCAG 3.3.7).
- The error summary names a count.

```copy
Choose the industry that fits best. Pick Other if none do.
Enter how many people work in your business.
Use digits only, like 14.
Enter a number from 5 to 50. LumenAI is built for teams of that size.
Choose a metro area, or Elsewhere in Florida.
Add a few sentences about what your team does each day.
Add a little more detail. Aim for at least 80 characters. You have {count}.
That's {over} characters over the limit. Shorten it to continue.
Fix 1 thing to continue:
Fix {n} things to continue:
```

### 4.3 Run area (under the form)

Always visible above the on-screen keyboard (the Run button must not hide behind it; the frontend engineer tests with the iPhone keyboard). Order (changed after review): the data note, then the primary button, then the remaining-runs line. The consent note goes **above** the button so it is read before the tap, on screen and by a screen reader; the button carries `aria-describedby` to it.

```copy
[Button] Run diagnostic
{left} of {limit} live runs left today. Runs reset at midnight Eastern.
Live runs need a free account. The sample report doesn't.
By running, you agree that your description is sent to Anthropic's Claude API for analysis. Reports are deleted after 30 days.
[Button] See the sample report
```

**Decision (consent):** the run API needs `consent: true`. The page sends it when the person taps **Run diagnostic**. There is no checkbox. The data note sits directly above the button (moved from below it after review), in normal body text (not small print, not grey on grey), so it reads as notice before the tap. A checkbox would add a step and a 44 pt target for no gain, since the note is always in view next to the button. Revisit if legal review asks for an explicit tick. The note comes before the button in reading order, so a screen reader hears it first.

- Signed out: the "needs a free account" line shows instead of the remaining-runs line. The button still works and opens the sign-in gate.
- The remaining count comes from the person's own `diagnostic_runs` rows (doc 08 §4.2). The page can't know the all-users count, so that only shows when a run is refused.

### 4.4 Sign-in gate (a sheet over the form)

Opens when a signed-out person taps **Run diagnostic**. The form values are written to `sessionStorage` first, so Google's redirect and the email flow don't lose them (WCAG 3.3.7). Single-step sheet: grabber, medium detent, Cancel at the leading edge, focus to the sheet title on open and back to the Run button on close. Swipe to dismiss **and** a visible Cancel.

```copy
Sign in to run a diagnostic
Live runs use real AI calls, so each account gets 3 a day. The sample report needs no account. What you typed is kept while you sign in.
[Button] Continue with Google
[Button] Use email and password
[Button] Cancel
```

"Use email and password" goes to `/signin/?next=/diagnose/`. After sign-in the page restores the draft and the person taps Run again (no run starts on its own).

### 4.5 Quota, spend cap, offline and error states (inline, before typing where possible)

None of these is an alert. The Run button stays visible but inactive, with the reason directly above it and a link to the sample.

| State | Trigger | Copy block |
|---|---|---|
| Your 3 used | `claim` refused: `user_daily_limit` | `quota.userTitle`, `quota.userBody` |
| All users' 15 used | `global_daily_limit` | `quota.globalTitle`, `quota.globalBody` |
| Day spend cap | `DIAG_DAILY_SPEND_CAP_USD` reached | `quota.spendDayTitle`, `quota.spendDayBody` |
| Month spend cap | `DIAG_MONTHLY_SPEND_CAP_USD` reached | `quota.spendMonthTitle`, `quota.spendMonthBody` |
| Supabase paused or down | ledger unreachable | `quota.ledgerDownTitle`, `quota.ledgerDownBody` |
| Rate limit rule | HTTP 429 from the edge rule | `quota.tooManyTitle`, `quota.tooManyBody` |
| Offline | `navigator.onLine` false or `offline` error | `offline.title`, `offline.body` |

```copy
You've used today's 3 live runs.
Runs reset at midnight Eastern. The sample report is always available.
Live runs are paused for today.
The daily limit for all users was reached. Runs reset at midnight Eastern. The sample report is always available.
Today's usage budget is used up. Try again after midnight Eastern. The sample report is always available.
Live runs are paused for the rest of this month.
This month's usage budget is used up. Runs start again on {date}. The sample report is always available.
Live runs are unavailable right now.
Try again in a few minutes. This didn't use one of your runs.
Too many requests.
Wait a minute, then try again.
You're offline.
Live diagnostics need a connection. The sample report still works.
Connect to the internet to start a live run.
```

The strings live in copy.json `diagnose.quota.*` (a title and a body each) and `diagnose.offline.*`. The UI shows **one** state at a time: its title, then its body. The order of the lines above is: your 3 used (title, body); all users (title, body); day spend cap (body, same title as all users); month spend cap (title, body); ledger down (title, body); rate limit (title, body); offline (title, body, then the disabled-button reason). The reset time may add "(in {hours} hours)" on the client; the words "midnight Eastern" always stay.

### 4.6 Recent runs on this device

Under the form. The browser keeps run IDs it started in `localStorage` (no new API). Each row opens `/run/?id=` while unfinished, or `/report/?id=` when done. Empty state explains itself.

```copy
Recent runs on this device
Runs you start on this device will show up here.
{business} · {date}
In progress
Report ready
Didn't finish
```

### 4.7 Leaving with typed text

**Decision (changed):** there is no discard sheet. The form autosaves the draft to `sessionStorage` as the person types, so leaving by Back or another tab loses nothing, and the draft returns when they come back. This is better than asking: HIG says to warn only when loss is unexpected, and here nothing is lost. It also matches the sign-in gate (§4.4), which already restores the draft.

- The draft lives for the browser session only, and clears when the report is ready (so a failed run can start again without retyping). The description is untrusted input and is never sent anywhere by autosave.
- There must still be a way to start fresh: the form keeps an ordinary **Clear** control for the description (a reversible, visible control, no confirmation sheet).
- Closing the tab ends the session, so the draft goes with it. That is expected for a private device and needs no notice.

```copy
[Button] Clear description
```

## 5. Live run `/run/?id=`

**Purpose:** show the five agents working and handing off. **Next action for the owner:** keep the page open, then tap **View report**.

### 5.1 Layout

Large title "Run in progress" (focus goes here on arrival). Under it: "Diagnostic for {business}", the time line, then a numbered list of five steps on an opaque surface. Each row: status icon + word (never color alone), the step number and label, the crew name and job, and the status. The current row is bold with `aria-current="step"`. A collapsed "While you wait: what each step does" disclosure explains the five steps (never auto-opens).

| Step | Crew | Label | Model |
|---|---|---|---|
| 1 | Margo, Process Archaeologist | Mapping your daily work | Sonnet 5.5 |
| 2 | Felix, Org Designer | Designing roles | Sonnet 5.5 |
| 3 | Bridget, Connector Architect | Choosing tools for each role | Haiku 5.5 |
| 4 | Grace, Approval Officer | Placing human approvals | Sonnet 5.5 |
| 5 | Penny, Unit Economist | Estimating workload and cost | Haiku 5.5 |

```copy
Run in progress
A run takes about 2 to 3 minutes. Keep this page open. If you leave, come back to it from Diagnose and the run picks up where it stopped.
Diagnostic for {business}
Crew progress
Step {step} of 5: {label}
Waiting
Working…
Trying again ({attempt} of 3)
Done
Didn't finish
While you wait: what each step does
```

Steps' own lines (copy.json `run.steps[n]`): `label`, `doing` (shown while working), `explain` (in the disclosure), `handoff` (shown when done, with counts), `handoffPlain` (used when counts aren't returned).

```copy
Mapping your daily work
Designing roles
Choosing tools for each role
Placing human approvals
Estimating workload and cost
Margo is reading your description and listing the tasks your team repeats.
Felix is grouping the tasks into roles and deciding who does what.
Bridget is picking the tools each agent role would need, with the least access that works.
Grace is deciding where a person must say yes first.
Penny is estimating monthly workload. LumenAI then calculates the cost estimates from those ranges.
Margo listed {tasks} tasks in {processes} processes. Handing off to Felix.
Felix drew {roles} roles. Handing off to Bridget.
Bridget chose tools for {agentRoles} roles. Handing off to Grace.
Grace placed {gates} approvals. Handing off to Penny.
Penny finished the workload ranges. LumenAI is putting the report together.
```

### 5.2 Timeline and behaviour

| Time | What the person sees | Source |
|---|---|---|
| 0 s | Screen opens at once with step 1 "Working…". Focus on the title. | HIG Loading: show something at once |
| Each step finishes | Row becomes Done, its hand-off line appears under it, the next row starts "Working…". One polite announcement. | HIG VoiceOver |
| 30 s in one step | Line under the step: "This step is taking longer than usual. It will stop and try again if needed." | doc 04 §5, p95 30 s |
| Step fails once or twice | Row says "Trying again (2 of 3)" and the line "This step is trying again. That doesn't use another run." (D-27) | D-27 |
| 45 s hard timeout | Counts as a failed attempt; goes to the next attempt automatically | D-21 |
| All five done | Banner "Your report is ready." and **View report**. Focus moves to the banner heading. No auto-navigation, no timer. | HIG Feedback |
| Closed or left | The run pauses (browser-driven). Reopening `/run/?id=` continues at the first unfinished step. The 24-hour limit comes from doc 04 §5. | doc 04 |

```copy
This step is taking longer than usual. It will stop and try again if needed.
This step is trying again. That doesn't use another run.
Your report is ready.
Costs in the report are estimates, with the assumptions beside them.
[Button] View report
```

No fake percentage bar and no countdown: the only time statement is "about 2 to 3 minutes". The per-step activity glyph is always the same small circular one. Under reduced motion it stops moving and the word "Working…" carries the state.

### 5.3 Failure states

| State | Counts toward the 3? | Copy | Buttons |
|---|---|---|---|
| A step fails 3 times because of a problem on LumenAI's side (server `502 step_failed`, or `409 attempts_exhausted` on a reopen). The run is closed and refunded (D-27). Final | **No** (refunded, D-27) | block 1 | **Start a new run** only. No "try again": the server has used all 3 tries |
| `503 upstream_unavailable` | no, retries are free (D-27) | row shows "Trying again (n of 3)"; the same step is called again after `retryAfterSeconds` | none while it retries |
| The service never answered after the client's 3 tries (no final server code) | unchanged | block 1b (not the refunded line) | **Resume run** (re-reads the run, the server decides) · Start a new run |
| A step times out (a retry follows) | no, retries are free (D-27) | the "took longer than expected" line | none until the 3rd attempt ends |
| Model refusal (not retried, no refund) | **Yes** | block 2 | Start a new run |
| Description flagged off-topic or not a business (no refund) | **Yes** | block 3 | Start a new run |
| Went offline mid-run | unchanged | block 4 | Resume run appears when back online |
| Page closed, reopened later | unchanged | block 5 | Resume run |
| Run not found or not the person's | none | block 6 | Back to Diagnose |
| Signed out | none | block 7 | Sign in |

```copy
Couldn't finish step {step}: {label}.
This step didn't finish after 3 tries. The run won't count toward your 3 a day.
The service didn't answer after 3 tries. The steps that finished are kept for 24 hours.
Trying again doesn't use another run.
What you typed is kept. Start a new run when you're ready.
This step took longer than expected and stopped.
The AI declined this description.
Rewrite it as a plain description of your business and what your team does. This run still counts toward today's 3.
That didn't read like a business description.
Describe what your business does and who does what, then run it again. This run still counts toward today's 3.
You went offline during the run. It pauses here and picks up where it stopped when you're back online.
This run paused when the page was closed. Your finished steps are kept for 24 hours.
That run isn't available.
It may belong to a different account, or it may have been deleted after 30 days.
Sign in to see this run.
Runs belong to the account that started them.
[Button] Start a new run
[Button] Resume run
[Button] Back to Diagnose
[Button] Sign in
```

Focus goes to the failure heading when a step fails for good (`role="alert"` on the failure box). The description and the other three fields stay in `sessionStorage` until the report is ready (not until the run starts), so "Start a new run" is prefilled and "What you typed is kept" is true (3.3.7). A closed (refunded) run is never retried: "Start a new run" is the only way on.

### 5.4 Announcements (one polite region, in the DOM from load)

Only at start, at each step boundary, on a retry, on a failure and at the end. About 7 announcements per run. Never one per tick.

```copy
Run started. Step 1 of 5: Margo is mapping your daily work.
Step {step} of 5 done: {label}. {handoff}
Step {step} of 5 is trying again, attempt {attempt} of 3.
Step {step} of 5 didn't finish: {label}.
Your report is ready.
```

## 6. Report `/report/?id=` (and the sample at `/sample/`)

**Purpose:** let the owner read the plan and print a one-page scope summary. **Next action:** read from the top, then tap **Open scope summary**.

Large title "Report". Under it: `{business} · {people} people · {metro}` and "Made on {date}". Page-level states: loading (skeleton sections), load failed, not found, signed out, still running (redirect to `/run/?id=`).

```copy
Report
{business} · {people} people · {metro}
Loading the report…
The report didn't load. Check your connection and try again.
That report isn't available.
It may belong to a different account, or it may have been deleted after 30 days.
Sign in to open this report.
Reports belong to the account that ran them. The sample report needs no account.
This run isn't finished yet.
```

### 6.1 Section order (fixed)

1. Summary · 2. Org chart · 3. Roles · 4. Recommended tools · 5. Human approvals · 6. Estimated cost and local wage · 7. 90-day sequence · 8. Scope summary (own printable view). Sections are `<section>` with `<h2>`. A sticky in-page "jump to" list is a segmented list on wide screens and a sheet on phones (it must not cover focused fields, WCAG 2.4.11).

### 6.2 Summary

Shows the role count line, the total estimated range for agent and hybrid roles, the approvals count, and two notes. Costs never appear as a lone number or as a difference.

```copy
Summary
{n} roles: {agent} Agent, {hybrid} Hybrid, {human} Human
Estimated monthly agent cost, all agent and hybrid roles
{low}–{high} a month
{n} human approvals placed
Estimate. This range depends on the assumptions listed in the cost table. It is not a promise or a forecast.
LumenAI recommends tools. It never connected to your systems and never asked for your passwords.
```

### 6.3 Org chart (Chart | Table)

- A segmented control **Chart | Table** (default Chart on wide screens, **Table on phones under 480 px if the chart would need sideways scrolling**; the person's choice is remembered).
- Chart = a nested `<ul>`, styled as a tree on wide screens and as an indented outline on phones. Top node is the owner. Each node shows the role title and a badge: icon + word **Agent**, **Hybrid** or **Human** (never color alone). Nodes are opaque (D-24). Nodes with children have a disclosure button.
- Table = a real `<table>` with a caption. Columns: Role, Staffing, Reports to, Job match, Approvals, Tools. It is the full accessible equivalent.
- A one-line summary before the chart is read by screen readers.
- No drag, pan or zoom by dragging (2.5.7). The chart wraps instead.

```copy
Org chart
View
Chart
Table
Org chart with {n} roles. {agent} Agent, {hybrid} Hybrid, {human} Human. Switch to Table for a full text version.
Reports to {name}
Top of the chart
Roles, who staffs them, and how many approvals and tools each has
Show roles under {name}
Hide roles under {name}
Agent
Hybrid
Human
An AI agent does the work. A person spot-checks it.
The agent drafts. A person approves.
A person does the work. Agents may help with research or drafts.
```

### 6.4 Role cards

An opaque card per role, in org-chart order. Collapsed: title, badge, "Why: {rationale}" (one sentence from Felix), tools count, approvals count, the estimate and the wage line. Expanded: tasks, reports to, main risks with mitigations, the safe first step, a link to the assumptions sheet. The whole header row is the tap target for expanding (44 px high).

Card variants:

| Staffing | Cost lines shown |
|---|---|
| Agent or Hybrid with a matched wage | Estimate range and the wage line |
| Agent or Hybrid with no matched wage (`socCode` null) | Estimate range and "No matching wage was found for this role, so it isn't compared." |
| Human | "Not costed. This role stays with people." (no estimate) |

```copy
Roles
Each role has a verdict and a reason. Tap a card for tasks, tools and approvals.
Why: {rationale}
Tasks
Reports to {name}
{n} recommended tools
{n} approvals
Estimate
{low}–{high} a month
Median local wage for these task hours: {amount} a month ({source}, {dataYear}, derived)
Not costed. This role stays with people.
No matching wage was found for this role, so it isn't compared.
Main risks
{risk} Mitigation: {mitigation}
Safe first step
How this was estimated
[Button] Show details
[Button] Hide details
```

### 6.5 Recommended tools

Per agent role: system name, access (Read only, Write only, Read and write), MCP status, and a "Needs extra care" flag when code marked it high risk. A subscription price is shown only when `data/connectors.json` has a sourced range; otherwise "Subscription price not included". Heading note repeats D-02.

```copy
Recommended tools
These are recommendations only. LumenAI never connects to them.
Read only
Write only
Read and write
Has an MCP connector
MCP connector not verified
No MCP connector found
Needs extra care. Limit what it can touch.
Subscription price not included
This role needs no new tools.
```

### 6.6 Human approvals

A card per gate: when it fires, who approves, what they see, how long, batch or per item, and how easy it is to undo. Gates the code added get the "Added automatically" line with a plain reason. The owner's own dollar limits are never repeated.

```copy
Human approvals
A person says yes before the agent's work takes effect. Each approval names who and what they see.
When: {trigger}
Approver: {name}
They see: {text}
About {minutes} minutes each
Can be reviewed in batches
Review each item on its own
Easy to undo
Hard to undo
Can't be undone
Added automatically because this task {reason}.
The owner sets the dollar limit. The report never repeats it.
No approvals were needed for this business.
```

Reasons used after "this task": moves money · sends a message outside the business · involves legal or tax matters · involves hiring or discipline · commits the business to a contract or price · involves personal data · deletes records · publishes public content or changes ad spend.

### 6.7 Estimated cost and local wage

**Table** (a real `<table>`, caption, `scope` headers, right-aligned tabular numbers; it may scroll sideways inside a labelled region with `tabindex="0"` on a phone, with a hint). One row per agent or hybrid role; Human roles aren't listed here.

| Column | Content | Label |
|---|---|---|
| Role | role title and badge | |
| Estimate a month | `{low}–{high}` | the word "Estimate" in the column header and in each cell's accessible name |
| Wage for these task hours a month | hours of the role's tasks × median hourly | "(derived)" in the header |
| Median hourly wage | published median hourly, or derived from annual (D-37, labeled derived) | |
| Full-time a month | hourly × 173.33 | "(derived)" |
| BLS series ID | the series used, e.g. the `OEUM…08` ID from the snapshot | |
| Wage area | metro name, or Statewide / National badge | |

Below the table, a data line per role (or one footnote): "BLS OEWS, {dataYear}. Median hourly wage. Series {seriesId}." The data year default is **May 2025**; code supplies the snapshot's year. When the figure isn't from the metro, a visible badge and a footnote say so (never a tooltip only):

```copy
Estimated cost and local wage
Estimates next to the BLS median wage for the same job. Read them side by side. This is not a forecast of what you would spend or avoid, and agents still need people to review their work.
Estimated monthly agent cost and median local wage, by role
Estimate a month
Wage for these task hours a month (derived)
Median hourly wage
Full-time a month (derived)
BLS series ID
Wage area
derived
Derived means calculated by LumenAI from the published hourly median: a month is the hourly wage × 173.33, a year is the hourly wage × 2,080. BLS publishes its own annual figure, so the two can differ by a small amount.
BLS OEWS, {dataYear}. Median hourly wage. Series {seriesId}.
Statewide figure. BLS doesn't publish this job for {metro}, so the Florida statewide median is shown.
National figure. BLS doesn't publish this job for {metro} or for Florida, so the national median is shown.
Statewide
National
Scroll sideways to see every column.
```

**Range bars:** a horizontal bar per role showing the estimate range against the wage for the task hours, with every number printed next to it. The bar is decorative; the table is the accessible version. No "difference" figure anywhere (D-16, D-48).

**Assumptions** (shown under the table, and in the "How this was estimated" sheet from any role card or estimate):

```copy
Assumptions
Every estimate depends on these. Change one, and the range changes.
AI model: {model}
Tasks a month: {low} to {high}
Text processed per task (tokens): about {inLow} to {inHigh} in, {outLow} to {outHigh} out
Review time: {minutes} minutes per approval, from the Approvals section
Tool subscriptions: price ranges where a source is known, otherwise not included
Wage used for review time and comparison: BLS OEWS median hourly, {dataYear}, {area}
Wage comparison covers the task hours only, not a full-time job
How this was estimated
The agent's estimate adds three things: AI usage cost for the work, any tool subscriptions with a known price, and the time people spend reviewing. Penny, the Unit Economist, estimates the amount of work as ranges. LumenAI's code turns those ranges into dollars using published model prices and BLS wages. No AI model writes a dollar figure.
The wage figure is the BLS median hourly wage for the closest matching job in your area, multiplied by the hours of work the agent would take on. It is the median, so half of workers in that job earn more and half earn less.
These are estimates. Real usage, tool prices and review time will differ.
```

"Tokens" appears only here, inside the Assumptions detail. Everywhere else the report says "work" or "text".

### 6.8 90-day sequence

See §9 for the template, ordering rules and strings. Section title: "90-day sequence".

### 6.9 Scope summary page

A separate view of the same report (`/report/?id=…&view=scope`, or `/sample/?view=scope`) with print styles: one page of A4 or Letter, black on white, no glass, no tab bar or header. Sections: Business, Roles (title and staffing only), Approvals (trigger and approver), Recommended tools, Estimated cost and local wage (estimate range and the wage for task hours, series ID, data year), 90-day sequence (phase titles and roles), Assumptions (short list). Footer: date, the planning-aid line, "LumenAI never connected to any of your systems.", the estimate reminder. If the content would pass one page the print layout shrinks the type to a floor of 9 pt and then continues onto a second page. **Print or save as PDF** calls `window.print()`.

```copy
Scope summary
One page to print or share. It lists what was recommended and the assumptions behind the estimates.
Scope summary for {business}
Made with LumenAI on {date}. {planningAid}
LumenAI never connected to any of your systems.
All costs are estimates under the assumptions shown. They are not promises.
[Button] Print or save as PDF
[Button] Back to the report
[Button] Open scope summary
[Button] Run again
```

**Run again** goes to `/diagnose/` with the same four values filled in.

## 7. Sign-in `/signin/`

One page, one form at a time. Mode comes from the query string: none = sign in; `?mode=signup`; `?mode=reset` (arrives from the reset email: shows the new-password form); `?confirmed=1` (email confirmation return); `?reauth=1` (sign in again before Approve); `?next=` (a same-site path to return to; never an external URL). Large title "Sign in". A two-option segmented control **Sign in | Create account** at the top of the form. A scope line under the title.

Common rules: visible labels, email and password in a single column, `autocomplete="email"`, `"current-password"` and `"new-password"`, paste and password managers allowed, no CAPTCHA or puzzle (WCAG 3.3.8), show/hide password toggle (44 px), input kept after errors, errors under the field and in a status region, no account-existence leak on sign-in or reset.

```copy
Sign in
A free account lets you run live diagnostics. The sample report needs no account.
Email
name@example.com
Password
[Button] Sign in
[Button] Create account
[Button] Continue with Google
[Button] Forgot password?
or
Google shares your name and email with LumenAI. Nothing else.
```

### 7.1 The six flows

| # | Flow | Steps | Success | Errors |
|---|---|---|---|---|
| 1 | **Sign up** | Create account tab, email, new password (hint with minimum length), **Create account** | Title becomes "Check your email", message "Check your email to confirm your account." (always the same, whether or not the address exists). The link returns to `/signin/?confirmed=1`, which shows "Your email is confirmed. Sign in to continue." | invalid email; weak or short password; network |
| 2 | **Sign in** | email, password, **Sign in** | Goes to `?next=` or `/diagnose/`; the Agents tab appears for `super_admin` | One message for every failure (no account hints), plus a hint to confirm email first |
| 3 | **Sign out** | Account sheet, **Sign out** | `/signin/` with "You're signed out on this device. The sample report is still open to everyone." No confirmation, nothing lost | rare network error: still clears the local session |
| 4 | **Forgot password** | **Forgot password?** shows the reset form, email, **Send reset link** | Same message whether or not the account exists | invalid email; network |
| 5 | **Set new password** | Reset email link opens `?mode=reset`: new password twice, **Change password** | "Your password was changed. You're signed in." then goes on to Diagnose | link expired or used; mismatch; weak password |
| 6 | **Continue with Google** | **Continue with Google** leaves the site for Google and returns to `/signin/?next=<path>`; the page exchanges the OAuth code itself (no `?mode=callback`) | Signed in, goes on to `?next=` | cancelled; failed |

```copy
Sign in
Create account
Reset password
Choose a new password
Check your email
Sign in again
You're signed out
Enter your email address.
That email address looks incomplete. Check it and try again.
Enter your password.
Use at least {minLength} characters. A passphrase works well. You can paste from a password manager.
Choose a password with at least {minLength} characters.
That password is too easy to guess. Choose a longer or less common one.
Show password
Hide password
New password
Type the new password again
The two passwords don't match. Type them again.
Email or password didn't match. Check them and try again. If you just created the account, confirm your email first.
The account couldn't be created. Check your email and password and try again. If you already have an account, sign in instead.
Check your email to confirm your account.
Open the link in the email on this device. Then come back and sign in. If it doesn't arrive in a few minutes, look in spam.
Your email is confirmed. Sign in to continue.
Already have an account?
New here?
Enter your email. If an account exists, LumenAI sends a link to choose a new password.
If an account exists for that email, a reset link is on its way. Open it on this device.
Choose a password for your account.
Your password was changed. You're signed in.
That reset link has expired or was already used. Ask for a new one.
Google sign-in was cancelled. Try again, or use your email.
Google sign-in didn't finish. Try again, or use your email and password.
You're signed out on this device. The sample report is still open to everyone.
Couldn't reach the sign-in service. Check your connection and try again.
Sign-in isn't available right now. Try again in a few minutes. The sample report still works.
[Button] Send reset link
[Button] Change password
[Button] Back to sign in
[Button] Send the email again
[Button] Continue
[Button] See the sample report
[Button] Sign out
```

### 7.2 Sign in again before Approve (D-40)

When Approve returns `reauth_required` (the newest password or Google sign-in is older than 15 minutes, or the 15-minute idle limit passed, or 8 hours since sign-in), a sheet appears over the review screen with **Sign in again**. It goes to `/signin/?reauth=1&next=/console/?proposal={id}`. The page title is "Sign in again" and the message explains why. After success it returns to the same proposal, which is still there (kept 24 hours), and the person taps Approve again. A refreshed token does not count as a new sign-in, so the person must actually type a password or use Google.

```copy
Sign in again to approve.
For safety, Approve needs a sign-in from the last 15 minutes. Your proposal is kept for 24 hours.
```

### 7.3 Redirects and safety

Allowed redirect URLs are the exact ones in the guide (no wildcards for previews). `next` is accepted only if it starts with `/` and not `//`. The page never shows tokens or raw error codes.

## 8. Agents `/console/`

Nav label **Agents** (tab and header). Owner only. Every request is re-checked on the server; the UI check is a convenience.

### 8.1 Entry states

| State | Copy | Buttons |
|---|---|---|
| Signed out | "Sign in to open Agents." | Sign in (with `next=/console/`) |
| Signed in, not `super_admin` (HTTP 403) | "This page is for the site owner." plus "Your account doesn't have access to Agents. If this is your site, ask who set it up to make your account super_admin." | Go to the sample report |
| `CONSOLE_ENABLED` off (HTTP 404) | "Agents is turned off right now." | Go to the sample report |
| Loaded | the list (8.2) | |

```copy
Agents
The 15 AI agents that build LumenAI. Chat with one, review a change it proposes, and approve it to deploy.
Sign in to open Agents.
This page needs a sign-in with the owner account.
This page is for the site owner.
Your account doesn't have access to Agents. If this is your site, ask who set it up to make your account super_admin.
Agents is turned off right now.
The owner turned it off. Nothing here can be changed until it's turned back on.
[Button] Go to the sample report
[Button] Sign in
```

### 8.2 Agent list

Fifteen cards, in the order of `docs/agent-brains.md`. Each card: name (large), role, **model** badge (Opus or Sonnet, text not color only), a short **personality**, and **knowledge** (folder path and counts of notes and examples). The whole card is one link to the chat. No glass on cards. The list is read from `GET /api/console/agents`, never a static file.

```copy
{n} agents
Model: {model}
Knowledge: {docs} notes, {examples} examples
Folder: {path}
Personality
Chat with {name}
The agent list didn't load. Check your connection and try again.
```

### 8.3 Chat

Large title "Chat with {name}" (the name in a small header chip keeps it under 15 characters on phones). The thread, then a composer pinned above the keyboard with **Send**. A line above the composer says what an agent can and can't change. Counters show messages used out of 20. The reply streams into the thread; a polite status says "{name} is replying…" (no per-token announcements; the finished reply is announced once).

Limits and states:

```copy
Chat with {name}
Message
Ask {name} something, or ask for a change.
Agents can propose changes to site, source, docs, crew and agent-note files. They can't touch settings, functions or secrets.
{n} of 20 messages used
{name} is working…
{name} is replying…
That message is too long. Keep it under 8,000 characters.
This chat reached its 20-message limit. Start a new chat.
This chat is at its total length limit. Start a new chat.
The agent declined that request. Try asking in a different way.
The reply was cut short. Say continue to get the rest.
The reply didn't finish. Send the message again.
Agent chat is paused for today.
Today's chat budget is used up. It resets at midnight Eastern.
Agent chat is paused for this month.
This month's chat budget is used up. It starts again on {date}.
[Button] Send
[Button] New chat
[Button] All agents
```

Agent text is rendered as sanitized Markdown or plain text, never raw HTML.

Server notices and errors in the thread (copy.json `console.notices.*`, `console.errors.*`):

```copy
Proposing changes is off right now. You can still chat with the agent.
A reply can carry one change. Only the first was kept. Ask for the others one at a time.
The change couldn't be prepared. Ask the agent to propose it again.
```

### 8.4 Proposal card and review

When an agent proposes a change, a card appears in the thread: the title, the files with a text chip each (New file, Changed; the server only creates and updates files), and **Review change**. A proposal the server rejects shows its reasons instead.

```copy
{name} proposed a change: {title}
That proposal can't be used: {reasons}
[Button] Review change
```

**Review screen** (large title "Review change", back chevron to the chat). Order: the rationale; files; for each file a **server-rendered diff** in a scrollable `region` with a label; a "Look closely at these" list when the server highlights something unusual; the deploy note; the actions. Added and removed lines carry text markers ("+" and "−", read as "Added line" and "Removed line"), never color alone. The screen shows exactly what Approve will commit. Primary action **Approve and deploy** at the trailing edge, secondary **Reject**.

```copy
Review change
Why the agent proposed this
Files
New file
Changed
Changes in {path}
Added line
Removed line
Look closely at these
Adds a script tag.
Adds a link to another website.
Adds code that calls another host.
Deletes a file.
Changes the service worker, which controls every page on the site.
Adds code inside an element, such as an onclick attribute.
Writes HTML into the page from code.
Runs text as code while the page is open.
Embeds another page inside this one.
Changes what an agent is told to do.
Imports a file in a special way. Check it doesn't read anything outside the site.
Something here is unusual. Read the diff before you approve.
Approving commits these files to main. If they include site or source files, Netlify starts a live deploy. Changes only to docs, knowledge, .claude or crew files don't start one.
Each deploy uses 15 of the plan's 300 monthly credits. About 20 fit in a month.
[Button] Approve and deploy
[Button] Reject
[Button] Back to chat
```

**Approve confirm** (an alert, because a deploy to a live site is hard to undo; deliberate action, so not the destructive style). Cancel leading, **Approve and deploy** trailing and default.

```copy
Approve and deploy?
This commits the change to main and may start a live deploy. Files changed: {n}.
[Button] Cancel
[Button] Approve and deploy
```

**No-deploy variant** (when the proposal's deploy flag is false, for example docs-only): the review screen button and the confirm use the commit wording, because no deploy runs.

```copy
Approve and commit?
This commits the change to main. No deploy runs. Files changed: {n}.
[Button] Approve and commit
```

Keys: `console.review.approveSheet.titleNoDeploy`, `console.review.approveSheet.messageNoDeploy`, `console.btn.approveNoDeploy`. Approvals time: `report.approvals.timeOne` ("About 1 minute each") when the minutes value is 1.

**After Approve:** status line "Committed {sha}. Netlify should start a live deploy." when the server says a deploy is expected (or, when the commit only touches docs, knowledge, .claude or crew files, "Committed {sha}. It is not live yet."), with a link to the commit on GitHub labeled with the SHA. The approve result has no Netlify deploy URL, so there is no deploy link. **After Reject:** "Proposal rejected. Nothing was committed." (reversible, no confirmation).

```copy
Committed {sha}. Netlify should start a live deploy.
Committed {sha}. It is not live yet.
View commit {sha} on GitHub
Proposal rejected. Nothing was committed.
```

**Problems on Approve:**

```copy
The site changed after this proposal was made. Ask the agent to propose it again.
This proposal changed after it was shown. Reload to review it again. Nothing was committed.
This change touches files agents can't edit: {paths}. Nothing was committed.
This proposal expired. Proposals are kept for 24 hours. Ask the agent to propose it again.
This proposal was already handled.
The commit didn't go through. Nothing was changed. Try again, or ask the agent to propose it again.
```

### 8.5 Re-sign-in and timeouts

| Server answer | UI |
|---|---|
| `reauth_required` on Approve | Sheet: "Sign in again to approve." with **Sign in again** and **Cancel** (§7.2) |
| `session_expired` or idle over 15 minutes | Full-width banner: "Your session timed out." with **Sign in again**; chat text kept in `sessionStorage` |
| 401 anywhere else | the signed-out state in §8.1 |
| 403 | the not-owner state in §8.1 |
| 429 (chat) | "Too many requests. Wait a minute, then try again." |

```copy
Sign in again to approve.
For safety, Approve needs a sign-in from the last 15 minutes. Your proposal is kept for 24 hours.
Your session timed out.
Agents signs you out after 15 minutes without activity, or 8 hours after sign-in. Sign in again to continue. Your proposal is kept for 24 hours.
[Button] Sign in again
[Button] Cancel
```

## 9. 90-day hiring-sequence template (used by every report)

**Who writes it:** code, not a model. The report assembler builds `report.sequence` from the outputs of steps 1 to 5 and the economics module. Words come from copy.json (`report.sequence`). The only model-written text is Grace's `firstStep` per role.

### 9.1 What it covers

Roles whose `staffedBy` is `agent` or `hybrid`. Human roles are listed once under the sequence: "Roles marked Human stay with people. They aren't part of this sequence."

### 9.2 Ordering rules (pilots first by readiness and risk)

1. **Role readiness** = the mean of the weighted readiness composites of the role's tasks (step 1, computed in code; scale 1 to 5).
2. **High-stakes role** = any gate on the role with `hardGate` of `money_movement`, `legal_tax`, `hiring`, `contract_pricing`, `personal_data` or `record_deletion`, or any gate whose `reversibility` is `irreversible`, or any connector flagged `highRisk`.
3. Sort key, in order: not high-stakes before high-stakes; readiness descending; fewer gates first; lower **high** end of the monthly estimate first; role id (so the order is stable).
4. If **every** agent or hybrid role is high-stakes, the first pilot is the one with the lowest-stakes profile by the same key and the report adds the line "Every agent role here touches something high stakes. The first pilot is the lowest-stakes one, with every item reviewed."
5. Roles with `external_message` or `public_content` gates are not high-stakes by themselves. They may pilot first, **only in drafts-only mode** (hard gate 2 in doc 01 §4: external messages stay approved until the owner graduates them).

### 9.3 Phases (fixed windows)

| Phase | Days | Content |
|---|---|---|
| Get ready | 1–14 | No agent runs. Four static preparation tasks (below). Lists each approver named in the Approvals section. |
| First pilot | 15–42 | The **first** role in the sorted list. Drafts-only. Every item reviewed. |
| Add the next roles | 43–70 | The **next up to two** roles, started the same way. The first role keeps going with the same approvals. |
| Review and decide | 71–90 | No new roles. Run the checks; per role choose continue, change or stop. |
| After day 90 | | Any further roles wait here. |

Per phase card (for each role in that phase): **Roles**, **First step**, **Approvals this phase**, **Check before moving on**.

- **First step** = Grace's `pilotSuggestions[roleId].firstStep`. If missing, the default line "Run in drafts-only mode. Nothing is sent, paid or changed until a person approves it."
- **Approvals this phase** = the gates for those roles: trigger, approver, batch or per item.
- **Check before moving on** = the four fixed questions below. They are questions for the owner, not targets. The report invents no thresholds or numbers.
- A role never leaves drafts-only mode on its own: "A role leaves drafts-only mode only when the owner decides it should, after the pilot has been reviewed."
- A high-stakes role is never in the first pilot unless rule 4 applies. Its card says which gates caused it.

```copy
90-day sequence
A cautious order for trying the agent and hybrid roles. Roles with high readiness and low risk go first. Nothing is sent, paid or changed without an approval.
Days {days}
Get ready
First pilot
Add the next roles
Review and decide
No agent runs yet. Decide who approves what, write down your own limits, and confirm which tools each agent would need.
One role starts in drafts-only mode. A person reviews every item.
Up to two more roles start the same way. The first role keeps going with the same approvals.
Look at how the pilots went. For each role, decide to continue, change it, or stop.
Roles
First step
Approvals this phase
Check before moving on
Name the person who approves for each role. Use the approvers shown in the Approvals section.
Write down your own limits, such as the amount above which you approve a refund or repair. Keep them in your own notes.
Ask each tool's owner what access a pilot would need. Recommend the least that works.
Pick one place where drafts will wait for review, so nothing is missed.
Run in drafts-only mode. Nothing is sent, paid or changed until a person approves it.
Did the approver review every item?
How many drafts needed changes, and what kind?
Is the review time close to the estimate?
Are you comfortable giving this role more room? If not, keep it as it is or stop.
A role leaves drafts-only mode only when the owner decides it should, after the pilot has been reviewed.
This role touches {gates}. It starts after the first pilot, not before.
Every agent role here touches something high stakes. The first pilot is the lowest-stakes one, with every item reviewed.
After day 90
These roles wait until the first pilots have been reviewed.
No agent or hybrid roles were recommended, so there is nothing to sequence.
Roles marked Human stay with people. They aren't part of this sequence.
```

### 9.4 Rules for crew step 4 (Grace's `firstStep`)

For the template to read well, `pilotSuggestions[].firstStep` must follow these rules. They go to the diagnostic-crew-engineer as a request, because the step-4 schema is theirs.

1. One sentence, imperative, 25 words or fewer.
2. It names a **safe mode**: drafts only, read-only access, or batch review. For any role with an external-message or public-content gate it must say nothing is sent or published.
3. It fits inside a four-week window (the first pilot is 28 days). No longer durations.
4. No money amounts and no day counts beyond "weeks" (the template owns the windows). Owner limits are "the owner-set limit".
5. It names the approver by role, not by person.
6. Every agent and hybrid role gets one. Code falls back to the default line if one is missing.

## 10. Install prompts

| Platform | Trigger | Content |
|---|---|---|
| **iOS (Safari or another iPhone browser)** | After the person has opened the sample report and is not in standalone mode. Shown once as a dismissible card above the tab bar; "Show me how" opens a medium sheet. Never repeated after dismiss; found again at Menu, "Install app". | Three steps with a small Share-glyph picture |
| **Android / Chromium** | When `beforeinstallprompt` fires (after the engagement heuristic), on the sample page. A card with **Install**. If no prompt is available, Menu shows the instructions line. | One tap, then the browser's own dialog |
| Installed (standalone) | Never shown. Menu hides "Install app". | |

iOS wording is taken from doc 03 §4. **Unverified on a device:** the "•••" path and "Open as Web App" are from Apple's pages; the owner confirms them on the iPhone before launch (D-44). If the menu path differs, change only copy.json `install.iosSteps`.

```copy
Add LumenAI to your Home Screen
Open it like an app. The sample report works even without a connection.
Add to Home Screen
On iPhone, this takes three taps in Safari.
Tap the ••• button next to the address bar, then tap Share. On iOS 18 and earlier, tap the Share button at the bottom instead.
Scroll down and tap Add to Home Screen.
Keep Open as Web App on, then tap Add.
Using Chrome or another browser on iPhone? Tap Share, then Add to Home Screen. It works the same way.
Install LumenAI
Install it to open LumenAI from your Home screen. The sample report works offline.
If you don't see an Install button, open your browser menu and choose Install app or Add to Home screen.
LumenAI is installed.
[Button] Show me how
[Button] Install
[Button] Not now
[Button] How to install
```

## 11. Meet the Crew `/crew/`

Static, no API call (D-30). Large title "Meet the crew". Sections: intro (they are AI agents, not people; they recommend and estimate; none writes a dollar figure), **The diagnostic crew** (five cards in step order), **The build team** (fifteen cards). A card: name, job, model line, tagline (crew only) and personality. The crew's names and personalities appear here and in the run view only; they are never part of a system prompt. The step number and the line "Runs on Claude Sonnet 5.5" show on crew cards. Build-team cards show role, model (Opus or Sonnet) and personality. The full text of all twenty entries is in copy.json `crew.members` and `crew.build`; they are taken from the crew specs and `docs/agent-brains.md`.

```copy
Meet the crew
Five AI agents run every diagnostic, one after another. They are AI agents, not people. Each does one job and hands the work to the next.
They recommend and estimate. They never connect to your systems, and none of them writes a dollar figure. LumenAI's own code does the math.
The diagnostic crew
Step {n} of 5
Runs on {model}
The build team
Fifteen more AI agents helped design and write this app. They work inside Claude Code and don't run when you use LumenAI. The site owner can chat with them on the Agents page.
Opus is used where a mistake is costly. Sonnet is used for everyday engineering and design.
```

## 12. How it works `/how-it-works/`

Static. Sections in order: What LumenAI does and doesn't do (three lines, the D-02 promise), From description to report (four steps), How to read the numbers (four lines: estimates, derived wages, fallback areas, side by side but not a forecast), Limits on live runs (3 a day each, 15 a day all users, midnight Eastern, counted once, retries free, refund on LumenAI's own failure, the usage budget), The sample report, Your data. Two buttons at the end. Full text in copy.json `howItWorks`.

```copy
How it works
What LumenAI does and doesn't do
It scopes and recommends. It reads the description you write and returns a plan.
It never connects to your systems. It never asks for your logins, API keys or passwords.
It doesn't run any agent for your business. The agents in the report are recommendations.
Each signed-in account can start 3 live runs a day.
All users together can start 15 live runs a day.
Counts reset at midnight Eastern.
A run counts once, when it starts. A step that tries again doesn't use another run.
If a run fails because of a problem on LumenAI's side, it doesn't count against your 3.
A usage budget also applies to all runs. A live run costs roughly $0.11 to $0.28 in AI usage. That is an estimate, and LumenAI pays it, not you.
```

## 13. Resources `/resources/`

A grouped list; each row is a link (title, one-line description). Internal links open in the same tab. External links open in a new tab with `rel="noopener noreferrer"` and an accessible name that says so.

| Group | Link | Where | One-line description |
|---|---|---|---|
| Inside LumenAI | Setup guide | `/guide/` | Step-by-step setup and deploy guide for the site owner. |
| | How it works | `/how-it-works/` | What LumenAI does, how to read the numbers, and the daily limits. |
| | Meet the crew | `/crew/` | The five AI agents in every diagnostic and the 15 that built the app. |
| | Sample report | `/sample/` | A finished report for a hypothetical property management company. |
| | Source code on GitHub | `{repoUrl}` | The full repository: app, crew instructions, decisions and docs. |
| Wage data | BLS Public Data API | https://www.bls.gov/developers/ | The free interface LumenAI reads median wages from. |
| | BLS Occupational Employment and Wage Statistics | https://www.bls.gov/oes/ | The wage survey behind every wage in the report. |
| | OEWS data tables | https://www.bls.gov/oes/tables.htm | Downloadable national, state and metro wage files. |
| Tools and services | Claude API documentation | https://platform.claude.com/docs | Official docs for the AI models the crew runs on. |
| | Claude API pricing | https://platform.claude.com/docs/en/about-claude/pricing | Published model prices used in the cost estimates. |
| | Netlify documentation | https://docs.netlify.com/ | Hosting, functions and deploys for the site. |
| | Supabase documentation | https://supabase.com/docs | Sign-in and the run-limit database. |
| | GitHub fine-grained tokens | https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens | How to create and manage the token the Agents page uses. |
| Connectors | MCP API directory | https://mcp-api.netlify.app/ | A directory of APIs and connectors for AI agents. |
| | Model Context Protocol | https://modelcontextprotocol.io/ | The open standard many connectors follow. |
| Design and access | Apple Human Interface Guidelines | https://developer.apple.com/design/human-interface-guidelines | The design guidance this app follows. |
| | WCAG 2.2 | https://www.w3.org/TR/WCAG22/ | The accessibility standard the app is built to meet. |

`{repoUrl}` is a placeholder the build fills from the repository (the owner's GitHub name isn't in the repo files). The links above are the ones the owner's brief named, plus the official docs for each service in the stack. I did not open the external URLs in this session; the build's link check should.

```copy
Resources
Where the numbers and tools in LumenAI come from, and where to learn more.
Opens in a new tab.
{label} (opens in a new tab)
```

## 14. Guide `/guide/`

For the site owner. Public (nothing secret in it), linked from the header menu and footer. A page with a table of contents at the top ("On this page") and eleven numbered steps. Each step has: title, "About {minutes} minutes", why, numbered actions, a **Check** line (how to know it worked), and sometimes a tip. Steps are `<h2>`; actions are an `<ol>`. Environment variables are a real `<table>` with a Secret column that says Yes or No in text, with a **Copy** button on each name. Based on `README.md`, doc 08 §2 to §4, `docs/build-plan.md` waves 1 and 2, D-14, D-17, D-18, D-41 and D-42, and `supabase/manual/promote-super-admin.sql`.

| # | Step | What the owner does | Source |
|---|---|---|---|
| 1 | Create the Supabase project | New project; copy URL, publishable key and secret key; switch to an ES256 signing key; email on with Confirm email; anonymous, phone and magic links off; password length | doc 08 §2, §3.1, §3.4 |
| 2 | Create the database tables | Run the four migration files in order in the SQL Editor | doc 08 §4 |
| 3 | Set the site address in Supabase | Site URL; three exact redirect URLs; no preview wildcards | doc 08 §3.2 |
| 4 | Turn on Continue with Google (optional) | Google Cloud OAuth client; paste ID and secret into Supabase only | doc 08 §3.3 (marked unverified there) |
| 5 | Create Anthropic workspaces and keys | Two workspaces and keys; monthly limits $21 and $11 | D-42, README |
| 6 | Create the GitHub token and settings | Fine-grained PAT, this repo only, Contents read and write, expiry 90 days or less; allow Actions to open pull requests; main must not require PRs | D-14, D-05, doc 05 §4.4 |
| 7 | Create the Netlify site and add settings | Edit `site/_headers` placeholder; import repo; add the 15 variables; secrets production-only; no AI Gateway; deploy | D-18, D-41, D-42, D-13, D-17 |
| 8 | Fetch the real wage data | Run *Refresh wage snapshot*; merge the pull request; repeat next day if cells are missing | D-05, D-29, D-38 |
| 9 | Create your account and make it the owner | Sign up, confirm, run `promote-super-admin.sql` with your email, open Agents | doc 08 §4, D-40 |
| 10 | Add the app to your iPhone | Share, Add to Home Screen, test Airplane Mode | doc 03 §4, D-44 |
| 11 | Keep it running | Watch credits and usage; rotate the token; merge monthly wage PR; kill switch | D-17, D-14, doc 05 §5 |

```copy
Guide
A step-by-step guide for the site owner to set up and deploy LumenAI. Set aside about 90 minutes. Do the steps in order and tick each check before moving on.
This page is for the person who owns the site. Visitors don't need it.
Before you start
Check
About {minutes} minutes
Environment variables
Name
Value
Secret
When something doesn't work
On this page
[Button] Copy
[Button] Copied
[Button] Back to top
```

The step text, the environment-variable table and the troubleshooting lines are in copy.json `guide`. Things the owner will meet that this guide settles for them: which key goes in which Netlify variable; that secrets go in the **Production** context only; that `ANTHROPIC_BASE_URL` and the AI Gateway stay off; that the Agents commit goes straight to main, so main can't require pull requests; that a Supabase Free project pauses after about 7 days of low activity.

Honest limits to keep in the guide: the dashboards' menu names change; the Google steps are marked "follow Supabase's guide if a screen looks different" because doc 08 flags them unverified; the dollar amounts in step 5 are spend limits the owner sets and the per-run cost is an estimate.

## 15. Offline page and 404

`/offline.html` is plain HTML with no inline script or style (doc 03 §4). One heading, one sentence, two buttons. `/404.html` is the shared shell.

```copy
You're offline
LumenAI can't reach the internet. The sample report still works. Live runs and reports need a connection.
That page isn't here.
The link may be old or mistyped.
[Button] Open the sample report
[Button] Try again
[Button] Go to the home page
```

## 16. Shared API error wording

The front end maps `error.code` to these strings (copy.json `apiErrors`) and never shows raw codes, status numbers or upstream text.

```copy
Sign in to continue.
Your account doesn't have access to this.
Sign in again to continue.
Your session timed out. Sign in again to continue.
You're offline. Live diagnostics need a connection.
Too many requests. Wait a minute, then try again.
You've used today's 3 live runs. Runs reset at midnight Eastern.
Live runs are paused for today. Runs reset at midnight Eastern.
Live runs are paused for today. Try again after midnight Eastern.
Live runs are paused for the rest of this month.
That's too long. Shorten it and try again.
That item isn't available.
This isn't available right now. Try again in a few minutes.
A problem on LumenAI's side stopped this. Try again in a minute.
Couldn't reach LumenAI. Check your connection and try again.
```

## 17. Accessibility notes (WCAG 2.2 AA, built into the flows)

### 17.1 Focus order and focus moves

| Screen | Tab order | Focus moves |
|---|---|---|
| Every page | Skip link, header (or top bar), main content, footer, tab bar | On a route change focus goes to the page `h1` |
| Diagnose | title, industry, headcount, metro, description, Run diagnostic, See the sample, recent runs | On submit with errors: the error summary. On gate open: the sheet title. On gate close: Run diagnostic |
| Run | title, steps list, While you wait disclosure | On arrival: title. During the run: **never moves** (it can't steal focus). On failure: the failure heading. On completion: the "Your report is ready." heading, then **View report** is next in order |
| Report | title, jump list, Chart/Table, sections in order, scope summary link | On arrival: the `h1`. Switching Chart/Table keeps focus on the switch |
| Sheets | grabber, title, content, Cancel or Done | In: the sheet title. Out: the control that opened it. Esc and a visible button close it |
| Sign-in | title, mode switch, email, password, submit, Google, forgot link | After an error: the error message (`role="alert"`) and its field linked with `aria-describedby` |
| Agents | title, agent cards, chat thread, composer, Send | New reply: announced once; focus stays in the composer. Review: focus to the review `h1`; after Approve, to the status line |

Sticky glass bars use `scroll-padding` so a focused element is never hidden behind them (2.4.11). Focus rings are at least 2 px with 3:1 contrast (2.4.7).

### 17.2 Live regions

- **One polite status region** in the DOM from load, shared by the app shell, for run progress, offline and back online, "Copied", and chat status. It carries only the newest sentence.
- **Failures** go to an `role="alert"` region (rare, urgent): a step failing for good, a refused approval, a server error in chat.
- **Never announced:** per-token streaming, spinners, percent changes, the character counter before 500 characters remain, tooltips.
- **Announced text** for the run is in §5.4. Each announcement says which step, whether it finished, and who it handed to. A step finishing and the next starting is **one** announcement.

### 17.3 Other rules

- **Targets:** 44 × 44 CSS px for tab items, buttons, toggles, disclosure headers and the grabber; never below 24 px (2.5.8). The Chart/Table switch, the show-password toggle and the disclosure chevrons are included.
- **No drag-only actions** (2.5.7). Sheets close by swipe **and** a Cancel or Close button. The org chart doesn't pan by dragging.
- **Not color alone** (1.4.1): badges are icon + word; statuses are icon + word + weight; diff lines have "+" and "−". Icons are hidden from VoiceOver (`aria-hidden`), words are read.
- **Contrast** (1.4.3, 1.4.11): 4.5:1 for text and 3:1 for controls and focus rings, measured on top of glass in both themes with the default (not reduced-transparency) styles (D-24). Cards and tables are opaque.
- **Reduced motion:** the activity glyph is static, step changes fade, no smooth scroll, no chart grow animation. Words carry the state.
- **Reflow:** 320 px wide with no two-dimensional scroll (the cost table may scroll sideways inside a labelled, focusable region with a hint). Layout survives 200% text size, `rem` units, and text spacing overrides. Never `user-scalable=no`.
- **Forms:** visible labels, hints that aren't labels, required fields stated in text, errors under the field in plain words, input kept after errors (3.3.7), `autocomplete` values on email and password, password managers and paste allowed (3.3.8), no CAPTCHA.
- **Consistent help** (3.2.6): "How it works" sits in the footer and in the menu on every page.
- **Headings:** one `h1` per page (the large title), sections `h2`, role cards `h3`. The org chart is a nested list with a Table alternative. Tables have captions and `scope`.
- **Language:** `lang="en"`. Names such as "Margo" are plain text.
- **Nothing is time-boxed:** nothing disappears on a timer. Banners stay until dismissed.
- **Tests:** axe in Playwright on `/`, `/sample/`, `/diagnose/`, `/signin/`, `/console/` (signed out and as owner), `/crew/`, `/how-it-works/`, `/resources/`, `/guide/` and `/offline.html`; then VoiceOver on iPhone, TalkBack on an Android emulator, and keyboard only.

## 18. Copy check (banned words, D-16)

What the check does: reads copy.json and every `copy` block in this file, and fails on: save, saves, saved, saving, savings; "replace your staff"; "headcount reduction"; "guaranteed" and its forms; "we", "our", "us"; "oops"; "click"; a bare "Error" line; a dollar figure in body copy without the word "estimate" (the guide's owner-set spend limits and owner-typed examples under keys ending `Example` or `Limit` are exempt). Strings in `btn` objects and `[Button]` lines skip the first four (D-28) but keep the style rules. It also fails if a `copy` line isn't found in copy.json.

The one control label that uses a banned word is the Print button, "Print or save as PDF" (exempt under D-28).

**Result in this session:** the script below could **not be executed** (this session had no shell). The same patterns were run as ripgrep searches over copy.json and over this file, and every `copy` line was checked by eye against copy.json. Hits: only the `_meta` notes (removed), the quoted rules in §0 and §18, and the Print button (exempt). QA should run the script once and fix any line it flags. QA's own build-time banned-words test (D-16) is the gate; this check is Wren's pre-handoff aid. The reference linter in `knowledge/ux-designer-apple-hig/examples/01-check-banned-words.test.mjs` uses the same rules. Source for reuse:

```js
// node check-copy.mjs site/content/copy.json docs/design/flows-and-copy.md
import { readFileSync } from 'node:fs';
const [jsonPath, mdPath] = process.argv.slice(2);
const data = JSON.parse(readFileSync(jsonPath, 'utf8'));
const D16 = [/\bsav(e|es|ed|ing|ings)\b/i, /\breplac\w*\s+your\s+staff\b/i, /\bheadcount\s+reduction\b/i, /\bguarantee(d|s)?\b/i];
const HIG = [/\b(we|we're|we've|we'll|our|ours|us)\b/i, /\b(oops|uh-oh)\b/i, /\bclick(ed|ing)?\b/i, /^\s*error\b[.!]?\s*$/i];
const strings = [];
(function walk(n, p) {
  if (typeof n === 'string') strings.push([p, n]);
  else if (Array.isArray(n)) n.forEach((v, i) => walk(v, `${p}[${i}]`));
  else if (n && typeof n === 'object') for (const [k, v] of Object.entries(n)) if (!(p === '' && k === '_meta')) walk(v, p ? `${p}.${k}` : k);
})(data, '');
const bad = [];
for (const [p, s] of strings) {
  if (/(^|\.)(href|id|code)$/.test(p)) continue;
  const ctl = /(^|\.)btn\./.test(p);
  for (const re of ctl ? HIG : [...D16, ...HIG]) if (re.test(s)) bad.push([p, s]);
  if (!ctl && /\$\d/.test(s) && !/estimate/i.test(s) && !/(Example|Limit)$/.test(p) && !p.startsWith('guide.')) bad.push([p, s]);
}
if (mdPath) {
  const all = new Set(strings.map(([, s]) => s));
  for (const m of readFileSync(mdPath, 'utf8').matchAll(/```copy\n([\s\S]*?)```/g))
    for (const raw of m[1].split('\n').filter((l) => l.trim())) {
      const c = /^\s*\[(Button|Control)\]\s+/.exec(raw); const line = c ? raw.slice(c[0].length) : raw;
      for (const re of c ? HIG : [...D16, ...HIG]) if (re.test(line)) bad.push(['md', raw]);
      if (!all.has(line.trim())) bad.push(['md not in copy.json', raw]);
    }
}
console.log(bad.length ? bad : 'no problems'); process.exit(bad.length ? 1 : 0);
```

## 19. Open items

| # | Item | Who decides |
|---|---|---|
| 1 | ~~After a refunded failure, does "Try this step again" start a new run?~~ Resolved by Theo's final codes: a `502 step_failed` run is closed and refunded; the only way on is "Start a new run" (§5.3) | Closed |
| 2 | The browser drives the steps, so leaving pauses the run. If the owner wants runs to continue with the tab closed, steps must move to a background function (D-09) and the copy in §5 changes | Owner |
| 3 | Intake has two inputs the architecture doc doesn't have: `industry`, and `1200000` (Elsewhere in Florida) in `metroAreaCode`. Headcount is 5–50 in the UI, 1–500 in the schema | Theo, Iris |
| 4 | Password minimum length and leaked-password check (doc 08 open item 4). The copy uses `{minLength}` | Owner |
| 5 | A "delete my report" action (doc 06 says users can delete sooner) has no route; not in this version | Owner |
| 6 | Redirect URLs in the guide use a trailing slash (`/signin/?mode=…`). They must match what the app sends exactly | Hollis, Juno |
| 7 | `{repoUrl}` on Resources and Footer needs the real GitHub repository URL | Owner or Nico |
| 8 | iPhone install wording is unverified on a device | Owner, on the iPhone |
