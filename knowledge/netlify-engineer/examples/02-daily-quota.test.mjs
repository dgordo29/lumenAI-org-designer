// Tests for 02-daily-quota.mjs using an in-memory fake of the Netlify Blobs store API.
// The fake follows the documented contract (docs.netlify.com/build/data-and-storage/netlify-blobs/):
//   setJSON(key, value, { onlyIfNew, onlyIfMatch }) -> { modified: true, etag } | { modified: false }
//   getWithMetadata(key, { type: "json" }) -> { data, etag, metadata } | null
// It yields to the event loop between read and write so concurrent calls really interleave.
// Verified: node --test 02-daily-quota.test.mjs -> 8 passed, 0 failed, 2026-12-11
import { test } from "node:test";
import assert from "node:assert/strict";
import { chargeQuota, easternDate, quotaKeys } from "./02-daily-quota.mjs";

class FakeBlobStore {
  #m = new Map(); #n = 0; failNext = false;
  async #tick() { await new Promise((r) => setImmediate(r)); }
  async getWithMetadata(key, { type } = {}) {
    await this.#tick();
    if (this.failNext) { this.failNext = false; throw new Error("blobs 500"); }
    const e = this.#m.get(key);
    if (!e) return null;
    return { data: type === "json" ? JSON.parse(e.body) : e.body, etag: e.etag, metadata: e.metadata };
  }
  async setJSON(key, value, { onlyIfNew, onlyIfMatch, metadata = {} } = {}) {
    await this.#tick();
    const e = this.#m.get(key);
    if (onlyIfNew && e) return { modified: false };
    if (onlyIfMatch !== undefined && (!e || e.etag !== onlyIfMatch)) return { modified: false };
    const etag = `"${++this.#n}"`;
    this.#m.set(key, { body: JSON.stringify(value), etag, metadata });
    return { modified: true, etag };
  }
  count(key) { const e = this.#m.get(key); return e ? JSON.parse(e.body).count : 0; }
}

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const T = new Date("2026-12-11T15:00:00Z");

test("fake store honours onlyIfNew / onlyIfMatch like the docs describe", async () => {
  const s = new FakeBlobStore();
  const a = await s.setJSON("k", { count: 1 }, { onlyIfNew: true });
  assert.equal(a.modified, true); assert.ok(a.etag);
  assert.deepEqual(await s.setJSON("k", { count: 9 }, { onlyIfNew: true }), { modified: false });
  assert.deepEqual(await s.setJSON("k", { count: 9 }, { onlyIfMatch: '"stale"' }), { modified: false });
  assert.equal((await s.setJSON("k", { count: 2 }, { onlyIfMatch: a.etag })).modified, true);
  assert.equal(await s.getWithMetadata("missing"), null);
});

test("Eastern date: 03:30 UTC is still the previous day in New York", () => {
  assert.equal(easternDate(new Date("2026-12-12T03:30:00Z")).day, "2026-12-11"); // EST, UTC-5
  assert.equal(easternDate(new Date("2026-12-12T05:00:00Z")).day, "2026-12-12");
  assert.equal(easternDate(new Date("2026-07-01T03:59:00Z")).day, "2026-06-30"); // EDT, UTC-4
  assert.equal(easternDate(new Date("2026-07-01T04:00:00Z")).month, "2026-07");
});

test("keys follow D-11 and reject non-UUID user ids", () => {
  assert.deepEqual(quotaKeys(U1, T), { user: `quota/${U1}/2026-12-11`, globalDay: "quota/_global/2026-12-11", globalMonth: "quota/_global/2026-12" });
  assert.throws(() => quotaKeys("../_global/2026-12-11", T));
});

test("user gets 3 runs per Eastern day, then user_daily", async () => {
  const s = new FakeBlobStore();
  for (let i = 0; i < 3; i++) assert.equal((await chargeQuota(s, U1, T)).ok, true);
  assert.deepEqual(await chargeQuota(s, U1, T), { ok: false, scope: "user_daily" });
  assert.equal((await chargeQuota(s, U1, new Date("2026-12-12T05:01:00Z"))).ok, true); // next Eastern day
});

test("10 concurrent charges for one user -> exactly 3 succeed, counters consistent", async () => {
  const s = new FakeBlobStore();
  const results = await Promise.all(Array.from({ length: 10 }, () => chargeQuota(s, U1, T)));
  assert.equal(results.filter((r) => r.ok).length, 3);
  assert.equal(s.count(`quota/${U1}/2026-12-11`), 3);
  assert.equal(s.count("quota/_global/2026-12-11"), 3);
});

test("global daily cap rolls back the user increment", async () => {
  const s = new FakeBlobStore();
  const limits = { userDaily: 3, globalDaily: 1, monthly: 600 };
  assert.equal((await chargeQuota(s, U1, T, limits)).ok, true);
  assert.deepEqual(await chargeQuota(s, U2, T, limits), { ok: false, scope: "global_daily" });
  assert.equal(s.count(`quota/${U2}/2026-12-11`), 0);
});

test("monthly cap rolls back both daily increments", async () => {
  const s = new FakeBlobStore();
  const limits = { userDaily: 3, globalDaily: 30, monthly: 1 };
  assert.equal((await chargeQuota(s, U1, T, limits)).ok, true);
  assert.deepEqual(await chargeQuota(s, U2, T, limits), { ok: false, scope: "monthly" });
  assert.equal(s.count(`quota/${U2}/2026-12-11`), 0);
  assert.equal(s.count("quota/_global/2026-12-11"), 1);
});

test("store error propagates (caller fails closed)", async () => {
  const s = new FakeBlobStore();
  s.failNext = true;
  await assert.rejects(chargeQuota(s, U1, T), /blobs 500/);
});
