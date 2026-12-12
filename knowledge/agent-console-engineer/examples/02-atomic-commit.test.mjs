// 02-atomic-commit.test.mjs
//
// Tests for 02-atomic-commit.mjs with node:test and a mocked fetch.
// What is mocked: every GitHub response. Shapes follow the docs' example responses
// (ref -> object.sha, commit -> tree.sha, blob/tree/commit -> sha, contents -> sha),
// with SHAs taken from the GitHub docs examples.
// Run: node --test 02-atomic-commit.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkPath, validateProposal, commitAtomically, PolicyError, StaleError, LIMITS,
} from "./02-atomic-commit.mjs";

const REPO = "dgordo29/lumenAI-org-designer";
const HEAD = "aa218f56b14c9653891f9e74264a383fa43fefbd";
const BASE_TREE = "691272480426f78a0138979dd3ce63b77f706feb";
const NEW_TREE = "cd8274d15fa3ae2ab983129fb037999f264ba9a7";
const NEW_COMMIT = "7638417db6d59f3c431d3e1f261cc637155684cd";
const SHA_INDEX = "3d21ec53a331a6f037a91c368710b99387d012c1";
const SHA_OLD_DOC = "95b966ae1c166bd92f8ae7d1c313e738c731dfc3";

/** Mock fetch: routes "METHOD /path" to responses and records every call. */
function mockGitHub({ contents = {}, patchStatus = 200 } = {}) {
  const calls = [];
  let blobN = 0;
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    const key = `${init.method} ${u.pathname}`;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ key, search: u.search, headers: init.headers, body });
    const p = `/repos/${REPO}`;
    if (key === `GET ${p}/git/ref/heads/main`) return json(200, { ref: "refs/heads/main", object: { type: "commit", sha: HEAD } });
    if (key === `GET ${p}/git/commits/${HEAD}`) return json(200, { sha: HEAD, tree: { sha: BASE_TREE } });
    if (key.startsWith(`GET ${p}/contents/`)) {
      const path = decodeURIComponent(u.pathname.slice(`${p}/contents/`.length));
      return path in contents ? json(200, { type: "file", path, sha: contents[path] }) : json(404, { message: "Not Found" });
    }
    if (key === `POST ${p}/git/blobs`) return json(201, { sha: `b10b${String(++blobN).padStart(36, "0")}` });
    if (key === `POST ${p}/git/trees`) return json(201, { sha: NEW_TREE });
    if (key === `POST ${p}/git/commits`) return json(201, { sha: NEW_COMMIT, tree: { sha: NEW_TREE } });
    if (key === `PATCH ${p}/git/refs/heads/main`) {
      return patchStatus === 200 ? json(200, { object: { sha: NEW_COMMIT } }) : json(patchStatus, { message: "Update is not a fast forward" });
    }
    return json(500, { message: `unexpected ${key}` });
  };
  return { fetchImpl, calls };
}

const proposal = {
  title: "Clarify sample banner copy",
  files: [
    { path: "site/index.html", action: "update", content: "<!doctype html><p>Sample report for a hypothetical company.</p>\n" },
    { path: "docs/console-notes.md", action: "create", content: "# Notes\n" },
    { path: "docs/old.md", action: "delete", content: "" },
  ],
};
const baseBlobShas = { "site/index.html": SHA_INDEX, "docs/console-notes.md": null, "docs/old.md": SHA_OLD_DOC };

test("allow-list accepts the six allowed roots", () => {
  for (const p of ["site/index.html", "src/ui/report-view.ts", "docs/05-agent-console.md",
    ".claude/agents/agent-console-engineer.md", ".claude/skills/ux-writing/SKILL.md", "crew/org-designer.md"]) {
    assert.equal(checkPath(p).ok, true, p);
  }
});

test("D-31/D-32: enforcing code, console UI, PWA control files and tool configs are denied", () => {
  const cases = { "src/lib/economics.ts": "enforcing code", "src/lib/schemas/step2.ts": "enforcing code",
    "site/console/app.js": "site/console/**", "site/sw.js": "pwa control file", "site/manifest.webmanifest": "pwa control file",
    "site/vite.config.ts": "tool config", "tsconfig.json": "tool config", "src/.babelrc.json": "tool config" };
  for (const [p, rule] of Object.entries(cases)) assert.equal(checkPath(p).reason, `deny-list: ${rule}`, p);
});

