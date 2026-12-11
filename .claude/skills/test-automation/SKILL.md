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
  - path allow/deny list (traversal, encoding, case, NUL, symlink mode), every D-22 secret-file rule, and `.claude/skills/design-tokens/SKILL.md` and `.claude/skills/secrets-least-privilege/SKILL.md` allowed
  - wire schemas contain no min/max keywords (D-23)
  - quota CAS logic, including the Eastern-midnight and DST rollovers, free step retries (up to 2), refunds on our errors, no global refunds, and every attempt counted in spend (D-27)
  - step runner: `maxRetries: 0`, retry on timeout/network/429/500/529/`max_tokens`/validation, never on refusal (D-21)
  - BLS response parsing fixtures (`-` values, errors, 429)
  - `agents.json` builder (rejects `fable`)
- **Integration:** `netlify dev` with the Blobs sandbox; MSW mocks for Claude, GitHub and Supabase; the full 5-step run from recorded crew fixtures; console propose → approve → mocked Git Data API calls.
- **E2E (Playwright)** against deploy previews:
  - iPhone and Pixel emulation; offline sample report and `/api/*` offline → 503 JSON (D-26) (Chromium only for service workers)
  - sign-in mocked; quota exhausted at 3 per user and at 30 global
  - console login, approve and the deny-list rejection
- **Accessibility:** `@axe-core/playwright` on every page, with zero serious or critical violations; minor and moderate ones are reviewed.
- **Lighthouse CI** budgets for performance and accessibility (no PWA category in v12).
- **Copy test:** fail if banned cost words (D-16) appear in claims or marketing copy in `site/`; strings marked as control labels ("Save" button, `aria-label`s on controls) are skipped (D-28).
- CI never calls the real Claude, BLS or GitHub APIs. Live evals are a separate budgeted job.
