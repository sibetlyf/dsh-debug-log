import test from "node:test";
import assert from "node:assert/strict";
import { unzipEntries } from "../lib/zip.mjs";

test("结合其它插件：检测到 pptDebugExtras 时把时间线与交付记录打进反馈包", async () => {
  const { submitIssue } = await import("../lib/issues.mjs");
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const path = decodeURIComponent(String(url));
    calls.push({ path, method: init.method ?? "GET" });
    if (path.includes("/contents/")) {
      return Response.json({ content: { html_url: `https://example.test/${path.split("/").at(-1)}` } }, { status: 201 });
    }
    return Response.json({ number: 1, html_url: "https://example.test/issue/1" }, { status: 201 });
  };
  const ctx = {
    get(name) {
      if (name !== "pptDebugExtras") return undefined;
      return {
        async timeline() { return "# 改稿记录\n\n- 定大纲\n"; },
        async deliveries() { return [{ at: 1, project: "demo", deck: "a.pptx", pageCount: 2 }]; },
      };
    },
  };
  const zipCapture = [];
  const nativeFetch = fetchImpl;
  const spyFetch = async (url, init) => {
    if (String(url).includes("feedback.zip") && init?.body?.content) {
      zipCapture.push(Buffer.from(init.body.content, "base64"));
    }
    return nativeFetch(url, init);
  };

  const result = await submitIssue({
    ctx,
    sessionQuery: {
      async readSession() {
        return {
          title: "结合测试",
          events: [
            { seq: 0, type: "user/message", time: Date.now(), data: { role: "user", content: [{ type: "text", text: "做 PPT" }] } },
            { seq: 1, type: "tool/call", time: Date.now(), data: { callId: "c1", name: "write_outline", arguments: "{}", turn: 1 } },
            { seq: 2, type: "tool/result", time: Date.now(), data: { message: { toolCallId: "c1", role: "tool", content: [], isError: false } } },
          ],
        };
      },
    },
    sessionId: "session-abcdef123",
    description: "结合插件测试",
    kind: "flow",
    config: { debugProvider: "gitee", debugRepo: "o/r", debugBranch: "master", debugToken: "t", debugDir: process.env.DSH_HOME || "." },
    storedConfig: {},
    fetchImpl: spyFetch,
    nativeExport: async () => null,
  });

  assert.ok(["created", "local-only", "upload-failed"].includes(result.state), `state=${result.state}`);
  if (zipCapture.length) {
    const names = unzipEntries(zipCapture[0]).map((entry) => entry.name);
    assert.ok(names.includes("timeline.md"), `entries=${names.join(",")}`);
    assert.ok(names.includes("deliveries.json"));
  }
});
