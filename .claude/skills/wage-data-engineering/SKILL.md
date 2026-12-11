---
name: wage-data-engineering
description: "Build and validate the wage snapshot: schema, provenance, derived figures, suppressed cells, fallbacks to OEWS files and PayCrunch. Use when changing data/wages-snapshot.json or its pipeline."
user-invocable: false
---
# Wage data engineering

- Output: `data/wages-snapshot.json` with `{ schemaVersion, dataYear: "2025", period: "May 2025", fetchedAt, records: [...] }`.
- Record fields: `soc`, `title`, `areaCode`, `areaName`, `seriesId`, `medianHourly`, `monthlyDerived` (= hourly × 173.33), `annualDerived` (= hourly × 2,080), `derived: true`, `source` (`bls-api-v1` | `oews-xlsx` | `paycrunch-state`), `note` (suppression or fallback reason).
- **D-04:** monthly and annual figures are always derived from hourly and labeled derived in the data and the UI.
- **Fallback order (D-06):**
  1. BLS API v1.
  2. OEWS downloadable files (`oesm25ma.zip`, `oesm25st.zip`, `oesm25nat.zip`; read `H_MEDIAN`; codes `*`, `**`, `#`, `~` mean not available or top-coded; check the Field Descriptions sheet).
  3. PayCrunch `https://paycrunch.co/api/v1/state-wages.json` (state-level, annual-only, CC BY 4.0 with a credit link). Reject `estimated: true` records. Mark the result lower fidelity.
- Suppressed metro cell → use the Florida statewide value, then national, and label the fallback in the UI.
- Validation before replacing the snapshot: schema-valid; all 44 SOCs present for national (D-19); each metro value within plausible bounds; a diff report against the current snapshot (count of changes, largest % moves). The monthly workflow opens a PR with this report (D-05).
- Show the series ID, data year and source next to every wage in the UI, plus the BLS citation.
