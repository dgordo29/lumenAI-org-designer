---
name: frontend-engineering
description: "Build LumenAI's screens in semantic, accessible HTML/CSS/JS from Sable's and Wren's specs. Use when implementing UI in site/."
user-invocable: false
---
# Front-end engineering

- Structure: `site/index.html` (landing + sample report), `site/run/` (intake + live run), `site/report/` (report view), `site/console/` (Agent Console), `site/assets/` (CSS tokens, JS modules).
- Semantic HTML first: landmarks, headings in order, real `<button>`s and `<label>`s, tables with `<th scope>`.
- CSS: design tokens as custom properties from Sable (`--glass-bg`, `--radius-l`, …); mobile-first; supports light and dark (`prefers-color-scheme`), reduced motion and reduced transparency. Role cards are opaque; glass only on navigation, toolbars, tab bars and sheets (D-24).
- JS: ES modules, no build-time framework. Small render functions take validated data (`Report` schema) and return DOM. No `innerHTML` with model text; use `textContent` or a sanitizer.
- Auth: `@supabase/supabase-js` in the browser with public keys only; send the access token as `Authorization: Bearer` to `/api/*`.
- Every live-run state has a screen: idle, running step N of 5, partial failure with Resume, quota reached, signed out, offline.
- Show "Estimate", the assumptions, the "derived" wage labels and the BLS source exactly as the specs say (D-04, D-16).