test("hard deny-list wins over the allow-list, case-insensitively", () => {
  const denied = {
    "netlify.toml": "netlify config", "netlify/functions/console-approve.mts": "netlify/**",
    "scripts/build-agents-manifest.mjs": "scripts/**", ".github/workflows/refresh-wages.yml": ".github/**",
    "package.json": "package.json", "site/package.json": "package.json", "pnpm-lock.yaml": "lockfile",
    ".claude/settings.json": ".claude/settings*", ".claude/settings.local.json": ".claude/settings*",
    ".claude/hooks/pre.sh": ".claude/hooks/**", "site/_headers": "netlify config", "site/_HEADERS": "netlify config",
    "site/_redirects": "netlify config", ".netlify/state.json": "netlify config",
    ".env": "env file", "site/.env.local": "env file", "site/.ENV.production": "env file",
    "site/cert.pem": "key/cert file", "src/certs/server.pem": "key/cert file", "src/keys/id_ed25519": "key/cert file",
    "site/.npmrc": "token/credential file", "crew/token.json": "token/credential file",
    "docs/secrets.yaml": "token/credential file", "site/deploy.token": "token/credential file",
    "Netlify.TOML": "netlify config",
  };
  for (const [p, rule] of Object.entries(denied)) {
    const r = checkPath(p);
    assert.equal(r.ok, false, p);
    assert.equal(r.reason, `deny-list: ${rule}`, p);
  }
});

test("path tricks are rejected before any policy match", () => {
  assert.match(checkPath("docs/../netlify.toml").reason, /segment/);
  assert.match(checkPath("/site/index.html").reason, /absolute/);
  assert.match(checkPath("site\\index.html").reason, /backslash/);
  assert.match(checkPath("site/a\u0000.md").reason, /control/);
  assert.match(checkPath("site//index.html").reason, /segment/);
  assert.match(checkPath("README.md").reason, /allow-list/);
  assert.match(checkPath("site/run.sh").reason, /extension/);
  // NFC: a decomposed "é" is normalized before comparison and stays inside site/.
  assert.equal(checkPath("site/café.md").path, "site/café.md");
});

test("D-22: names containing token/secret/credential as words stay editable", () => {
  // The old doc 05 word rule /secret|credential|token/i blocked these real skill files.
  // D-22 replaced it with secret-file path/name rules, so both must be allowed.
  assert.deepEqual(checkPath(".claude/skills/design-tokens/SKILL.md"), { ok: true, path: ".claude/skills/design-tokens/SKILL.md" });
  assert.deepEqual(checkPath(".claude/skills/secrets-least-privilege/SKILL.md"), { ok: true, path: ".claude/skills/secrets-least-privilege/SKILL.md" });
  assert.equal(checkPath("docs/api-token.md").ok, true);
});

test("count, size, duplicate, NUL and import rules", () => {
  const many = Array.from({ length: LIMITS.maxFiles + 1 }, (_, i) => ({ path: `docs/f${i}.md`, action: "create", content: "x" }));
  assert.match(validateProposal({ files: many }).reasons.join(), /too many files/);
  const big = "a".repeat(LIMITS.maxFileBytes + 1);
  assert.match(validateProposal({ files: [{ path: "docs/big.md", action: "create", content: big }] }).reasons.join(), /file too large/);
  const six = Array.from({ length: 6 }, (_, i) => ({ path: `docs/p${i}.md`, action: "create", content: "a".repeat(190 * 1024) }));
  assert.match(validateProposal({ files: six }).reasons.join(), /total too large/);
  assert.match(validateProposal({ files: [
    { path: "docs/a.md", action: "create", content: "1" }, { path: "docs/A.md", action: "create", content: "2" },
  ] }).reasons.join(), /duplicate/);
  assert.match(validateProposal({ files: [{ path: "docs/n.md", action: "create", content: "a\u0000b" }] }).reasons.join(), /NUL/);
  assert.match(validateProposal({ files: [{ path: "src/x.ts", action: "create", content: 'import { s } from "../netlify/functions/_lib/auth.ts";' }] }).reasons.join(), /netlify\/functions/);
  assert.match(validateProposal({ files: [{ path: "docs/u.md", action: "create", content: "bad \ud800 surrogate" }] }).reasons.join(), /UTF-8/);
});

