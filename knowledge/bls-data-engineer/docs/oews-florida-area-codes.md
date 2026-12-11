# OEWS area codes for Florida (metros, statewide, national)
Source: https://download.bls.gov/pub/time.series/oe/oe.area; https://download.bls.gov/pub/time.series/oe/oe.txt; https://www.bls.gov/news.release/ocwage.tn.htm
Retrieved: 2026-12-11
Updated: 2026-12-11 for D-19

## How area codes work
- `oe.area` columns: `state_code`, `area_code` (7 digits), `areatype_code` (`N`/`S`/`M`), `area_name`. The file has 583 data rows.
- The May 2025 estimates use the MSA definitions in **OMB Bulletin 23-01**. Nonmetropolitan areas are defined by OEWS together with the state workforce agencies. County lists are in https://www.bls.gov/oes/area_definitions_m2025.xlsx (technical note).
- MSA area code = `00` + the 5-digit CBSA code. State = FIPS + `00000`. National = `0000000`.

## Check of the 12 areas in docs/data/oews-series-plan.json
Every code and name below matches `oe.area` exactly (name, code and area type), checked by script on 2026-12-11.

| Plan rank | area_code | type | oe.area name | Match |
|---|---|---|---|---|
| 1 | 0033100 | M | Miami-Fort Lauderdale-West Palm Beach, FL | ✓ |
| 2 | 0045300 | M | Tampa-St. Petersburg-Clearwater, FL | ✓ |
| 3 | 0036740 | M | Orlando-Kissimmee-Sanford, FL | ✓ |
| 4 | 0027260 | M | Jacksonville, FL | ✓ |
| 5 | 0035840 | M | North Port-Bradenton-Sarasota, FL | ✓ |
| 6 | 0015980 | M | Cape Coral-Fort Myers, FL | ✓ |
| 7 | 0029460 | M | Lakeland-Winter Haven, FL | ✓ |
| 8 | 0019660 | M | Deltona-Daytona Beach-Ormond Beach, FL | ✓ |
| 9 | 0037340 | M | Palm Bay-Melbourne-Titusville, FL | ✓ |
| 10 | 0038940 | M | Port St. Lucie, FL | ✓ |
| — | 1200000 | S | Florida | ✓ |
| — | 0000000 | N | National | ✓ |

The ranking by population comes from the repo's EDR source and was **not** re-checked here; oe.area has no population figures.

## All Florida areas in oe.area (state_code 12)
Metros (`M`): 0015980 Cape Coral-Fort Myers · 0018880 Crestview-Fort Walton Beach-Destin · 0019660 Deltona-Daytona Beach-Ormond Beach · 0023540 Gainesville · 0026140 Homosassa Springs · 0027260 Jacksonville · 0029460 Lakeland-Winter Haven · 0033100 Miami-Fort Lauderdale-West Palm Beach · 0034940 Naples-Marco Island · 0035840 North Port-Bradenton-Sarasota · 0036100 Ocala · 0036740 Orlando-Kissimmee-Sanford · 0037340 Palm Bay-Melbourne-Titusville · 0037460 Panama City-Panama City Beach · 0037860 Pensacola-Ferry Pass-Brent · 0038940 Port St. Lucie · 0039460 Punta Gorda · 0042680 Sebastian-Vero Beach-West Vero Corridor · 0042700 Sebring · 0045220 Tallahassee · 0045300 Tampa-St. Petersburg-Clearwater · 0048680 Wildwood-The Villages (all ", FL").

Nonmetropolitan (type `M`, state-style codes): 1200003 South Florida nonmetropolitan area · 1200006 North Florida nonmetropolitan area.

Statewide: 1200000 Florida (`S`).

Note: the two nonmetro areas use area type `M` with a FIPS-prefixed code, not `00` + CBSA. Don't assume every `M` code starts with `00`.

## What this means for LumenAI
- The repo plan's 10 metro codes, the statewide code and the national code are all correct. **No contradiction found.**
- The sample report's metro (D-15, Bayside Keys, Tampa `0045300`) is a valid OEWS area.
- A user location outside the 10 metros falls back to Florida `1200000` (the app does this, not the snapshot). If more coverage is wanted later, `oe.area` already lists every other Florida MSA and both nonmetro areas. Each added area costs 44 series = 1.76 queries (D-19; see `bls-api-limits.md`).
- Use the `oe.area` names verbatim in the UI. Don't use names from older OEWS releases.
