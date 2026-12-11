# Knowledge pack: smb-operations-analyst

Sourced reference notes and worked examples for judging whether crew outputs and the D-15
sample company (Bayside Keys Property Management, Tampa, ~420 units) are realistic. All pages
were retrieved on 2026-12-11.

## docs/

- `docs/sba-small-business-facts.md`: SBA Office of Advocacy FAQ (Feb 2026), the 2025 Florida
  profile, and research versus size-standard definitions. It flags that the FAQ's 7.6%
  AI-use figure is not comparable with doc 01's 17–20%.
- `docs/bls-occupations-property-management.md`: BLS OOH duties, outlook and May 2025 national
  median pay for the D-15 roles. Covers which of those roles are missing from the 40-SOC list.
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
  the SOC mapping under the SKILL.md rule (property manager = `null`).
- `examples/02-step2-realism-review.md`: a plausible step-2 Org Designer JSON with planted
  errors, then a review: what is realistic, what is off, and which fixes code already catches.
- `examples/03-volume-sanity-check.mjs`: Node 22 script, no dependencies. It checks
  occupancy, maintenance-volume and technician-capacity claims, and asserts every composite
  and label in example 01.

## How examples were verified

- **03** was run with `node knowledge/smb-operations-analyst/examples/03-volume-sanity-check.mjs`
  (Node v22.23.5, 2026-12-11). It exited 0 and printed "ALL CHECKS PASSED (28 checks)".
  - Sourced inputs: Tampa vacancy and AHS rates.
  - Labeled assumptions: routine work-order rate, technician productive share, job hours.
- **01** is verified by 03. Its readiness numbers are copied into the script, which
  recomputes each composite and label and asserts they match. Frequencies and minutes are
  analyst estimates, not measurements.
- **02** was not run. It is a desk review checked by hand against crew/02-org-designer.md,
  doc 01 §4, D-15/D-16 and the 40-SOC list. No model was called.
