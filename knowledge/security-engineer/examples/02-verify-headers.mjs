// 02-verify-headers.mjs - checks 02-security-headers.toml in a real browser engine.
// What: parses the TOML, serves a tiny test site locally with the "/*" headers applied
// (simulating Netlify static headers), loads it in headless Chromium and records which
// resources CSP blocks. Needs smol-toml and playwright resolvable via NODE_PATH, e.g.
//   NODE_PATH=/path/to/scratch/node_modules node 02-verify-headers.mjs
// (packages are NOT added to the repo). Playwright's preinstalled Chromium is used.
// Verified: see the Verified line in 02-security-headers.toml (12 checks passed, 2026-12-11).
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import http from "node:http";
const require = createRequire(import.meta.url);
const { parse } = require("smol-toml");
const { chromium } = require("playwright");

const conf = parse(readFileSync(new URL("./02-security-headers.toml", import.meta.url), "utf8"));
const all = conf.headers.find((h) => h.for === "/*").values;
// Netlify collapses multi-line values into one header (line breaks dropped); emulate by
// collapsing whitespace. Either form is a valid CSP because each directive ends with ";".
const headers = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, String(v).replace(/\s+/g, " ").trim()]));
const rawCsp = headers["Content-Security-Policy"];
headers["Content-Security-Policy"] = rawCsp
  .replace("https://YOUR-PROJECT-REF.supabase.co", "http://supabase.localtest")
  .replace("wss://YOUR-PROJECT-REF.supabase.co", "wss://127.0.0.1:9");

const page = `<!doctype html><html><head><title>t</title><script src="/app.js"></script></head><body>
<script>window.inlineRan = true</script>
<button id="b" onclick="window.handlerRan = true">x</button>
<script src="http://other.localtest/evil.js"></script>
</body></html>`;
// A page WITHOUT our headers that tries to frame "/" (tests frame-ancestors on "/").
const hostPage = `<!doctype html><title>host</title><iframe src="/"></iframe>`;
const appJs = `window.sameOriginRan = true;
document.addEventListener("securitypolicyviolation", e => (window.violations ||= []).push(e.violatedDirective + " " + e.blockedURI));
window.fetchTo = async (u) => { try { await fetch(u); return "ok"; } catch { return "failed"; } };
window.wsTo = (u) => { try { new WebSocket(u); return "constructed"; } catch (e) { return "threw " + e.name; } };`;

const server = http.createServer((req, res) => {
  if (req.url === "/host") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end(hostPage); }
  const body = req.url === "/app.js" ? appJs : page;
  res.writeHead(200, { ...headers, "Content-Type": req.url === "/app.js" ? "text/javascript" : "text/html" });
  res.end(body);
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const ctx = await browser.newContext();
// No real network: answer every *.localtest request locally (CSP is checked before this).
await ctx.route(/localtest/, (route) => route.fulfill({ status: 200, body: "", headers: { "Access-Control-Allow-Origin": "*" } }));
// Websockets can't be routed without bypassing CSP (routeWebSocket patches window.WebSocket), so
// the allowed wss: origin points at a closed local port: CSP is checked first, then the connect
// fails locally. The unlisted wss: origin is blocked by CSP before any connection is made.
const p = await ctx.newPage();
const consoleCsp = [];
p.on("console", (m) => { if (/Content Security Policy/.test(m.text())) consoleCsp.push(m.text()); });
await p.goto(`http://127.0.0.1:${port}/`);
await p.click("#b");
await p.evaluate(() => Promise.all([fetchTo("http://other.localtest/x"), fetchTo("http://supabase.localtest/auth/v1/health")]));
await p.evaluate(() => [wsTo("wss://other.localtest/socket"), wsTo("wss://127.0.0.1:9/realtime/v1/websocket")]);
await p.waitForTimeout(300);
const r0 = await p.evaluate(() => ({ same: !!window.sameOriginRan, inline: !!window.inlineRan, handler: !!window.handlerRan, v: window.violations || [] }));
const fetchResults = await p.evaluate(() => Promise.all([fetchTo("http://other.localtest/y"), fetchTo("http://supabase.localtest/auth/v1/health")]));
const framePage = await ctx.newPage();
const frameMsgs = [];
framePage.on("console", (m) => frameMsgs.push(m.text()));
await framePage.goto(`http://127.0.0.1:${port}/host`);
await framePage.waitForTimeout(500);
const framedLoaded = await framePage.frames()[1]?.evaluate(() => !!window.sameOriginRan).catch(() => false);
await browser.close(); server.close();
const r = r0;

const v = r.v.join("\n");
const checks = [
  ["same-origin script runs", r.same === true],
  ["inline script blocked", r.inline === false],
  ["inline onclick handler blocked", r.handler === false],
  ["cross-origin script blocked", /other\.localtest\/evil\.js/.test(v)],
  ["framing by another page blocked (frame-ancestors 'none')", framedLoaded !== true && frameMsgs.some((m) => /frame-ancestors/.test(m))],
  ["fetch to unlisted origin blocked by connect-src", /connect-src[^\n]*other\.localtest/.test(v) && fetchResults[0] === "failed"],
  ["fetch to Supabase origin allowed by CSP", !/supabase\.localtest/.test(v) && fetchResults[1] === "ok"],
  ["websocket to unlisted origin blocked by connect-src", /connect-src[^\n]*wss:\/\/other\.localtest/.test(v)],
  ["websocket to Supabase origin allowed by CSP (wss:, D-18)", !/wss:\/\/127\.0\.0\.1:9/.test(v)],
  ["CSP lists both D-18 placeholders (https: and wss:)", /connect-src 'self' https:\/\/YOUR-PROJECT-REF\.supabase\.co wss:\/\/YOUR-PROJECT-REF\.supabase\.co;/.test(rawCsp)],
  ["nosniff present", headers["X-Content-Type-Options"] === "nosniff"],
  ["every CSP directive ends with ';'", /;$/.test(headers["Content-Security-Policy"])],
];
let failed = 0;
for (const [name, ok] of checks) { console.log(`${ok ? "PASS" : "FAIL"} ${name}`); if (!ok) failed++; }
console.log(`${checks.length - failed}/${checks.length} checks passed`);
if (failed) { console.log(v, consoleCsp, frameMsgs, fetchResults); process.exit(1); }
