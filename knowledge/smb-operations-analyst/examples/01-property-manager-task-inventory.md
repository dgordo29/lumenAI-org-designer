# Example 01: Task inventory for one Bayside Keys property manager

Verified: the composites, labels, gate downgrades, hour totals and T1 volume below are computed
and asserted by `examples/03-volume-sanity-check.mjs`. It ran on 2026-12-11 with Node v22.23.5,
exit 0, and printed "ALL CHECKS PASSED (28 checks)". The frequencies and minutes are this
analyst's realistic estimates for a hypothetical company. They are not measured data.

## Context

- Bayside Keys is the D-15 company: hypothetical, 14 people, ~420 units, Tampa MSA.
- It has 3 property managers, so roughly **140 units per manager**.
- Each manager owns a book of single-family homes and small multifamily buildings for about 30
  owners. They work in a property-management system (e.g. AppFolio or Buildium; illustrative),
  plus email, phone and text.
- One month is 173.33 hours, the D-04 convention. The inventory covers **58.1 h (34%)** of it.
  The rest goes to driving, phone tag, emergencies, meetings with the owner/broker, and tasks
  an owner would not list in a description. That share is realistic: a step-1 output whose
  task inventory exceeds 100% of a full-time month is wrong.

## Inventory

Readiness scores are 1–5, where 5 favors an agent. Weights are V1.0 R1.5 D1.5 E1.5 X1.0 G1.0
H0.5, following doc 01 §4. Flags: m = movesMoney, s = sendsExternalMessages, l = legalOrTax.

| ID | Task | Freq | Occ/mo | Min | V R D E X G H | Flags | Composite | Label |
|---|---|---|---|---|---|---|---|---|
| T1 | Triage tenant maintenance requests (portal, email, calls) into work orders; acknowledge tenant | daily | 42 | 6 | 5 4 4 3 4 4 3 | s | 3.875 | agent-drafted / human-approved |
| T2 | Answer routine tenant questions (pet policy, parking, trash day) | daily | 60 | 4 | 5 3 3 3 1 3 2 | s | 2.938 | human-led / agent-assisted |
| T3 | Rent reminder batch before the due date and the grace-period reminder | monthly | 2 | 45 | 2 5 4 3 1 3 4 | s | 3.250 | agent-drafted / human-approved |
| T4 | Prepare and deliver nonpayment notices | monthly | 6 | 20 | 2 4 3 1 1 1 2 | s l | 2.125 | human-led / agent-assisted |
| T5 | Move-in / move-out inspections with photos | ad_hoc | 6 | 75 | 2 3 2 2 3 3 2 | – | 2.438 | human-led / agent-assisted |
| T6 | Security deposit disposition: itemize deductions, notify tenant, release funds | ad_hoc | 5 | 40 | 2 3 3 1 1 1 2 | m s l | 1.938 | human only |
| T7 | Owner monthly statement commentary (what happened at your property) | monthly | 30 | 15 | 4 4 4 3 4 4 3 | s | 3.750 | agent-drafted / human-approved |
| T8 | Owner calls and emails for repair approvals over the spending limit | weekly | 20 | 10 | 4 2 3 2 2 4 1 | s | 2.625 | human-led / agent-assisted |
| T9 | Lease renewals: propose terms and rent, send the offer, follow up | monthly | 12 | 25 | 3 3 4 2 2 2 2 | s l | 2.688 | human-led / agent-assisted |
| T10 | Weekly expiring-lease and vacancy pipeline report (internal) | weekly | 4 | 20 | 3 5 4 5 5 5 5 | – | 4.563 | **agent-staffed** |
| T11 | Check vendor invoices against work orders before the bookkeeper pays | weekly | 30 | 4 | 4 4 4 2 2 4 5 | m | 3.438 | agent-drafted / human-approved |
| T12 | Exterior drive-by and site inspections | weekly | 8 | 60 | 2 2 1 3 5 4 3 | – | 2.688 | human-led / agent-assisted |
| T13 | Tenant complaints and neighbor disputes | ad_hoc | 8 | 20 | 2 1 2 2 1 3 1 | s | 1.750 | human only |
| T14 | Update tenant records and notes in the PM system | daily | 40 | 3 | 5 5 4 4 4 3 5 | – | 4.250 | **agent-staffed** |
| T15 | Coordinate unit turns: schedule cleaner, painter, technician | ad_hoc | 5 | 45 | 2 3 3 3 4 5 4 | s | 3.313 | agent-drafted / human-approved |

