# CSS custom properties and container queries
Source: https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Cascading_variables/Using_custom_properties
https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Containment/Container_queries
Browser support data: https://github.com/mdn/browser-compat-data (css/at-rules/container.json)
Retrieved: 2026-12-11

## Custom properties
- Declare with two dashes, `--space-3: 0.75rem;`, and read with `var(--space-3)` or `var(--x, fallback)`.
- They **cascade and inherit** from the parent. Declaring on `:root` makes them global; declaring on a component scopes them.
- Names are **case-sensitive** (`--my-color` ≠ `--My-color`).
- `var()` works only inside **property values**. Not in property names, selectors, **media queries or container queries**.
- `@property --name { syntax: '<color>'; inherits: false; initial-value: #000; }` adds a type, inheritance control and an initial value (this also makes the property animatable).
- JS: `getComputedStyle(el).getPropertyValue('--x')`, `el.style.setProperty('--x', v)`.

## Container size queries
- Make an ancestor a query container: `container-type: inline-size` (inline axis; applies layout, style and inline-size containment) or `size` (both axes). `normal` (default) is for style or name-only queries.
- Name it: `container-name: card`, or shorthand `container: card / inline-size`.
- Query: `@container card (width > 30rem) { ... }`. Without a name, it queries the nearest ancestor container.
- Units: `cqw`, `cqh`, `cqi`, `cqb`, `cqmin`, `cqmax` (1% of the container's dimension).
- An element can't query itself. Styles apply to descendants of the container.
- Support (BCD `@container`): Chrome 105, Firefox 110, Safari 16.

## Example: role card that adapts to its slot
```css
:root { --radius-card: 1rem; --space-2: .5rem; --space-3: .75rem; }
.org-node { container: node / inline-size; }
.role-card { display: grid; gap: var(--space-2); padding: var(--space-3); border-radius: var(--radius-card); }
@container node (width > 28rem) {
  .role-card { grid-template-columns: 1fr auto; }   /* verdict badge moves beside the title */
}
```

## What this means for LumenAI
- All colors, spacing, radii and type come from Sable's tokens as custom properties (design-tokens skill; agent role: no hard-coded colors or spacing). Dark mode and reduced transparency switch token values, not component rules.
- Breakpoints can't be custom properties (no `var()` in `@media`/`@container`). Keep breakpoint values as documented constants.
- Role cards sit at different depths of the org chart with different widths. Container queries adapt them to their slot, not the viewport.