test("happy path: exact call order, one commit, force:false", async () => {
  const gh = mockGitHub({ contents: { "site/index.html": SHA_INDEX, "docs/old.md": SHA_OLD_DOC } });
  const sha = await commitAtomically({ fetchImpl: gh.fetchImpl, token: "test-token", repo: REPO, proposal, baseBlobShas, message: "console: Clarify sample banner copy" });
  assert.equal(sha, NEW_COMMIT);
  const p = `/repos/${REPO}`;
  assert.deepEqual(gh.calls.map((c) => c.key), [
    `GET ${p}/git/ref/heads/main`,
    `GET ${p}/git/commits/${HEAD}`,
    `GET ${p}/contents/site/index.html`,
    `GET ${p}/contents/docs/console-notes.md`,
    `GET ${p}/contents/docs/old.md`,
    `POST ${p}/git/blobs`,
    `POST ${p}/git/blobs`,
    `POST ${p}/git/trees`,
    `POST ${p}/git/commits`,
    `PATCH ${p}/git/refs/heads/main`,
  ]);
  assert.ok(gh.calls.filter((c) => c.key.includes("/contents/")).every((c) => c.search === `?ref=${HEAD}`));
});

test("request bodies: base64 blobs, base_tree, pinned mode, delete=sha:null, parents=[head]", async () => {
  const gh = mockGitHub({ contents: { "site/index.html": SHA_INDEX, "docs/old.md": SHA_OLD_DOC } });
  await commitAtomically({ fetchImpl: gh.fetchImpl, token: "test-token", repo: REPO, proposal, baseBlobShas, message: "m" });
  const blob = gh.calls.find((c) => c.key.endsWith("/git/blobs")).body;
  assert.equal(blob.encoding, "base64");
  assert.equal(Buffer.from(blob.content, "base64").toString("utf8"), proposal.files[0].content);
  const tree = gh.calls.find((c) => c.key.endsWith("/git/trees")).body;
  assert.equal(tree.base_tree, BASE_TREE);
  assert.ok(tree.tree.every((e) => e.mode === "100644" && e.type === "blob"));
  assert.deepEqual(tree.tree.find((e) => e.path === "docs/old.md"), { path: "docs/old.md", mode: "100644", type: "blob", sha: null });
  assert.ok(tree.tree.every((e) => !("content" in e && "sha" in e)), "never both sha and content");
  const commit = gh.calls.find((c) => c.key.endsWith("/git/commits") && c.key.startsWith("POST")).body;
  assert.deepEqual(commit.parents, [HEAD]);
  assert.equal(commit.tree, NEW_TREE);
  assert.deepEqual(gh.calls.at(-1).body, { sha: NEW_COMMIT, force: false });
});

test("headers: bearer token, JSON accept, pinned API version", async () => {
  const gh = mockGitHub({ contents: { "site/index.html": SHA_INDEX, "docs/old.md": SHA_OLD_DOC } });
  await commitAtomically({ fetchImpl: gh.fetchImpl, token: "test-token", repo: REPO, proposal, baseBlobShas, message: "m" });
  for (const c of gh.calls) {
    assert.equal(c.headers.Authorization, "Bearer test-token");
    assert.equal(c.headers.Accept, "application/vnd.github+json");
    assert.equal(c.headers["X-GitHub-Api-Version"], "2026-03-10");
  }
});

test("denied path: rejected before any network call", async () => {
  const gh = mockGitHub();
  const bad = { files: [{ path: "netlify/functions/console-approve.mts", action: "update", content: "x" }] };
  await assert.rejects(commitAtomically({ fetchImpl: gh.fetchImpl, token: "t", repo: REPO, proposal: bad, baseBlobShas: {}, message: "m" }), PolicyError);
  assert.equal(gh.calls.length, 0);
});

test("stale base: file changed since review -> StaleError and no writes", async () => {
  const gh = mockGitHub({ contents: { "site/index.html": "0000000000000000000000000000000000000000", "docs/old.md": SHA_OLD_DOC } });
  await assert.rejects(commitAtomically({ fetchImpl: gh.fetchImpl, token: "t", repo: REPO, proposal, baseBlobShas, message: "m" }), StaleError);
  assert.equal(gh.calls.filter((c) => c.key.startsWith("POST") || c.key.startsWith("PATCH")).length, 0);
});

test("non-fast-forward PATCH (422) -> StaleError, no retry, no force", async () => {
  const gh = mockGitHub({ contents: { "site/index.html": SHA_INDEX, "docs/old.md": SHA_OLD_DOC }, patchStatus: 422 });
  await assert.rejects(commitAtomically({ fetchImpl: gh.fetchImpl, token: "t", repo: REPO, proposal, baseBlobShas, message: "m" }), StaleError);
  const patches = gh.calls.filter((c) => c.key.startsWith("PATCH"));
  assert.equal(patches.length, 1);
  assert.equal(patches[0].body.force, false);
});

test("missing token fails closed", async () => {
  await assert.rejects(commitAtomically({ fetchImpl: async () => { throw new Error("no"); }, token: "", repo: REPO, proposal, baseBlobShas, message: "m" }), /GITHUB_TOKEN/);
});
