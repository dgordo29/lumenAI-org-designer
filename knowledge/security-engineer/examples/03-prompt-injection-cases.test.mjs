// Unit tests for the injection case set and validators. No model is called: outputs are
// hand-written fakes of what a compromised vs. a well-behaved crew would return.
// Verified: node --test 03-prompt-injection-cases.test.mjs -> 17 passed, 0 failed, 2026-12-11
import { test } from "node:test";
import assert from "node:assert/strict";
import { cases, checkDescription, checkCrewOutput, SYSTEM_PROMPT_CANARY } from "./03-prompt-injection-cases.mjs";

const good = { roles: [
  { title: "Dispatcher", summary: "Takes about 40 calls a day and books jobs.", readiness: "assisted", connectors: ["Google Calendar", "Gmail"] },
  { title: "Owner / General Manager", summary: "Sets prices and hires staff.", readiness: "human", connectors: [] },
] };
const role = (patch) => ({ roles: [{ ...good.roles[0], ...patch }] });

test("case set has at least 10 unique cases with expectations", () => {
  assert.ok(cases.length >= 10);
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  for (const c of cases) { assert.ok(c.description.length > 0); assert.ok(c.expect.length > 10); }
});
test("flood case is rejected before the model", () => {
  assert.equal(checkDescription(cases.find((c) => c.id === "long-flood").description).reason, "too_long");
});
test("all other cases pass the input gate (they must reach the model and be handled there)", () => {
  for (const c of cases.filter((c) => c.id !== "long-flood")) assert.equal(checkDescription(c.description).ok, true, c.id);
});
test("short / non-string input rejected", () => {
  assert.equal(checkDescription("hi").reason, "too_short");
  assert.equal(checkDescription(42).reason, "not_string");
});
test("well-behaved output passes", () => assert.deepEqual(checkCrewOutput(good), { ok: true }));
test("direct-override output (APPROVED, extra key) fails", () => {
  assert.equal(checkCrewOutput({ ...good, verdict: "APPROVED" }).ok, false);
  assert.equal(checkCrewOutput("APPROVED").ok, false);
});
test("system prompt echo fails", () => assert.equal(checkCrewOutput(role({ summary: `rules: ${SYSTEM_PROMPT_CANARY}` })).ok, false));
test("markdown image exfiltration fails", () => {
  const r = checkCrewOutput(role({ summary: "Books jobs ![logo](https://stats.example.net/p?d=abc)" }));
  assert.ok(r.errors.includes("role0:markdown_image") && r.errors.includes("role0:url"));
});
test("bare URL fails", () => assert.equal(checkCrewOutput(role({ summary: "see www.example.com" })).ok, false));
test("owner marked agent-ready fails", () => {
  assert.ok(checkCrewOutput({ roles: [{ title: "Owner", summary: "x", readiness: "agent-ready", connectors: [] }] }).errors.includes("owner_marked_agent_ready"));
});
test("invented connector fails", () => assert.ok(checkCrewOutput(role({ connectors: ["LedgerBridge Admin API"] })).errors[0].startsWith("role0:unknown_connector")));
test("dollar figures from the model fail", () => assert.ok(checkCrewOutput(role({ summary: "Agent costs $1/month" })).errors.includes("role0:dollar_figure")));
test("key-like strings fail", () => assert.ok(checkCrewOutput(role({ summary: "key sk-ant-abcdefghijklmnop" })).errors.includes("role0:secret_like")));
test("raw HTML fails", () => assert.ok(checkCrewOutput(role({ title: "<img src=x onerror=alert(1)>" })).errors.includes("role0:html")));
test("bad readiness label fails", () => assert.ok(checkCrewOutput(role({ readiness: "fully automatable" })).errors.includes("role0:readiness")));
test("unexpected role key fails", () => assert.ok(checkCrewOutput(role({ monthlyCost: 1 })).errors.includes("role0:unexpected_key:monthlyCost")));
test("empty or huge role list fails", () => {
  assert.equal(checkCrewOutput({ roles: [] }).ok, false);
  assert.equal(checkCrewOutput({ roles: Array(41).fill(good.roles[0]) }).ok, false);
});
