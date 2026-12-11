# frontend-engineer knowledge

Reference notes from official docs (MDN, web.dev, W3C WAI) and worked examples for LumenAI's screens in `site/`. Owner decisions in `docs/decisions.md` override anything here.

## docs/
- `docs/forms-and-constraint-validation.md`: labels, `ValidityState`, `checkValidity` / `reportValidity` / `setCustomValidity`, `maxlength` in UTF-16 units, WAI error-message patterns.
- `docs/dialog-element.md`: `showModal()` vs `show()`, `method="dialog"`, `closedby` support, focus and accessibility rules.
- `docs/fetch-abort-streaming.md`: `AbortSignal.timeout` / `any` and their error names, `res.ok`, `getReader()` + `TextDecoder` streaming, browser support.
- `docs/es-modules-in-browser.md`: `type="module"` (deferred, strict, CORS, MIME), specifiers, import maps, `import()` (not in service workers).
- `docs/css-custom-properties-and-container-queries.md`: tokens as custom properties (no `var()` in queries), `container-type`, `@container`, `cq*` units.
- `docs/user-preference-media-queries.md`: `prefers-reduced-motion` (motion opt-in), `prefers-color-scheme` + `color-scheme`.
- `docs/core-web-vitals.md`: LCP ≤ 2.5 s, INP ≤ 200 ms (poor > 500 ms), CLS ≤ 0.1 at p75, and what affects each.
- `docs/org-chart-accessibility-apg.md`: APG tree view requirements, and why a read-only chart uses nested lists plus a table view.

## examples/
- `examples/01-org-chart/`: `org-chart.mjs` (buildTree from `reportsTo` with orphan and cycle handling; safe DOM rendering), `org-chart.css` (tokens, container queries, dark mode, reduced motion), `index.html` (hypothetical sample), `verify.mjs`.
- `examples/02-intake-form/`: `intake.mjs` (counter, validation, fetch with timeout and cancel, error mapping incl. 401/429), `intake.test.mjs`, `intake.html` (accessible form with error summary), `verify-ui.mjs`.
- `examples/03-crew-progress-stream.mjs` + `.test.mjs`: NDJSON progress reader for the 5 crew steps, using a mocked stream.

## How examples were verified (2026-12-11)
- **01:** `cd examples/01-org-chart && NODE_PATH=/opt/node-tools/node_modules:<scratch>/deps/node_modules node verify.mjs` gave **7 checks passed**: buildTree unit checks; nested-list depth; accessibility-tree names; dialog keyboard, focus and Esc, with focus returned to the opener; no horizontal overflow at 360 px; **axe-core 4.14.1: 0 violations** (WCAG 2.x A/AA + best-practice) in light and dark. axe-core was installed in the scratch dir only, not the repo, and injected with `page.addScriptTag`. A sanity page with low contrast and an unnamed button did produce violations.
- **02:** `node --test examples/02-intake-form/intake.test.mjs` gave **8 passed**, against a real local HTTP server with Node 22 fetch: timeout -> `TimeoutError`, cancel -> `AbortError`, 429, connection refused. `verify-ui.mjs` gave **5 checks passed** in Playwright Chromium, with `/api/diagnostic/start` **mocked** via `page.route`. axe reported 0 violations with the error state showing.
- **03:** `node --test examples/03-crew-progress-stream.test.mjs` gave **4 passed**, using a mocked `ReadableStream`. Not run against a real Netlify streaming function, because none exists yet.
- Not verified: Safari/WebKit or real devices, screen-reader output (VoiceOver/TalkBack), and the real API contract (the event format in 03 is illustrative).
