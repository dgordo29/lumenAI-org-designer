// Tests for 03-monthly-rollup.mjs. Fake Blobs store (get/setJSON/list/delete per the docs).
// The netlify.toml alternative is parsed with smol-toml resolved from NODE_PATH (scratch dir);
// that test is skipped if smol-toml is not resolvable.
// Verified: NODE_PATH=<scratch>/node_modules node --test 03-monthly-rollup.test.mjs -> 5 passed, 2026-12-11
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { config, createHandler, previousMonth } from "./03-monthly-rollup.mjs";

class FakeStore {
  m = new Map();
  async get(k, { type } = {}) { const v = this.m.get(k); return v === undefined ? null : type === "json" ? JSON.parse(v) : v; }
  async setJSON(k, v, { onlyIfNew } = {}) { if (onlyIfNew && this.m.has(k)) return { modified: false }; this.m.set(k, JSON.stringify(v)); return { modified: true, etag: `"${this.m.size}"` }; }
  async list({ prefix = "" } = {}) { return { blobs: [...this.m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, etag: "x" })), directories: [] }; }
  async delete(k) { this.m.delete(k); }
}
const scheduledRequest = (nextRun) => new Request("https://example.netlify.app/.netlify/functions/monthly-rollup", { method: "POST", body: JSON.stringify({ next_run: nextRun }) });

test("config is a schedule (no path) at 05:15 UTC on the 1st", () => {
  assert.deepEqual(config, { schedule: "15 5 1 * *" });
});

test("previous month is computed in Eastern time", () => {
  assert.equal(previousMonth(new Date("2026-12-01T05:15:00Z")), "2026-11");  // 00:15 EST Dec 1
  assert.equal(previousMonth(new Date("2027-01-01T05:15:00Z")), "2026-12");
  assert.equal(previousMonth(new Date("2026-12-01T00:00:00Z")), "2026-10");  // @monthly would be Nov 30 19:00 EST
});

test("writes summary once, prunes old day keys, keeps month keys and recent days", async () => {
  const s = new FakeStore();
  const U = "11111111-1111-4111-8111-111111111111";
  s.m.set("quota/_global/2026-11", JSON.stringify({ count: 412 }));
  s.m.set("quota/_global/2026-09-15", JSON.stringify({ count: 9 }));
  s.m.set(`quota/${U}/2026-09-15`, JSON.stringify({ count: 2 }));
  s.m.set(`quota/${U}/2026-11-20`, JSON.stringify({ count: 1 }));
  const h = createHandler({ store: s, now: () => new Date("2026-12-01T05:15:03Z") });
  const r = await h(scheduledRequest("2027-01-01T05:15:00.000Z"));
  assert.equal(r.status, 204);
  assert.deepEqual(JSON.parse(s.m.get("rollup/2026-11")), { month: "2026-11", globalRuns: 412, createdAt: "2026-12-01T05:15:03.000Z", nextRun: "2027-01-01T05:15:00.000Z" });
  assert.equal(s.m.has("quota/_global/2026-09-15"), false);
  assert.equal(s.m.has(`quota/${U}/2026-09-15`), false);
  assert.equal(s.m.has(`quota/${U}/2026-11-20`), true);
  assert.equal(s.m.has("quota/_global/2026-11"), true);
  // second run ("Run now" or retry) does not overwrite the summary
  s.m.set("quota/_global/2026-11", JSON.stringify({ count: 999 }));
  await h(scheduledRequest(null));
  assert.equal(JSON.parse(s.m.get("rollup/2026-11")).globalRuns, 412);
});

test("tolerates an empty body", async () => {
  const s = new FakeStore();
  const r = await createHandler({ store: s, now: () => new Date("2026-12-01T05:15:00Z") })(new Request("https://x/", { method: "POST" }));
  assert.equal(r.status, 204);
});

test("netlify.toml alternative parses to the same schedule", (t) => {
  let parse;
  try { parse = createRequire(import.meta.url)("smol-toml").parse; } catch { return t.skip("smol-toml not on NODE_PATH"); }
  const toml = `[functions."monthly-rollup"]\n  schedule = "15 5 1 * *"\n`;
  assert.equal(parse(toml).functions["monthly-rollup"].schedule, config.schedule);
});
