/*
 * 01-check-banned-words.test.mjs — checks the UI copy in 01-main-flow-spec.md.
 *
 * What it shows: a tiny, dependency-free copy linter that Wren runs on a flow spec before handing it
 * off, mirroring QA's build-time banned-words test (D-16).
 *   - Extracts every ```copy fenced block (only real UI strings; spec prose may discuss banned words).
 *   - Fails on D-16 banned copy: "save" (any form), "savings", "replace your staff", "headcount reduction",
 *     plus "guaranteed" (added by the ux-writing skill).
 *   - Fails on HIG Writing style rules: no "we/we're/our" (HIG: avoid "we"), no "oops"/"uh-oh",
 *     no "click" (touch devices say "tap"), no bare "Error" title (HIG Alerts).
 *   - D-28: the D-16 ban covers claims and marketing copy, not controls. A copy line starting with
 *     "[Button] " or "[Control] " is a control label: it skips the D-16 rules (a "Save" button is
 *     fine) but still gets the HIG rules. Unmarked lines are treated as copy, so the default is strict.
 *   - D-16 shape rule: any copy block that shows a dollar figure must also contain "Estimate".
 *   - Self-test: the linter must catch known-bad strings, so a broken regex can't pass silently.
 *
 * Run: node --test knowledge/ux-designer-apple-hig/examples/01-check-banned-words.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const RULES = [
  { id: 'D-16 save/savings', re: /\bsav(e|es|ed|ing|ings)\b/i, claimsOnly: true },
  { id: 'D-16 replace your staff', re: /\breplac\w*\s+your\s+staff\b/i, claimsOnly: true },
  { id: 'D-16 headcount reduction', re: /\bheadcount\s+reduction\b/i, claimsOnly: true },
  { id: 'ux-writing guaranteed', re: /\bguarantee(d|s)?\b/i, claimsOnly: true },
  { id: 'HIG avoid "we"', re: /\b(we|we're|we've|we'll|our|us)\b/i },
  { id: 'HIG no oops', re: /\b(oops|uh-oh)\b/i },
  { id: 'HIG tap not click', re: /\bclick(ed|ing)?\b/i },
  { id: 'HIG no bare "Error"', re: /^\s*error\b[.!]?\s*$/im },
];

// D-28: control labels are marked in copy blocks with this prefix.
const CONTROL_PREFIX = /^\s*\[(Button|Control)\]\s+/;

export function extractCopyBlocks(markdown) {
  const blocks = [];
  const re = /```copy\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(markdown))) blocks.push(m[1]);
  return blocks;
}

export function lint(blocks) {
  const problems = [];
  blocks.forEach((block, i) => {
    block.split('\n').filter((l) => l.trim()).forEach((raw) => {
      const m = CONTROL_PREFIX.exec(raw);
      const isControl = Boolean(m);
      const line = isControl ? raw.slice(m[0].length) : raw;
      for (const r of RULES) {
        if (r.claimsOnly && isControl) continue; // D-28: control labels are exempt from the D-16 ban
        if (r.re.test(line)) problems.push({ block: i + 1, rule: r.id, line: raw });
      }
    });
    if (/\$\d/.test(block) && !/\bEstimate\b/.test(block)) {
      problems.push({ block: i + 1, rule: 'D-16 dollar figure without "Estimate"', line: block.split('\n').find((l) => /\$\d/.test(l)) });
    }
  });
  return problems;
}

const spec = await readFile(new URL('./01-main-flow-spec.md', import.meta.url), 'utf8');
const blocks = extractCopyBlocks(spec);

test('spec has copy blocks for every state', () => {
  assert.ok(blocks.length >= 12, `expected many copy blocks, got ${blocks.length}`);
  const all = blocks.join('\n');
  for (const needle of ['Step 1 of 5', 'Step 5 of 5', 'midnight Eastern', "You're offline", 'Try Step Again', 'Sign in', 'Sample report for a hypothetical company.', 'Estimate', 'never connects']) {
    assert.ok(all.includes(needle), `missing copy for: ${needle}`);
  }
});

test('copy passes D-16 and HIG writing rules', () => {
  const problems = lint(blocks);
  assert.deepEqual(problems, [], `copy problems:\n${problems.map((p) => `  [block ${p.block}] ${p.rule}: "${p.line}"`).join('\n')}`);
  console.log(`checked ${blocks.length} copy blocks, ${blocks.join('\n').split('\n').filter((l) => l.trim()).length} lines, 0 problems`);
});

test('self-test: linter catches known-bad copy', () => {
  const bad = [
    'Save up to 40% on payroll',
    'Projected savings: $2,000',
    'Replace your staff with agents',
    'Headcount reduction of 3',
    'Results guaranteed',
    "We're having trouble loading this content",
    'Oops! Something broke',
    'Click Run to start',
    'Error',
  ];
  const caught = bad.filter((s) => lint([s]).length > 0);
  assert.deepEqual(caught, bad);
  // and a dollar figure without "Estimate" is caught
  assert.equal(lint(['$310–$540 a month'])[0].rule, 'D-16 dollar figure without "Estimate"');
  // and honest copy is not flagged
  assert.deepEqual(lint(['Estimate\n$310–$540 a month\nUnable to load the report. Try Again.']), []);
});

test('D-28: control labels are exempt from the D-16 ban; claims and HIG rules are not', () => {
  // a "Save" button and a "Save draft" control are fine
  assert.deepEqual(lint(['[Button] Save\n[Control] Save Draft\n[Button] Save Report']), []);
  // the same words as copy (claims, headings, report text) still fail
  assert.deepEqual(lint(['Save draft']).map((p) => p.rule), ['D-16 save/savings']);
  assert.deepEqual(lint(['Projected savings with agents']).map((p) => p.rule), ['D-16 save/savings']);
  // a marketing claim dressed up as a button is still a HIG problem if it breaks HIG rules
  assert.deepEqual(lint(['[Button] Click to Save']).map((p) => p.rule), ['HIG tap not click']);
  // only the line-start marker counts: a marker in the middle of copy doesn't exempt it
  assert.deepEqual(lint(['Big savings [Button]']).map((p) => p.rule), ['D-16 save/savings']);
});

// Verified: node --test knowledge/ux-designer-apple-hig/examples/01-check-banned-words.test.mjs
//   → 4 passed, 0 failed, 2026-12-11 (re-run after adding the D-28 control-label exemption).
//   Checked 13 copy blocks / 75 lines of 01-main-flow-spec.md: 0 problems.
//   Self-test: all 9 known-bad strings caught, "$" without "Estimate" caught, honest copy not flagged;
//   D-28 test: [Button]/[Control] labels with "Save" pass, the same words as copy fail, HIG rules still apply.
