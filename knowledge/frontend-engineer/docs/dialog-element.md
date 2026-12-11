# The `<dialog>` element
Source: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog
Browser support data: https://github.com/mdn/browser-compat-data (html/elements/dialog.json)
Retrieved: 2026-12-11

## Opening and closing
- `dialog.showModal()` opens a **modal** dialog: the rest of the page becomes inert, it shows in the top layer, `::backdrop` is styleable, it is exposed with `aria-modal="true"`, and **Esc** closes it.
- `dialog.show()` or the `open` attribute opens it **non-modal** (`aria-modal="false"`). Esc does not close it by default. MDN recommends the methods over toggling `open`.
- Close with `dialog.close(returnValue?)`, or a `<form method="dialog">` inside it. That form closes the dialog, does **not** submit, and sets `dialog.returnValue` to the activating button's value. A button with `formmethod="dialog"` does the same.
- Declarative: `<button commandfor="d" command="show-modal">` (`show-modal`, `close`, `request-close`), from the Invoker Commands API. Non-modal via `popover` plus `popovertarget`.
- `closedby` attribute: `any` (adds light dismiss), `closerequest` (Esc/back gesture plus dev controls), `none` (dev controls only). Defaults: `closerequest` for `showModal()`, `none` otherwise. Browser support (MDN BCD): Chrome 134, Firefox 141, Safari 27.3, with touch-propagation bugs noted for `any`. Don't rely on it for iOS users yet.
- Baseline `<dialog>` support (BCD): Chrome 37, Firefox 98, Safari 15.4.

## Accessibility rules (MDN)
- **Never put `tabindex` on `<dialog>`.**
- `showModal()` focuses the first focusable element. Put `autofocus` on the element the user should act on first; if unsure, on the close button, or the dialog itself for dynamic content.
- Always include a visible close or cancel button. Not every device has an Esc key.
- With several modals, Esc closes only the topmost (the browser handles this).
- Give the dialog an accessible name (e.g. `aria-labelledby` pointing at its heading). It is exposed like `role="dialog"`.
- Native `showModal()` provides inertness. A custom div dialog would have to replicate all of this.

## Example
```html
<button type="button" id="open-assumptions">Show assumptions</button>
<dialog id="assumptions" aria-labelledby="assumptions-title">
  <h2 id="assumptions-title">How this estimate was made</h2>
  <ul id="assumption-list"></ul>
  <form method="dialog"><button value="close" autofocus>Close</button></form>
</dialog>
<script type="module">
  const d = document.getElementById('assumptions');
  document.getElementById('open-assumptions').addEventListener('click', () => d.showModal());
</script>
```

## What this means for LumenAI
- Use native `showModal()` for the cost "Assumptions" detail (D-16), the sign-in sheet and Agent Console approve confirmations. Native inertness and Esc come free.
- Fill dialog content with `textContent` or created elements, never `innerHTML`, when it includes model output.
- Respect `prefers-reduced-motion` for any open/close animation, and keep the backdrop opaque enough for contrast on glass (Sable's tokens).
