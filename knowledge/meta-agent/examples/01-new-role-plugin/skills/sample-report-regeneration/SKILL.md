---
name: sample-report-regeneration
description: "Rebuild and check site/sample/report.json for the hypothetical Bayside Keys sample (D-15). Use when the wage snapshot, pricing.json or a crew prompt changes, or before shipping /sample."
user-invocable: false
---
# Sample report regeneration

- The sample is static JSON shipped with the site. The page makes **no API call** (D-15).
- Inputs, all committed: the five saved crew step outputs, the wage snapshot rows for area `0045300`, `pricing.json`.
- Costs come only from `economics.ts`: monthly = hourly × 173.33, annual = hourly × 2,080, both labeled **derived** (D-04).
- Every agent cost shows **Estimate**, a low–high range and its assumptions (D-16). No "save", "savings", "replace your staff", "headcount reduction".
- Banner text, exactly: "Sample report for a hypothetical company."
- Validate against the sample-report schema, then diff against the committed file. A changed number must trace to a changed input.
- Regenerate when the snapshot or pricing changes; otherwise leave the file alone.

For the field-by-field checklist and the diff report format, read [reference.md](reference.md) only when you are producing a regeneration.

<!--
Example 2 for meta-agent. Shows a correct SKILL.md: frontmatter on line 1, name = folder name, description that
leads with the use and stays far under the 1,536-character listing cap, user-invocable: false because it is
background knowledge preloaded by an agent, and NO disable-model-invocation (that would block preloading).
Long detail lives in reference.md (progressive disclosure: loaded only when needed).
Verified: see knowledge/meta-agent/README.md ("How examples were verified").
-->
