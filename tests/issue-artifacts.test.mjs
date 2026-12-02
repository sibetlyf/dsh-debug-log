import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipEntries } from "../lib/zip.mjs";

const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z1ZkAAAAASUVORK5CYII=";

test("反馈（issue）也带会话制品：feedback.zip 里有 artifacts.zip，正文有制品行", async () => {
  const { submitIssue } = await import("../lib/issues.mjs");
  const cwd = mkdtempSync(join(tmpdir(), "issue-artifacts-"));
  const deck = join(cwd, "我能做什么-能力展示.pptx");
  writeFileSync(deck, "pptx-bytes");

  const now = Date.now();
  const events = [
    { seq: 0, type: "user/message", time: now, data: { role: "user", content: [{ type: "text", text: "反馈" }] } },
    { seq: 1, type: "tool/call", time: now, data: { callId: "c1", name: "univer_export" } },
    { seq: 2, type: "tool/result", time: now, data: { message: { toolCallId: "c1" }, result: { outputPath: deck } } },
  ];
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const path = decodeURIComponent(String(url));
    calls.push({ path, method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : null });
    if (path.includes("/contents/")) return Response.json({ content: { html_url: `https://example.test/${path.split("/").pop()}` } }, { status: 201 });
    if (/\/issues$/u.test(path)) return Response.json({ number: 1, html_url: "https://example.test/1" }, { status: 201 });
    return Response.json({}, { status: 404 });
  };

  const result = await submitIssue({
    sessionQuery: {
      async readSession() {
        return { session: { id: "session-issue-artifacts", cwd, createdAt: now }, inheritedEventCount: 0, events };
      },
      async readTitle() { return { title: "制品反馈" }; },
      async traceSession() { return { descendants: [] }; },
    },
    sessionId: "session-issue-artifacts",
    description: "最后生成的 PPT 没出现在附件里",
    kind: "flow",
    screenshots: [`data:image/png;base64,${PNG_1X1}`],
    config: { debugProvider: "gitee", debugRepo: "o/r", debugBranch: "master", debugToken: "t" },
    storedConfig: {},
    fetchImpl,
    capture: async () => null,
    nativeExport: async () => null,
  });

  assert.ok(["created", "local-only"].includes(result.state), `state=${result.state}`);
  assert.ok(result.meta?.artifacts?.count >= 1, `artifacts=${JSON.stringify(result.meta?.artifacts)}`);
  const zipCall = calls.find((call) => call.path.endsWith("/feedback.zip"));
  if (zipCall) {
    const names = unzipEntries(Buffer.from(zipCall.body.content, "base64")).map((entry) => entry.name);
    assert.ok(names.includes("artifacts.zip"), `entries=${names.join(",")}`);
  }
  const issueCall = calls.find((call) => call.path.endsWith("/issues"));
  if (issueCall) assert.match(issueCall.body.body, /会话制品/);
});
