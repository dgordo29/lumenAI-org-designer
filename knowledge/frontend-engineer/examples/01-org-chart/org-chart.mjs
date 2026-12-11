/*
 * Example 1: accessible org chart as nested lists with role cards (no framework).
 *
 * What it shows, and why it's good:
 *  - buildTree(): pure function, builds the hierarchy from each role's `reportsTo`,
 *    surfaces orphans (unknown manager) and breaks cycles instead of looping forever.
 *  - renderOrgChart(): semantic output only: <ul>/<li> nesting (screen readers
 *    announce levels and counts natively), each role an <article> with a heading,
 *    verdict as TEXT (not color alone), cost as an "Estimate" range (D-16), and a
 *    real <button> that opens details in a native modal <dialog>.
 *  - Never uses innerHTML: crew output is untrusted, so everything goes through
 *    textContent / createElement.
 *  - No ARIA tree role: the chart is read-only, so native lists beat a half-built
 *    tree widget (see docs/org-chart-accessibility-apg.md).
 * Verified: node verify.mjs (Playwright 1.63 Chromium + axe-core 4.14.1) -> 7 checks passed,
 *   0 axe violations in light and dark schemes, 2026-12-11.
 */
export const VERDICT_LABEL = { agent: 'Agent could staff', hybrid: 'Hybrid: agent + human', human: 'Human role' };

export function buildTree(roles) {
  const byId = new Map(roles.map((r) => [r.id, { ...r, children: [] }]));
  const roots = [];
  const orphans = [];
  for (const node of byId.values()) {
    const parent = node.reportsTo ? byId.get(node.reportsTo) : null;
    if (!node.reportsTo) roots.push(node);
    else if (!parent) orphans.push(node);
    else parent.children.push(node);
  }
  // Cycle check: any node not reachable from a root is in a cycle (or under an orphan).
  const seen = new Set();
  const walk = (n) => { if (seen.has(n.id)) return; seen.add(n.id); n.children.forEach(walk); };
  roots.forEach(walk);
  orphans.forEach(walk);
  const cyclic = [...byId.values()].filter((n) => !seen.has(n.id));
  for (const n of cyclic) {
    if (seen.has(n.id)) continue; // already re-attached under an earlier cycle member
    // break the cycle here: detach from its parent and surface it at the top level
    const p = byId.get(n.reportsTo);
    p.children = p.children.filter((c) => c.id !== n.id);
    orphans.push(n);
    walk(n);
  }
  return { roots, orphans };
}

const fmtUSD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

function el(doc, tag, props = {}, ...children) {
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') node.textContent = v;
    else if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c) node.append(c);
  return node;
}

function roleCard(doc, role, onDetails) {
  const headingId = `role-${role.id}-title`;
  const card = el(doc, 'article', { class: `role-card verdict-${role.verdict}`, 'aria-labelledby': headingId });
  card.append(
    el(doc, 'h3', { id: headingId, text: role.title }),
    el(doc, 'p', { class: 'verdict', text: VERDICT_LABEL[role.verdict] ?? 'Not assessed' }),
  );
  if (role.agentCostMonthly) {
    const { low, high } = role.agentCostMonthly;
    card.append(el(doc, 'p', { class: 'cost' },
      el(doc, 'span', { class: 'badge', text: 'Estimate' }),
      doc.createTextNode(` ${fmtUSD.format(low)}–${fmtUSD.format(high)} per month for the agent`)));
  }
  const btn = el(doc, 'button', { type: 'button', class: 'details', text: 'Details' });
  // accessible name includes the role so repeated "Details" buttons are distinguishable
  btn.setAttribute('aria-label', `Details: ${role.title}`);
  btn.addEventListener('click', () => onDetails(role, btn));
  card.append(btn);
  return card;
}

function list(doc, nodes, onDetails) {
  const ul = el(doc, 'ul', { class: 'org-level' });
  for (const n of nodes) {
    const li = el(doc, 'li', { class: 'org-node' }, roleCard(doc, n, onDetails));
    if (n.children.length) li.append(list(doc, n.children, onDetails));
    ul.append(li);
  }
  return ul;
}

export function renderOrgChart(container, roles, { dialog } = {}) {
  const doc = container.ownerDocument;
  const { roots, orphans } = buildTree(roles);
  const onDetails = (role, opener) => {
    if (!dialog) return;
    dialog.querySelector('[data-slot=title]').textContent = role.title;
    const ul = dialog.querySelector('[data-slot=tasks]');
    ul.replaceChildren(...(role.tasks ?? []).map((t) => el(doc, 'li', { text: t })));
    dialog.addEventListener('close', () => opener.focus(), { once: true });
    dialog.showModal();
  };
  container.replaceChildren(list(doc, roots, onDetails));
  if (orphans.length) {
    container.append(el(doc, 'h3', { text: 'Roles with no clear manager' }), list(doc, orphans, onDetails));
  }
  return { roots, orphans };
}
