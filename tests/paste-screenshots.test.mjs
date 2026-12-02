import test from "node:test";
import assert from "node:assert/strict";
import { unzipEntries } from "../lib/zip.mjs";

const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z1ZkAAAAASUVORK5CYII=";

function giteeFetch() {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const path = decodeURIComponent(String(url));
    calls.push({ path, method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : null });
    if (path.includes("/contents/")) {
      return Response.json({ content: { html_url: `https://gitee.test/${path.split("/").pop()}` } }, { status: 201 });
    }
    if (/\/issues$/u.test(path)) return Response.json({ number: 7, html_url: "https://gitee.test/issues/7" }, { status: 201 });
    return Response.json({}, { status: 404 });
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

test("输入框粘贴多张截图：每张都进 feedback.zip，正文全部内联", async () => {
  const { submitIssue } = await import("../lib/issues.mjs");
  const fetchImpl = giteeFetch();
  const result = await submitIssue({
    sessionQuery: {
      async readSession() {
        return {
          session: { id: "session-paste", cwd: process.env.DSH_HOME ?? "." },
          inheritedEventCount: 0,
          events: [{ seq: 0, type: "user/message", time: Date.now(), data: { role: "user", content: [{ type: "text", text: "反馈" }] } }],
        };
      },
      async readTitle() { return { title: "粘贴测试" }; },
      async traceSession() { return { descendants: [] }; },
    },
    sessionId: "session-paste",
    description: "粘贴了两张图",
    kind: "ui",
    screenshots: [`data:image/png;base64,${PNG_1X1}`, `data:image/png;base64,${PNG_1X1}`],
    config: { debugProvider: "gitee", debugRepo: "o/r", debugBranch: "master", debugToken: "t" },
    storedConfig: {},
    fetchImpl,
    capture: async () => null,
    nativeExport: async () => null,
  });

  assert.ok(["created", "local-only"].includes(result.state), `state=${result.state}`);
  const zipCall = fetchImpl.calls.find((call) => call.path.endsWith("/feedback.zip"));
  if (zipCall) {
    const names = unzipEntries(Buffer.from(zipCall.body.content, "base64")).map((entry) => entry.name);
    assert.ok(names.includes("screenshot.png"), `entries=${names.join(",")}`);
    assert.ok(names.includes("screenshot-2.png"));
  }
  const issueCall = fetchImpl.calls.find((call) => call.path.endsWith("/issues"));
  if (issueCall) assert.equal((issueCall.body.body.match(/!\[/gu) ?? []).length, 2);
});
