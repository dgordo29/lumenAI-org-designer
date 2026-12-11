---
name: technical-writing
description: "Keep docs in docs/ accurate, short and cited. Use when creating or updating documentation."
user-invocable: false
---
# Technical writing

- `docs/decisions.md` wins over every other doc. Update the affected research doc when a decision changes, or add a pointer to the decision.
- Each doc has one owner (see `docs/expert-roster.md`). Update your doc in the same commit as the change it describes.
- Write for the next expert: what to do, the facts, the source links. Plain words, tables for comparisons, code sketches only where they save explanation.
- Cite external facts with a URL and the date checked. Mark your own arithmetic as derived and estimates as estimates.
- Keep `docs/README.md` (the index) current when adding or renaming docs.
