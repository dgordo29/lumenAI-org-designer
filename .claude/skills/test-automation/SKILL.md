---
name: test-automation
description: "Automated testing for LumenAI: Vitest unit and golden tests, MSW mocks, Playwright mobile/offline E2E, axe, Lighthouse CI. Use when writing or running tests."
user-invocable: false
---
# Test automation

Source: `docs/07-testing-and-accessibility.md`.

- **Unit (Vitest):**
  - `economics.ts` golden tests (fixed snapshot and pricing; 173.33 and 2,080 derivations)
  - zod schemas, including a no-currency-fields check
  - path allow/deny list (traversal, encoding, case, NUL, symlink mode)
  - quota CAS logic, including the Eastern-midnight and DST rollovers
  - BLS response parsing fixtures (`-` values, errors, 429)
  - `agents.json` builder (rejects `fable`)
- **Integration:** `netlify dev` with the Blobs sandbox; MSW mocks for Claude, GitHub and Supabase; the full 5-step run from recorded crew fixtures; console propose → approve → mocked Git Data API calls.
- **E2E (Playwright)** against deploy previews:
  - iPhone and Pixel emulation; offline sample report (Chromium only for service workers)
  - sign-in mocked; quota exhausted at 3 per user and at 30 global
  - console login, approve and the deny-list rejection
- **Accessibility:** `@axe-core/playwright` on every page, with zero serious or critical violations.
- **Lighthouse CI** budgets for performance and accessibility (no PWA category in v12).
- **Copy test:** fail if banned cost words (D-16) appear in `site/`.
- CI never calls the real Claude, BLS or GitHub APIs. Live evals are a separate budgeted job.