Scoring notes:

- **Volume.** T1 at 42 a month per manager gives 126 across three managers. That falls inside
  the script's assumed routine band of 104–392 work orders a month for the portfolio. Many
  requests go straight to the maintenance coordinator and never reach a manager.
- **Gates.**
  - T4 and T6 carry `l` because tenant notices and deposit handling are governed by Florida
    landlord-tenant law. The statute was **not fetched** for this pack, so the flag rests on
    the analyst's judgment, not a cited section.
  - T9 is a contract (gate 5) and broker activity under s. 475.01; see
    `docs/florida-licensing-property-management.md`.
- **T3 versus T4.** A friendly reminder scores higher because the rule is simple, though
  X = 1 since the message gets delivered. A legal notice drops to E = 1, X = 1 and G = 1.
  Splitting the two keeps the reminder from dragging the notice up, or the notice from
  dragging the reminder down.
- **T14** touches personal data (`personalData: true`) but not regulated data, so it hits no
  hard gate. If the system stores SSNs or bank numbers from applications, gate 7 applies and
  T14 should become hybrid.
- **Unit turns.** T5 and T15 assume about 45% annual turnover: 140 × 0.45 / 12 ≈ 5.25 a month.
  This is an **assumption**, because Tampa turnover was not fetched.

## SOC mapping

The SKILL.md rule says agent and hybrid roles must map to a listed SOC. Since D-19 the list has
**44** occupations, including 11-9141, 49-9071, 41-9022 and 41-9021, so human roles that match one
now get that code and are costed; human roles outside the list still get `socCode: null`.

| Proposed role | Staffing | Tasks | socCode | Why |
|---|---|---|---|---|
| Property Manager | human | T2, T4, T5, T6, T8, T9, T12, T13 (also approves the hybrid roles' drafts; approving is not owning, so each task still sits in exactly one role) | 11-9141 Property, Real Estate, and Community Association Managers | **In the list since D-19**, so the human role's task hours are costed against the local median. It also needs a Florida license for leasing for others. |
| Maintenance Intake Coordinator | hybrid | T1, T15 | 43-5032 Dispatchers, Except Police, Fire, and Ambulance | Intake, prioritizing and dispatching jobs to technicians and vendors is dispatcher work. Hybrid because it messages tenants and vendors. |
| Tenant & Owner Correspondence | hybrid | T3, T7 | 43-6014 Secretaries and Administrative Assistants | Drafts routine letters and statements for a manager to approve. 43-3011 Bill and Account Collectors would overstate T3, which is a reminder, not collections. |
| Portfolio Records & Reporting | agent | T10, T14 | 43-9061 Office Clerks, General | Internal record upkeep and a report. No gate flags. Keep read scope plus PM-system note-write scope only. |
| (Bookkeeper's hybrid role) | hybrid | T11 | 43-3031 Bookkeeping, Accounting, and Auditing Clerks | Invoice matching sits with bookkeeping, not with the manager. |

Results:

- One agent role, three hybrid roles (counting the bookkeeper's), and the human manager.
- No agent role holds a task with m, s or l, so the step-2 downgrade code would not fire.
- Agent and hybrid roles report to a human: the PM or office manager.

## What a reviewer should take from this

- The property manager role does not become "AI." What moves is the clerical tail: intake,
  drafts, records and reports. The license-bound and judgment-heavy core stays human, which
  matches the BLS OOH note that automation of "posting vacancies and assigning maintenance
  requests" may slow job growth for property managers.
- Resolved by D-19: the role that holds the most hours (property manager) used to have no
  costable code, so the cost comparison left out the company's core occupation. 11-9141 is now
  in the list, so its task hours are costed. Agent and hybrid roles still map to the clerical
  codes above; the four added codes are mainly for the sample company's human roles.
