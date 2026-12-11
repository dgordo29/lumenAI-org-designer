// 01-contents-single-file.mjs
//
// What it shows: reading one file with the GitHub Contents API, handling the
// base64 `content` (which GitHub wraps with newlines) and the blob `sha`, then
// building the body for `PUT /repos/{o}/{r}/contents/{path}` that would update it.
//
// Why it's good:
// - Rejects anything that isn't a plain file (directories, symlinks, submodules).
// - Decodes base64 safely and checks the returned `sha` against a locally computed
//   git blob hash (sha1("blob <len>\0" + bytes)), so we know we decoded exactly the
//   bytes GitHub has. That `sha` is what the PUT must send back for an update.
// - The PUT body pins `branch`, includes the required `sha`, and never invents an
//   author/committer (if you send one, both name and email are required or GitHub
//   returns 422).
// - In LumenAI this single-file path is only for reads and diffs. Multi-file
//   console commits use the Git Data API (example 02) so one approval = one commit.
//
// Run: node 01-contents-single-file.mjs
//   The GET is real: it shells out to the preconfigured `gh` CLI (gh handles auth and
//   the proxy). In production the same parse function runs on a `fetch` response
//   using `Authorization: Bearer ${process.env.GITHUB_TOKEN_CONSOLE}`.
//   The PUT is NOT sent: it would commit to `main`, which triggers a production deploy.
//
// Docs: https://docs.github.com/en/rest/repos/contents (API version 2026-03-10)

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

export const REPO = "dgordo29/lumenAI-org-designer";
export const API_VERSION = "2026-03-10";

/** Git blob SHA-1 of raw bytes, identical to `git hash-object`. */
export function gitBlobSha(bytes) {
  const header = Buffer.from(`blob ${bytes.length}\0`, "utf8");
  return createHash("sha1").update(Buffer.concat([header, bytes])).digest("hex");
}

/** Validate and decode a Contents API JSON response for a single file. */
export function parseContentsResponse(json, { maxBytes = 200 * 1024 } = {}) {
  if (Array.isArray(json)) throw new Error("path is a directory, not a file");
  if (json.type !== "file") throw new Error(`unsupported content type: ${json.type}`);
  if (json.encoding !== "base64") {
    // 1-100 MB files come back with encoding "none" and empty content.
    throw new Error(`unexpected encoding: ${json.encoding}`);
  }
  if (json.size > maxBytes) throw new Error(`file too large for console: ${json.size} bytes`);
  const bytes = Buffer.from(json.content.replace(/\s+/g, ""), "base64");
  if (bytes.length !== json.size) throw new Error("decoded length does not match size");
  const localSha = gitBlobSha(bytes);
  if (localSha !== json.sha) throw new Error("blob sha mismatch after decoding");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); // throws on non-UTF-8
  return { path: json.path, sha: json.sha, size: json.size, text };
}

/** Body for PUT /repos/{o}/{r}/contents/{path}. `sha` is required when updating. */
export function buildPutBody({ message, newText, sha, branch = "main" }) {
  if (!message) throw new Error("message is required");
  return {
    message,
    content: Buffer.from(newText, "utf8").toString("base64"),
    ...(sha ? { sha } : {}), // omit only when creating a new file
    branch,
  };
}

function ghGetContents(path) {
  const out = execFileSync(
    "gh",
    ["api", "-H", `X-GitHub-Api-Version: ${API_VERSION}`, `repos/${REPO}/contents/${path}`],
    { encoding: "utf8" },
  );
  return JSON.parse(out);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const raw = ghGetContents("CLAUDE.md");
  console.log("GET response fields:", {
    type: raw.type, encoding: raw.encoding, size: raw.size, sha: raw.sha,
    contentHasNewlines: raw.content.includes("\n"),
  });

  const file = parseContentsResponse(raw);
  console.log("decoded OK, local git blob sha matches:", file.sha);
  console.log("first line:", JSON.stringify(file.text.split("\n")[0]));

  const newText = file.text + "\n<!-- example edit, never sent -->\n";
  const putBody = buildPutBody({ message: "docs: example single-file update", newText, sha: file.sha });
  assert.equal(putBody.sha, file.sha);
  assert.equal(Buffer.from(putBody.content, "base64").toString("utf8"), newText);

  console.log("PUT /repos/%s/contents/CLAUDE.md body (NOT SENT):", REPO);
  console.log(JSON.stringify({ ...putBody, content: putBody.content.slice(0, 40) + "..." }, null, 2));
  console.log("Expected on send: 200 (updated). A stale sha or a concurrent write gives 409/422:");
  console.log("re-GET, show the human the new diff, and ask again. Never retry blindly.");
}

// Verified: `node 01-contents-single-file.mjs`, 2026-12-11. Real GET via gh api returned
//   type=file, encoding=base64, size=4886, sha=fa77454923facc6f1779b0250bb234c02a9c9bae,
//   content wrapped with newlines; local git blob sha matched (also equals
//   `git hash-object CLAUDE.md`). PUT body built and asserted.
// Not run: the PUT itself. It would commit to `main` and trigger a production deploy,
//   and no write token is available in this environment.
