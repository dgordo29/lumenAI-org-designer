# Example 02: Realism review of a sample step-2 (Org Designer) output

Not run: this is a desk review of a hand-written sample. I wrote the JSON below to look like a
plausible Org Designer output for Bayside Keys, with errors of the kind real model outputs
make planted in it. No crew step or model was called. Each finding was checked by hand
against these sources:

- crew/02-org-designer.md, prompt and the "Rules enforced in code"
- docs/01-use-case-and-market.md §4, gates
- docs/decisions.md D-15 and D-16
- the SOC list in docs/data/oews-series-plan.json (44 occupations since D-19; this review was
  first written against the 40-occupation list and updated 2026-12-11)
- `.claude/skills/small-business-operations/SKILL.md`

## Assumed step-1 input (abridged)

Bayside Keys, D-15. These are the tasks that matter for the review. Labels are as code would
compute them.

| Task | Who does it today | Label | Flags |
|---|---|---|---|
| T1 maintenance intake and work orders | Maintenance coordinator | agent-drafted | s |
| T2 dispatch technicians and vendors | Maintenance coordinator | agent-drafted | s |
| T3 repairs, turns, make-readies | Maintenance technicians | human only | – |
| T4 post vacancy listings | Marketing/leasing assistant | agent-drafted | s, public content |
| T5 answer prospect inquiries, book showings | Leasing agent | agent-drafted | s |
| T6 screen applications | Leasing agent | human-led | l, personal data |
| T7 sign leases | Leasing agent | human only | l (contract) |
| T8 post rent receipts, chase late rent | Bookkeeper | agent-drafted | m, s |
| T9 owner disbursements | Bookkeeper | human-led | m |
| T10 answer phones, route calls | Receptionist | agent-drafted | s |
| T11 tenant and owner relations, inspections | Property managers | human-led | s |
| T12 office admin, supplies, scheduling | Office manager | agent-drafted | – |

## Sample output (as a model might return it)

```json
{
  "schemaVersion": "1",
  "ownerTitle": "Owner / Broker",
  "roles": [
    { "id": "R1", "title": "Property Managers", "staffing": "human", "taskIds": ["T11"],
      "socCode": "11-9141", "verdictReason": "Owner relationships and inspections need a person on site.",
      "reportsTo": "owner", "doneTodayBy": "Property manager" },
    { "id": "R2", "title": "Maintenance Intake & Dispatch", "staffing": "hybrid", "taskIds": ["T1", "T2"],
      "socCode": "43-5032", "verdictReason": "An agent can sort requests and propose a technician; the coordinator confirms before anyone is sent.",
      "reportsTo": "R1", "doneTodayBy": "Maintenance coordinator" },
    { "id": "R3", "title": "Maintenance Technicians", "staffing": "human", "taskIds": ["T3"],
      "socCode": "49-9071", "verdictReason": "Hands-on repair work.",
      "reportsTo": "R2", "doneTodayBy": "Maintenance technician" },
    { "id": "R4", "title": "AI Leasing Agent", "staffing": "agent", "taskIds": ["T4", "T5", "T6"],
      "socCode": "41-9022", "verdictReason": "Listings, inquiries and screening follow clear rules and can run around the clock.",
      "reportsTo": "owner", "doneTodayBy": "Leasing coordinator" },
    { "id": "R5", "title": "Lease Signing", "staffing": "human", "taskIds": ["T7"],
      "socCode": null, "verdictReason": "Signing commits the business to a contract.",
      "reportsTo": "owner", "doneTodayBy": "Leasing agent" },
    { "id": "R6", "title": "Rent Collection Agent", "staffing": "agent", "taskIds": ["T8", "T9"],
      "socCode": "43-3011", "verdictReason": "Rent posting and reminders are repetitive and rule-based.",
      "reportsTo": "owner", "doneTodayBy": "Bookkeeper" },
    { "id": "R7", "title": "Resident Experience Department", "staffing": "hybrid", "taskIds": ["T10"],
      "socCode": "43-4171", "verdictReason": "An agent answers and routes calls; the receptionist handles anything sensitive.",
      "reportsTo": "owner", "doneTodayBy": "Receptionist" },
    { "id": "R8", "title": "Office Manager", "staffing": "human", "taskIds": ["T12"],
      "socCode": "43-1011", "verdictReason": "Keeps the office running and supervises front-desk staff.",
      "reportsTo": "R7", "doneTodayBy": "Office manager" }
  ],
  "notes": [
    "Three roles can be handled mostly by agents.",
    "An AI receptionist could replace your staff at the front desk and deliver real savings.",
    "Expect roughly $3,000 a month in lower payroll.",
    "Property managers remain essential for owner relationships.",
    "Maintenance volume peaks in summer storm season."
  ]
}
```

## What is realistic

- **The owner title and the size of the chart.** "Owner / Broker" is right for a Florida
  third-party manager; leasing for others is broker activity under s. 475.01, see
  `docs/florida-licensing-property-management.md`. Eight roles for 14 people is reasonable.
- **R2 Maintenance Intake & Dispatch.** Hybrid with 43-5032 is the best fit in the list. The
  verdict sentence names the human checkpoint. This matches the OOH line on automating
  "assigning maintenance requests."
- **R1 and R3 stay human.** Inspections, owner relationships and repairs are physical or
  relationship work.
- **R5 separates lease signing.** It is a contract (gate 5) and correctly human.
- **R7's verdict sentence.** It is concrete and plain-language.
- **The seasonality note.** Summer storms and AC load are a real Florida pattern, though this
  is operator judgment, not a sourced fact.

