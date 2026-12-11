# Example: parallel plan for "ship the public sample report page"

What this shows: how the orchestrator turns one owner goal into tasks with an owner, inputs, outputs, an acceptance check and reviewers; which experts launch **in the same turn**; which tasks wait on real dependencies; and how every handoff is routed through the orchestrator. Why it's good: each wave starts only what is ready, parallel tasks own disjoint files, every review pair from `docs/expert-roster.md` appears before merge, and the plan is checked against the decisions first.

## 1. Goal restated and checked against decisions
Goal: visitors who aren't signed in can open `/sample` and see a pre-run report for **Bayside Keys Property Management** (hypothetical, 14 people, Tampa metro, OEWS area `0045300`).

| Decision | What it fixes for this goal |
|---|---|
| D-15 | Static JSON shipped with the site, **no API call**, banner "Sample report for a hypothetical company." Produced once offline by the real crew; costs from the real `economics.ts` and snapshot |
| D-03, D-04 | Wages: BLS v1 median hourly; monthly = hourly × 173.33, annual = hourly × 2,080, labeled **derived** |
| D-16 | Every agent cost labeled **Estimate** with an Assumptions list; ranges only; banned words ("save", "savings", ...) in claims and copy fail the build (control labels such as a "Save" button are exempt, D-28) |
| D-08 | Crew models: `claude-sonnet-5-5`, Haiku for Connector Architect and Unit Economist |
| D-01, D-02 | No new servers; the sample never touches a real business's systems |

Conflict found while planning: `docs/decisions.md` (D-15) puts the file at `site/sample/report.json`; `docs/04-architecture.md` shows `site/data/sample-report.json`. Decisions win, so the plan uses `site/sample/report.json`, and T4 asks the software-architect to fix doc 04 in the same commit.

## 2. Tasks

| ID | Owner | Inputs | Output | Acceptance check | Reviewers |
|---|---|---|---|---|---|
| T1 | smb-operations-analyst | D-15 staff list, `crew/01-process-archaeologist.md` input spec | Bayside Keys business description (the crew's input) in the eval set, plus 5 realism checks for the result | Reads like an owner wrote it; every role in D-15 appears; no real company named | diagnostic-crew-engineer |
| T2 | bls-data-engineer | `docs/data/oews-series-plan.json`, D-03/D-06 | Snapshot rows for area `0045300` and every SOC the sample needs | Each row has `source`, series ID, data year; derived figures labeled | software-architect |
| T3 | ux-designer-apple-hig (Wren) | D-15, D-16, doc 07 E2E journey | Flow and copy spec for `/sample`: banner, Estimate + Assumptions, sign-in call to action, empty/offline states | No banned words; banner text exactly as D-15 | ui-designer-apple-liquid-glass, smb-operations-analyst |
| T4 | software-architect | D-15, doc 04 | Sample-report schema (zod) and path `site/sample/report.json`; doc 04 corrected | Schema covers org chart, connectors, approvals, cost ranges with assumptions | bls-data-engineer |
| T5 | diagnostic-crew-engineer | T1 description, T4 schema, `crew/*.md` | Five validated step outputs from one offline run of the real crew (D-08 models) | Every step passes its zod schema; `stop_reason` checked | smb-operations-analyst |
| T6 | ui-designer-apple-liquid-glass (Sable) | T3 spec, tokens | Visual spec for banner, role cards, cost table (light/dark) | Contrast meets WCAG 2.2 AA | frontend-engineer, Wren |
| T7 | bls-data-engineer | T2 rows, T5 Unit Economist ranges, T4 schema | `site/sample/report.json` built by `economics.ts` (code does all money math) | Golden test: monthly = hourly × 173.33; every cost has Estimate + assumptions | software-architect |
| T8 | frontend-engineer | T4 schema (a fixture until T7 lands), T6 spec | `/sample` page in `site/` | Renders from JSON only; no `fetch` to `/api/*` | Wren, Sable |
| T9 | pwa-mobile-engineer | T4 path | Service worker precaches `site/sample/report.json` | Works offline after first visit | frontend-engineer |
| T10 | qa-engineer | T7, T8, T9 | E2E (iPhone/Pixel, offline), axe, banned-words test, "no API call" assertion | All green on deploy preview | — (release sign-off) |

## 3. Waves (launch everything in a wave in one message)

```mermaid
flowchart LR
  T1 --> T5 --> T7
  T2 --> T7
  T4 --> T5
  T4 --> T7
  T4 --> T8
  T4 --> T9
  T3 --> T6 --> T8
  T7 --> T10
  T8 --> T10
  T9 --> T10
```

- **Wave 1 (parallel, same turn): T1, T2, T3, T4.** No unmet inputs; files don't overlap (eval set / wage snapshot / UX spec in `docs/` / schema + doc 04).
- **Wave 2:** T5 starts when T1 **and** T4 hand off. T6 starts when T3 hands off. T9 starts when T4 hands off. T8 starts once T4 and T6 are in, using a schema-valid fixture so it doesn't wait for T7.
- **Wave 3:** T7 when T2 and T5 are in. Then the reviews below run in parallel.
- **Wave 4:** T10 (qa-engineer), then commit and push to `main`.

Experts start in the background by default, so after each launch the orchestrator waits for **all** completion notifications of that wave before routing dependent work.

## 4. Review pairs enforced before merge
- Crew output (T5): diagnostic-crew-engineer + **smb-operations-analyst** (realism against T1's checks).
- Wage rows and cost math (T2, T7): bls-data-engineer + **software-architect**.
- UI (T3, T6, T8): frontend-engineer + **Wren** + **Sable**.
- Release: **qa-engineer** sign-off (T10).
- security-engineer: not a required pair here (no secrets, auth or console path), but gets an FYI that the page must make no API call and add no new CSP sources.

## 5. Handoffs routed through the orchestrator
| From | "Needs" in the handoff | Orchestrator routes to | Brief includes |
|---|---|---|---|
| T1 smb-ops | crew run on the description | diagnostic-crew-engineer (T5) | description file, realism checks, T4 schema, D-08 models |
| T4 architect | schema ready | crew engineer (T5), bls (T7), frontend (T8), pwa (T9) | schema path, `site/sample/report.json`, D-15 |
| T5 crew engineer | cost computation from ranges | bls-data-engineer (T7) | step-5 output file, snapshot rows, D-04, D-16 |
| T5 crew engineer | realism review | smb-operations-analyst | step outputs + T1 checks |
| T8 frontend | real data | (wait for T7) then frontend re-run on real JSON | `site/sample/report.json` |

Experts never brief each other; each brief restates goal, files, settled decisions and acceptance check, because a subagent starts with no memory of the orchestrator's conversation.

## 6. Status line to the owner (end of wave 1)
Done: business description, wage rows, flow and copy spec, schema. In progress: crew run, visual spec, offline caching. Blocked: nothing. Decisions needed: none (the file-path conflict follows D-15).

Verified: checked by hand against `docs/decisions.md` (D-01..D-16, then D-17..D-29 on 2026-12-11; only the D-16 row changed) and the review-pair table in `docs/expert-roster.md`; agent names checked by script against `.claude/agents/*.md` (`for a in ...; do test -f .claude/agents/$a.md; done` → all 10 owners/reviewers print `ok`), 2026-12-11. The plan itself is not executable.
