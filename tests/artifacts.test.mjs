import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipEntries } from "../lib/zip.mjs";
import { collectArtifacts } from "../lib/artifacts.mjs";
import { uploadSessionDebug } from "../lib/debug-upload.mjs";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z1ZkAAAAASUVORK5CYII=", "base64");

function sessionQuery(cwd) {
  return {
    async readSession() {
      return {
        session: { id: "session-artifacts", cwd },
        inheritedEventCount: 0,
        events: [
          { seq: 0, type: "user/message", time: Date.now(), data: { role: "user", content: [{ type: "text", text: "做 PPT" }] } },
        ],
      };
    },
    async readTitle() { return { title: "制品会话" }; },
    async traceSession() { return { descendants: [] }; },
  };
}

test("collectArtifacts：找到 pptx 与图片，跳过隐藏目录", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "ppt-artifacts-"));
  mkdirSync(join(cwd, "exports"));
  mkdirSync(join(cwd, "assets", "images"), { recursive: true });
  mkdirSync(join(cwd, ".git"), { recursive: true });
  writeFileSync(join(cwd, "exports", "deck.pptx"), "pptx-bytes");
  writeFileSync(join(cwd, "assets", "images", "p1.png"), PNG);
  writeFileSync(join(cwd, ".git", "hidden.png"), PNG);
  writeFileSync(join(cwd, "notes.md"), "not an artifact");

  const found = await collectArtifacts({ cwd });
  const names = found.map((file) => file.name);
  assert.ok(names.includes("exports/deck.pptx"), `names=${names.join(",")}`);
  assert.ok(names.includes("assets/images/p1.png"));
  assert.ok(!names.includes(".git/hidden.png"));
  assert.ok(!names.includes("notes.md"));
});

test("上传日志时把制品打成一个 artifacts.zip 一起上传", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "ppt-artifacts-up-"));
  mkdirSync(join(cwd, "assets", "images"), { recursive: true });
  writeFileSync(join(cwd, "deck.pptx"), "pptx-bytes");
  writeFileSync(join(cwd, "assets", "images", "p1.png"), PNG);

  const uploaded = [];
  const fetchImpl = async (url, init = {}) => {
    const path = decodeURIComponent(String(url));
    if (init.method === "PUT" || init.method === "POST") {
      const body = JSON.parse(init.body ?? "{}");
      uploaded.push({ path, content: body.content });
      return Response.json({ content: { html_url: `https://example.test/${path}` } }, { status: 201 });
    }
    return Response.json({}, { status: 404 });
  };

  const result = await uploadSessionDebug({
    sessionQuery: sessionQuery(cwd),
    sessionId: "session-artifacts",
    config: { debugProvider: "gitee", debugRepo: "o/r", debugBranch: "master", debugToken: "t", debugDir: mkdtempSync(join(tmpdir(), "ppt-artifacts-dir-")) },
    storedConfig: {},
    fetchImpl,
  });

  assert.equal(result.cloud.state, "uploaded");
  assert.ok(result.artifacts?.count >= 2, `artifacts=${JSON.stringify(result.artifacts)}`);
  const zipUpload = uploaded.find((item) => item.path.endsWith("/artifacts.zip"));
  assert.ok(zipUpload, `上传项=${uploaded.map((i) => i.path).join(",")}`);
  const names = unzipEntries(Buffer.from(zipUpload.content, "base64")).map((entry) => entry.name);
  assert.ok(names.includes("deck.pptx"), `entries=${names.join(",")}`);
  assert.ok(names.includes("assets/images/p1.png"));
  assert.ok(names.includes("artifacts.json"));
  assert.ok(existsSync(join(result.local.dir, "artifacts.zip")));
});
