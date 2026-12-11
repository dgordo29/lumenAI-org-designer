# Accessible org chart: nested lists vs the WAI-ARIA tree view pattern
Source: https://www.w3.org/WAI/ARIA/apg/patterns/treeview/
(retrieved from the APG source, https://github.com/w3c/aria-practices, content/patterns/treeview/treeview-pattern.html)
https://www.w3.org/WAI/ARIA/apg/patterns/treeview/examples/treeview-navigation/
Retrieved: 2026-12-11

## What the APG tree view pattern requires
A tree view is an **interactive widget**: a hierarchical list whose parent items expand and collapse, with focus moved by the arrow keys.

Roles, states and properties:
- Container `role="tree"`, with a label (`aria-labelledby` to a visible heading, or `aria-label`).
- Each node `role="treeitem"`. Each parent's children sit in an element with `role="group"`.
- Parent nodes carry `aria-expanded="true|false"`. **End nodes must not have `aria-expanded`**, or they'd be announced as parents.
- Selection via `aria-selected` **or** `aria-checked` (never both); `aria-multiselectable` on the tree if multi-select.
- `aria-level`, `aria-setsize` and `aria-posinset` are needed only when not all nodes are in the DOM (lazy loading). Browsers compute them from DOM structure otherwise (APG computed-properties examples).

Keyboard (vertical tree), all of which you must implement:
- **Down/Up**: next or previous visible node. **Home/End**: first or last visible node.
- **Right**: on a closed node, open it; on an open node, move to its first child; on an end node, do nothing.
- **Left**: on an open node, close it; on a child that is closed or an end node, move to its parent.
- **Enter**: activate (default action). Type-ahead is recommended (especially for > 7 root nodes); `*` expands siblings (optional).
- Focus: one tab stop (roving `tabindex` or `aria-activedescendant`). Focus and selection are distinct unless "selection follows focus".

## Choosing for LumenAI
The org chart is **read-only** in v1. You read the roles and their reporting lines and open a role's details; you don't select or rearrange nodes. My recommendation (a design judgment, not an APG rule):
- Render the hierarchy as **nested `<ul>`/`<li>`** inside a labelled region (`<section aria-labelledby>`). Screen readers announce list nesting and item counts natively, and Tab moves between the real links and buttons inside each role card. No custom keyboard model is needed.
- Each card is an `<article>` with a heading (title), the verdict as **text** ("Agent", "Hybrid", "Human") rather than color alone, an "Estimate" cost range, and a `<button>` that opens details in a `<dialog>`.
- Provide the **table view** the agent role requires (role, reports to, verdict, estimated monthly cost range) as an alternative.
- Adopt the full APG tree pattern only if expand/collapse or selection is added. Then implement **every** behavior above. A half-implemented `role="tree"` is worse than plain lists, because it changes how screen readers navigate.

## Building it from data
- Build the hierarchy in code from each role's `reportsTo` (agent role), detecting cycles and orphans (show orphans at root level).
- Insert text with `textContent` or `createElement`, never `innerHTML` (crew output is untrusted).

## What this means for LumenAI
- `examples/01-org-chart/` implements the nested-list approach and is checked with Playwright plus axe-core.
- Verdict and cost labels follow D-16 ("Estimate", ranges, assumptions) and D-04 ("derived" wages). The hierarchy shows *recommended* staffing only (D-02, scopes and recommends).
