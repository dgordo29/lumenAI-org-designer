# Knowledge pack: smb-operations-analyst

Sourced reference notes and worked examples for judging whether crew outputs and the D-15
sample company (Bayside Keys Property Management, Tampa, ~420 units) are realistic. All pages
were retrieved on 2026-12-11.

## docs/

- `docs/sba-small-business-facts.md`: SBA Office of Advocacy FAQ (Feb 2026), the 2025 Florida
  profile, and research versus size-standard definitions. It flags that the FAQ's 7.6%
  AI-use figure is not comparable with doc 01's 17–20%.
- `docs/bls-occupations-property-management.md`: BLS OOH duties, outlook and May 2025 national
  median pay for the D-15 roles. Notes that 11-9141, 49-9071, 41-9022 and 41-9021 were missing
  from the original 40-SOC list and are in the 44-occupation list since D-19.
- `docs/small-business-ai-adoption-2026.md`: small-business AI adoption studies published in
  2026: Census BTOS, Fed SBCS, JPMC Institute, US Chamber, Goldman 10KSB, and Intuit and
  Salesforce (both vendor surveys). Gives sample sizes and methods, and lists what had no
  2026 source.
- `docs/rental-housing-volume-data.md`: Census CPS/HVS rental vacancy for Q3 2026 and Tampa,
  and AHS 2023 housing-problem rates. Explains what is not published officially (work orders
  per unit, Tampa turnover).
- `docs/florida-licensing-property-management.md`: Florida Statutes 2026 definitions of
  broker (s. 475.01) and community association management (s. 468.431), and how they bear on
  leasing tasks.

## examples/

- `examples/01-property-manager-task-inventory.md`: 15-task inventory for one Bayside Keys
  property manager, with frequencies, minutes, readiness scores, gate flags, composites, and
  the SOC mapping under the SKILL.md rule (property manager = 11-9141, listed since D-19).
- `examples/02-step2-realism-review.md`: a plausible step-2 Org Designer JSON with planted
  errors, then a review: what is realistic, what is off, and which fixes code already catches.
- `examples/03-volume-sanity-check.mjs`: Node 22 script, no dependencies. It checks
  occupancy, maintenance-volume and technician-capacity claims, and asserts every composite
  and label in example 01.

## Eval case (round three, 2026-12-12)
- `tests/evals/businesses/pm-delray-14.json` (D-46): the Delray Beach property manager (owner-broker plus 14 staff, ~600 units on AppFolio, connector unverified, $500 repair limit), Rosa's 12 roles R1–R12 and her 12 crew mistakes M1–M12 as checks, with injection, vague, too-short and voice-memo variants. Test case only; Bayside Keys stays the public sample (D-15). The M2 work-order band (0.2–1.5 per unit per month) is an **unsourced assumption** for Rosa to confirm.

**Review of 2026-12-12 (wave 3).** Rosa confirmed the M2 band and tightened it to 150–720 work orders a month (0.25–1.2 per unit; still an unsourced assumption, cross-checked against 8 technicians' capacity of about 330–1,040 jobs). M1 now also rejects "Portfolio/Community/Operations/Resident/Regional/Leasing Manager"; M11 also catches "replace your/our staff", "headcount reduction/cuts", "guarantee" and "cut/reduce staff". M13 (emergency routing) and M14 (vague-variant graders that do not exist yet) sit under `proposedMistakes` in the case file until the grader and test exist; the offline test expects exactly M1–M12.

Lessons for reviewing property-management outputs (analyst judgment, not sourced):
- A task that decides where a maintenance request sits (emergency or routine) is a safety task. Score errorCost 2 and regulatoryExposure 3, which gives a composite of 3.94 (agent-drafted), not 4.6. Only internal reports with no tenant or owner contact are truly agent-staffed.
- An agent that triages requests or answers calls needs an exception gate that sends emergencies (water, gas, fire, no heat or AC, safety) to a named person at once, and the first pilot runs beside the person's own process.
- Approval gates added by code must reuse the approver and the review step of the gate already on the same task. Three 3-minute gates on 300 inquiries is 15 hours of review the step-5 estimate does not contain.
- Vendor bills at a property manager are paid from owners' funds, not the company's own books: say so, and keep the broker or owner as the approver.

## How examples were verified

- **03** was run with `node knowledge/smb-operations-analyst/examples/03-volume-sanity-check.mjs`
  (Node v22.23.5, 2026-12-11). It exited 0 and printed "ALL CHECKS PASSED (28 checks)".
  Re-run the same day after the D-19 SOC-mapping update to 01: same result (the SOC change
  doesn't touch any composite or label).
  - Sourced inputs: Tampa vacancy and AHS rates.
  - Labeled assumptions: routine work-order rate, technician productive share, job hours.
- **01** is verified by 03. Its readiness numbers are copied into the script, which
  recomputes each composite and label and asserts they match. Frequencies and minutes are
  analyst estimates, not measurements.
- **02** was not run. It is a desk review checked by hand against crew/02-org-designer.md,
  doc 01 §4, D-15/D-16 and the SOC list; updated 2026-12-11 for the 44-occupation list (D-19):
  findings #1 and #2 (11-9141, 49-9071 "not listed") no longer apply, #3 is now a realism point,
  not a validation error. No model was called.
