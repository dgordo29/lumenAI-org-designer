// 01-diagnostic-start.mjs - Netlify Functions v2 sync function for POST /api/diagnostic/start.
//
// What: the default export is a v2 handler (Request, Context) => Response; `config` gives it a
// custom path, restricts the method, and adds one of the two Free-plan rate-limit rules (D-13).
// Why this shape: it can be unit-tested in plain Node 22 by importing the default export and
// calling it with `new Request(...)` - no Netlify CLI needed.
//
// Order of checks (cheap and fail-closed first): method -> body size -> bearer token present
// -> JSON shape -> verify Supabase JWT (D-07) -> charge quota (D-11) -> start run.
// Real dependencies (supabase-js getClaims, @netlify/blobs) are loaded lazily inside
// realDeps(), so the early rejections run without any package installed.
// In the repo this would be netlify/functions/diagnostic-start.mts (TypeScript).
//
// Verified: node --test 01-diagnostic-start.test.mjs -> 9 passed, 0 failed (Node v22.23.5),
//   2026-12-11. The 405/413/401/400 paths ran through the real default export; the 200/429/
//   401-bad-token paths used createHandler() with fake verifyUser/chargeQuota/startRun.
// Not run: realDeps() (real Supabase getClaims and Netlify Blobs) - no Supabase project,
//   Netlify site or credentials in this environment; netlify.toml rate-limit enforcement
//   only happens on Netlify (check the deploy log's post-processing stage).

export const config = {
  path: "/api/diagnostic/start",
  method: "POST",
  // Free plan: max 2 rules per project, aggregation per IP+domain only, windowSize <= 180 s.
  rateLimit: { windowLimit: 5, windowSize: 180, aggregateBy: ["ip", "domain"] },
};

const MAX_BODY_BYTES = 16 * 1024;
const API_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",            // static [[headers]] do not apply to functions
  "X-Content-Type-Options": "nosniff",
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: API_HEADERS });

export function createHandler(deps) {
  return async function handler(req, context) {
    if (req.method !== "POST") return new Response(null, { status: 405, headers: { ...API_HEADERS, Allow: "POST" } });

    const declared = Number(req.headers.get("content-length") ?? "0");
    if (declared > MAX_BODY_BYTES) return json({ error: "body_too_large" }, 413);
    const raw = await req.text();                    // re-check: content-length can lie or be absent
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return json({ error: "body_too_large" }, 413);

    const m = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(req.headers.get("authorization") ?? "");
    if (!m) return json({ error: "unauthorized" }, 401);

    let body;
    try { body = JSON.parse(raw); } catch { return json({ error: "invalid_json" }, 400); }
    const description = typeof body?.description === "string" ? body.description.normalize("NFC").trim() : "";
    const keys = body && typeof body === "object" ? Object.keys(body) : [];
    if (keys.some((k) => k !== "description" && k !== "zip")) return json({ error: "unexpected_field" }, 400);
    if (description.length < 40 || description.length > 4000) return json({ error: "description_length" }, 400);
    if (body.zip !== undefined && !/^\d{5}$/.test(String(body.zip))) return json({ error: "invalid_zip" }, 400);

    let user;
    try { user = await deps.verifyUser(m[1]); } catch { user = null; }   // fail closed
    if (!user?.userId) return json({ error: "unauthorized" }, 401);

    let charge;
    try { charge = await deps.chargeQuota(user.userId); }
    catch { return json({ error: "quota_unavailable" }, 503); }         // fail closed, never allow on error
    if (!charge.ok) return json({ error: "quota_exceeded", scope: charge.scope }, 429);

    const run = await deps.startRun({ userId: user.userId, description, zip: body.zip, requestId: context?.requestId });
    return json({ runId: run.runId, remainingToday: charge.remainingUser }, 200);
  };
}

async function realDeps() {
  const { createClient } = await import("@supabase/supabase-js");
  const { getStore } = await import("@netlify/blobs");
  const { chargeQuota } = await import("./02-daily-quota.mjs");
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } });
  const store = getStore({ name: "quota", consistency: "strong" });
  return {
    async verifyUser(token) {
      const { data, error } = await supabase.auth.getClaims(token);
      return error || !data?.claims?.sub ? null : { userId: data.claims.sub };
    },
    chargeQuota: (userId) => chargeQuota(store, userId),
    async startRun() { throw new Error("not implemented in this example"); },
  };
}

let realHandler;
export default async (req, context) => {
  // Early rejections need no dependencies; build real deps only when a request gets that far.
  const cheap = await createHandler({
    verifyUser: async () => { throw new Error("__needs_real_deps__"); },
    chargeQuota: async () => { throw new Error("unreachable"); },
    startRun: async () => { throw new Error("unreachable"); },
  })(req.clone(), context);
  if (cheap.status !== 401 || !req.headers.get("authorization")?.startsWith("Bearer ")) return cheap;
  const b = await cheap.clone().json().catch(() => ({}));
  if (b.error !== "unauthorized") return cheap;
  realHandler ??= createHandler(await realDeps());
  return realHandler(req, context);
};
