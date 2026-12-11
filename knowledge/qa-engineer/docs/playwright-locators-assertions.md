# Playwright locators and web-first assertions
Source: https://playwright.dev/docs/locators ; https://playwright.dev/docs/test-assertions
Retrieved: 2026-12-11

## Locators
A locator is a recipe for finding element(s) **at action time**; it re-queries the DOM on every
use, which is what makes auto-waiting and retries work.

Recommended built-ins, in priority order of resilience to markup changes:
- `page.getByRole(role, { name })` – how users and assistive tech perceive the page
  (implicit and explicit ARIA roles, accessible name). Preferred.
- `page.getByLabel()` – form controls by label text.
- `page.getByPlaceholder()`, `page.getByAltText()`, `page.getByTitle()`.
- `page.getByText()` – for non-interactive elements; substring by default, `{ exact: true }` or
  a RegExp. Whitespace is always normalised.
- `page.getByTestId()` – `data-testid` by default; change with `use: { testIdAttribute: 'data-pw' }`.
- `page.locator('css=…' | 'xpath=…')` – last resort; long CSS/XPath chains are called out as bad practice.

The docs note role locators **do not replace** accessibility audits.

### Filtering and combining
- `.filter({ hasText })`, `.filter({ hasNotText })`, `.filter({ has: locator })`,
  `.filter({ hasNot: locator })`, `.filter({ visible: true })`. The inner locator is matched
  **relative to the outer** match, not the document root.
- Chaining (`list.getByRole('button')`), `.and()`, `.or()`, `.within()`, `.visible()`.
- Lists: `await expect(locator).toHaveCount(3)`, `toHaveText(['a','b','c'])`.

### Strictness
Actions on a locator that matches more than one element **throw** a strict-mode violation.
Opt out explicitly with `.first()`, `.last()` or `.nth(i)` – but prefer a unique locator.

## Assertions
- **Auto-retrying (async, must `await`)**: `toBeVisible`, `toBeHidden`, `toBeEnabled`,
  `toBeDisabled`, `toBeFocused`, `toBeChecked`, `toBeInViewport`, `toHaveText`, `toContainText`,
  `toHaveCount`, `toHaveAttribute`, `toHaveAccessibleName`, `toHaveAccessibleDescription`,
  `toHaveRole`, `toHaveValue`, `toHaveURL`, `toHaveTitle`, `toHaveScreenshot`,
  `toMatchAriaSnapshot`, `expect(response).toBeOK()`. Default timeout 5 s.
- **Non-retrying**: generic matchers (`toBe`, `toEqual`, `toMatch`, `toHaveLength`, …). Using them
  on page state invites flakes; use `expect.poll(fn, { timeout, intervals })` or `expect.toPass()`
  for custom retried checks.
- `expect.soft()` records a failure but keeps going; `expect(x, 'message')` adds context;
  `expect.configure({ timeout, soft })` creates a preconfigured `expect`.
- Negate with `.not`. Asymmetric matchers: `expect.any`, `expect.objectContaining`,
  `expect.stringMatching`, `expect.arrayContaining`, `expect.closeTo`, `expect.arrayOf`.

## What this means for LumenAI
- Write E2E against roles and names the UI spec already promises: `getByRole('table', { name: /cost
  comparison/i })`, `getByRole('status')` for the progress live region, `getByRole('list', { name:
  'Org chart' })`. If a role locator can't find something, that is often an accessibility bug.
- The org chart is a nested list. `getByRole('listitem').filter({ hasText })` also matches every
  ancestor item, which triggers strictness errors (seen while running example 01). Narrow with
  `.filter({ hasNot: page.getByRole('list') })` for leaves, or give items an accessible name.
- Never `waitForTimeout`. Wait on visible state (`toBeVisible`, `toHaveText('Report ready.')`).
- Assert D-16 labels as text (`toContainText('Estimate')`, `'(derived)'`), not just numbers.
