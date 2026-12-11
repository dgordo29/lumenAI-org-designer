# ES modules in the browser
Source: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules
https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules/Modules_on_the_web
Retrieved: 2026-12-11

## Loading
- `<script type="module" src="/js/main.js"></script>`. Modules are **deferred automatically**, so no `defer` is needed. `async` makes the graph run as soon as it loads, with no ordering guarantee (also works on inline modules).
- Module code is always **strict mode**, and only modules may use `import`/`export`.
- Each module executes **once** per environment, however many times it's imported.
- The server must send a JavaScript MIME type (e.g. `text/javascript`), or you get a strict MIME type error. The file extension doesn't matter on the web.
- Module requests use **CORS**, so `file://` doesn't work: serve over HTTP(S), including locally. Cross-origin modules need `Access-Control-Allow-Origin`. Credentials are not sent by default (`crossorigin="use-credentials"` changes that).
- `integrity` on the `<script>` covers only the entry module. Dependencies get integrity via the import map `integrity` key.
- `<link rel="modulepreload" href="...">` preloads modules and their dependencies.

## Specifiers
- Relative specifiers must start with `/`, `./` or `../`. A **bare** specifier (`"zod"`) throws `TypeError` unless an **import map** maps it.
- Specifiers resolve relative to the **importing module's URL**, not the HTML page.
- Import maps: an inline `<script type="importmap">{ "imports": { ... } }</script>` (cannot be external `src`). Document only, not workers. Detect with `HTMLScriptElement.supports?.('importmap')`.

## Dynamic import
- `import('./chart.js')` returns a promise for the module namespace. Use it for code needed only on demand.
- **`import()` rejects inside service workers and worklets.** Keep `sw.js` a classic script (or use static imports in a module SW).

## What this means for LumenAI
- Ship `site/` as native ES modules, no framework (agent role: semantic HTML/CSS/JS). Netlify serves `.js` as `text/javascript` by default; confirm `_headers` doesn't override it.
- Lazy-load heavy views (org chart, cost table) with `import()` after the shell paints, which helps LCP and INP.
- CSP (application-security skill): with only same-origin modules, `script-src 'self'` works. An inline import map would need a hash in the CSP.
- Tests run the same modules in Node (`node --test`), so keep DOM-free logic in separate modules.
