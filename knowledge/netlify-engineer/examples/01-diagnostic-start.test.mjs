// Tests for 01-diagnostic-start.mjs: imports the v2 default export and calls it with Request
// objects, exactly as Netlify would. Fakes stand in for Supabase and Blobs (mocked).
// Verified: node --test 01-diagnostic-start.test.mjs -> 9 passed, 0 failed, 2026-12-11
import { test } from "node:test";
import assert from "node:assert/strict";
import handler, { config, createHandler } from "./01-diagnostic-start.mjs";

const URL_ = "https://example.netlify.app/api/diagnostic/start";
const desc = "We are a 12-person HVAC company in Columbus with two dispatchers and a bookkeeper.";
const token = "eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4In0.signature-part";
const req = (init = {}) => new Request(URL_, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...(init.headers ?? {}) }, body: init.body ?? JSON.stringify({ description: desc }), ...(init.method ? { method: init.method, body: undefined } : {}) });
const ctx = { requestId: "req-1" };

test("config: custom path, POST only, Free-plan-valid rate limit", () => {
  assert.equal(config.path, "/api/diagnostic/start");
  assert.equal(config.method, "POST");
  assert.deepEqual(config.rateLimit.aggregateBy, ["ip", "domain"]);
  assert.ok(config.rateLimit.windowSize <= 180);
  assert.equal("schedule" in config, false);      // path and schedule are mutually exclusive
});

test("default export: GET -> 405", async () => {
  const r = await handler(new Request(URL_, { method: "GET" }), ctx);
  assert.equal(r.status, 405);
  assert.equal(r.headers.get("allow"), "POST");
});

test("default export: oversized body -> 413 (before auth or parsing)", async () => {
  const r = await handler(req({ body: JSON.stringify({ description: "x".repeat(20000) }) }), ctx);
  assert.equal(r.status, 413);
});

test("default export: no bearer token -> 401 with no-store header", async () => {
  const r = await handler(new Request(URL_, { method: "POST", body: JSON.stringify({ description: desc }) }), ctx);
  assert.equal(r.status, 401);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
});

test("default export: bad JSON / extra field / short description -> 400", async () => {
  assert.equal((await handler(req({ body: "{not json" }), ctx)).status, 400);
  assert.equal((await (await handler(req({ body: JSON.stringify({ description: desc, userId: "admin" }) }), ctx)).json()).error, "unexpected_field");
  assert.equal((await handler(req({ body: JSON.stringify({ description: "too short" }) }), ctx)).status, 400);
});

const fakes = (over = {}) => ({
  verifyUser: async (t) => (t === token ? { userId: "11111111-2222-3333-4444-555555555555" } : null),
  chargeQuota: async () => ({ ok: true, remainingUser: 2 }),
  startRun: async ({ userId }) => ({ runId: `run-${userId.slice(0, 4)}` }),
  ...over,
});

test("valid request with fakes -> 200 and runId", async () => {
  const r = await createHandler(fakes())(req(), ctx);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { runId: "run-1111", remainingToday: 2 });
});

test("invalid token (verifyUser null or throws) -> 401", async () => {
  assert.equal((await createHandler(fakes({ verifyUser: async () => null }))(req(), ctx)).status, 401);
  assert.equal((await createHandler(fakes({ verifyUser: async () => { throw new Error("jwks down"); } }))(req(), ctx)).status, 401);
});

test("quota exceeded -> 429 with scope", async () => {
  const r = await createHandler(fakes({ chargeQuota: async () => ({ ok: false, scope: "user_daily" }) }))(req(), ctx);
  assert.equal(r.status, 429);
  assert.equal((await r.json()).scope, "user_daily");
});

test("quota store error -> 503, run never started (fail closed)", async () => {
  let started = false;
  const r = await createHandler(fakes({ chargeQuota: async () => { throw new Error("blobs 500"); }, startRun: async () => { started = true; return { runId: "x" }; } }))(req(), ctx);
  assert.equal(r.status, 503);
  assert.equal(started, false);
});
