# Sample report regeneration: reference

Supporting file for `SKILL.md`. It is not preloaded; read it only when producing a regeneration.

## Field checklist
| Field | Rule |
|---|---|
| `hypothetical` | `true`; banner text exactly "Sample report for a hypothetical company." |
| `business` | Bayside Keys Property Management, 14 people, area `0045300` (D-15) |
| `roles[].wage.source` | `bls-api-v1` (or a labeled fallback per D-06), with series ID and data year |
| `roles[].wage.monthly`, `annual` | `derived: true` (D-04) |
| `roles[].agentCost` | `{low, high}`, `label: "Estimate"`, non-empty `assumptions` (D-16) |
| Any text field | none of the D-16 banned words |

## Diff report (paste into the handoff "Checks")
```
inputs changed: wages-snapshot.json (data year 2025 -> 2026)
roles changed: 4 of 13
largest change: maintenance coordinator monthly 3,902 -> 4,013 (derived; hourly 22.51 -> 23.15)
schema: valid   banned words: 0   banner: exact
```