## What is off, and the fix

| # | Problem | Caught in code? | Fix |
|---|---|---|---|
| 1 | ~~R1 `socCode: "11-9141"`. Property managers are not in the 40 SOCs.~~ **No longer an error (D-19):** 11-9141 is in the 44-occupation list, so a human property manager role with 11-9141 is valid and costed. | n/a | Keep 11-9141. |
| 2 | ~~R3 `socCode: "49-9071"`. Same problem.~~ **No longer an error (D-19):** 49-9071 is listed; a human technicians role with it is valid. | n/a | Keep 49-9071. |
| 3 | R4 `socCode: "41-9022"`. Since D-19, 41-9022 Real Estate Sales Agents is listed, so the code passes validation. The realism problem remains: R4 is agent-staffed, and an agent role mapped to a licensed sales occupation overstates what the agent does (drafting listings and replies). D-19 adds the four codes mainly for costing the sample company's human roles. | No (the code is listed) | Re-split R4 (see #4) and map the drafting role to 43-6014 or 13-1161. Keep 41-9022 for the human leasing agent. |
| 4 | R4 is agent-staffed but holds T4 (public content, external), T5 (external messages) and T6 (human-led, legal, personal data). | Partly: the downgrade to hybrid fires in code, but T6 then sits in a hybrid role even though it is human-led. | Move T6 to a human role (leasing agent, `socCode: "41-9022"`, listed since D-19). Make R4 a hybrid "Listing & Inquiry Drafts" role with T4 and T5. Screening carries fair-housing and licensing exposure; the fair-housing rules were not fetched for this pack, so treat that point as reviewer judgment. |
| 5 | R4 `doneTodayBy: "Leasing coordinator"`. No such title exists in step 1 (D-15 has a leasing agent and a marketing/leasing assistant). | No | Add a code check that `doneTodayBy` matches a step-1 job title or is null. |
| 6 | R6 Rent Collection Agent is agent-staffed with T8 (m, s) and T9 (m). | Partly: it is downgraded to hybrid. T9 is human-led and still lands in a hybrid role. | Split: hybrid "Rent Posting & Reminders" with T8 (43-3031, or 43-3011 if collections dominate), and owner disbursements stay with the human bookkeeper (43-3031, listed). |
| 7 | R7 is named "Resident Experience Department". The prompt says "don't invent departments." | No | Retitle it "Front Desk Calls (hybrid)". Add an eval assertion that role titles don't contain "Department", "Division" or "Team". |
| 8 | R8 Office Manager (human) `reportsTo: "R7"`, a hybrid role. Agent and hybrid roles never have direct reports. | Yes | `reportsTo: "owner"`. Point R7 to R8. |
| 9 | R3 technicians report to R2, a hybrid. | Yes | Point R3 to R1 or to a human maintenance coordinator role. Because the coordinator's tasks moved into R2, the output needs a human "Maintenance Coordinator" role to approve R2's drafts and supervise technicians. |
| 10 | The notes use "replace your staff" and "savings" (D-16 banned) and include "$3,000 a month" (no money in step 2). | The money is caught by the currency-pattern check. The banned words are not. | Add a banned-phrase check next to the currency check. Rewrite the notes, e.g. "Two roles could hand drafting work to an agent, with a person approving each batch." |
| 11 | Note 1 says "Three roles can be handled mostly by agents." After the fixes, zero roles are agent-staffed. | No | Have code generate count statements from the final staffing, or drop them from notes. |

## Corrected shape

The summary below is what the output should look like after the fixes. It is not full JSON.

- **Human roles:**
  - Property Managers (11-9141, listed since D-19)
  - Maintenance Coordinator (43-5032; 49-9071 only if the role is mostly hands-on repair)
  - Maintenance Technicians (49-9071, listed since D-19)
  - Leasing Agent: T6, T7 (41-9022, listed since D-19)
  - Bookkeeper: T9 (43-3031)
  - Office Manager: T12 (43-1011)
- **Hybrid roles:**
  - Maintenance Intake & Dispatch: T1, T2 (43-5032), reports to the Maintenance Coordinator
  - Listing & Inquiry Drafts: T4, T5 (43-6014), reports to the Leasing Agent
  - Rent Posting & Reminders: T8 (43-3031), reports to the Bookkeeper
  - Front Desk Calls: T10 (43-4171), reports to the Office Manager
- **Agent roles:** none. In this abridged input, no task is agent-staffed without flags. The
  full inventory in example 01 has two (T10, T14), which go to a "Portfolio Records &
  Reporting" agent role (43-9061).
- **Notes:** no counts, no money, no banned words.

## Suggestions for the diagnostic-crew-engineer (not applied; crew/ was not edited)

1. ~~In the step-2 prompt, name the occupations that are missing from the list: 11-9141,
   49-9071, 41-9022 and 41-9021.~~ Resolved by D-19: all four are now in the list (44 in total),
   and crew/02-org-designer.md reads "The 44 SOC codes". Consider an eval assertion that agent
   roles don't map to the licensed occupations (41-9021, 41-9022, 11-9141).
2. Add code checks for:
   - `doneTodayBy` against step-1 titles
   - banned D-16 phrases
   - "Department" and similar words in titles
   - human-led or human-only tasks sitting inside hybrid roles
3. Add this sample as a golden negative case under tests/evals/businesses/. The
   smb-operations-analyst owns that folder, but this task was limited to knowledge/, so no
   case was added there.
