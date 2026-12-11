# Rental housing data for checking property-management volumes
Source:
- https://www.census.gov/housing/hvs/files/currenthvspress.pdf (CPS/HVS Q3 2026, release CB26-161, 2026-10-28)
- https://www.census.gov/housing/hvs/data/rates/tab4_msa_26_rvr.xlsx (Table 4, rental vacancy, 75 largest MSAs, 2026)
- https://www.census.gov/housing/hvs/data/rates.html
- https://www.census.gov/content/dam/Census/library/visualizations/2024/demo/2023_AHS-Housing%20Qualities_Final(tagged).pdf (2023 American Housing Survey, Housing Quality infographic)
Retrieved: 2026-12-11

Use these to sanity-check occupancy, turnover and maintenance volumes in crew outputs and in
the D-15 sample (Bayside Keys, ~420 units, Tampa metro).

## Rental vacancy (Census CPS/Housing Vacancy Survey)

National, Q3 2026 (not seasonally adjusted): rental vacancy **7.6%** (±0.3), up from 7.1% in
Q3 2025. South region **9.2%** (highest region). Inside MSAs 7.8%; principal cities 8.8%;
suburbs 6.5%. Median asking rent for vacant for-rent units: **$1,541**. Renter-occupied units:
46.251 million (30.9% of housing units). Next release: 2027-02-02.

**Tampa-St. Petersburg-Clearwater, FL MSA, 2026** (Table 4; ± is the 90% margin of error):

| Quarter | Rental vacancy | MOE |
|---|---|---|
| Q1 2026 | 12.9% | ±4.6 |
| Q2 2026 | 10.5% | ±3.6 |
| Q3 2026 | 10.7% | ±4.1 |

Other Florida MSAs, Q3 2026: Miami 7.0%, Orlando 4.3%, Jacksonville 4.2%, Lakeland 7.9%.
The metro MOEs are wide (±3.6–4.6 points), so treat Tampa as "roughly 6–15% vacant"; 2026 MSA
boundaries follow OMB Bulletin 23-01 and are not directly comparable to earlier years.

Caveat: a market vacancy rate is not a managed portfolio's occupancy. A professionally managed
420-unit book may run tighter or looser than the metro. Use the metro figure as a plausibility
band, not as Bayside Keys' number.

## Housing-quality problems (2023 American Housing Survey, HUD-sponsored)

Of **133.2 million occupied units** (owners and renters together) in 2023, in the last 12
months unless noted:

| Problem | Units | Share of occupied units (computed) |
|---|---|---|
| Signs of mice or rats | 15.7M | 11.8% |
| Water leakage from outside | 11.8M | 8.9% |
| Water leakage from inside | 11.2M | 8.4% |
| Uncomfortably cold ≥24 h | 10.0M | 7.5% |
| Open cracks or holes inside | 7.2M | 5.4% |
| Foundation crumbling / cracks | 4.9M | 3.7% |
| Broken window | 4.1M | 3.1% |
| Uncomfortably hot ≥24 h | 3.9M | 2.9% |
| Mold | 3.9M or 13.2M (see note) | — |
| Exposed wiring | 3.7M | 2.8% |
| Peeling paint / broken plaster | 2.9M | 2.2% |
| No working toilet at some point (last 3 months) | 2.3M | 1.7% |

Note: the infographic's two-column layout makes the pairing of "13.2 million" and "3.9
million" with "uncomfortably hot" and "mold" ambiguous in the extracted text; don't quote
either for those two items without checking the AHS tables. Shares are computed here
(units ÷ 133.2M), not published, and they mix owners and renters.

These are **serious-problem incidence rates**, not work-order rates. Routine requests (a
dripping faucet, a stuck disposal, an AC filter, a lockout, appliance faults, pests, a running
toilet) are far more frequent than these headline defects.

## What is not available from official sources
- **Work orders per unit per month.** No Census, HUD or BLS series publishes this. Industry
  bodies (NAA, IREM) and property-management software vendors publish benchmarks, but none was
  fetched for this note. Any per-unit request rate in a crew output is an **assumption** and
  must be labeled as such, with a range.
- **Lease turnover for Tampa.** Not fetched here; treat any turnover rate as an assumption.

## What this means for LumenAI
- The Process Archaeologist's occupancy and turnover numbers should land inside the metro
  vacancy band and be marked "assumed" when the owner didn't state them (doc 01 §4 confidence
  flag).
- The AHS gives only a weak **floor** for maintenance volume. At least ~11.8% of units a year
  report rodents, and ~8–9% report a leak. For 420 units that is roughly 3–4 serious-problem
  requests a month. Routine requests sit on top of that floor, and their rate is an assumption,
  not sourced. The upper check comes from technician capacity, which is also an assumption.
  Run `examples/03-volume-sanity-check.mjs` to see both. A claim of 5 requests a month passes
  the AHS floor and fails only the assumed routine band. A claim of 2,000 a month exceeds any
  plausible capacity for 4 technicians.
- Seasonality (not from the sources above; operator judgment): Florida's summer heat and storm
  season push up AC and water-intrusion calls, so monthly averages hide peaks. Crew outputs for
  Florida should allow for a peak month, not just an average.
- Quote vacancy with its quarter and MOE, as with wages (D-16 assumptions).
