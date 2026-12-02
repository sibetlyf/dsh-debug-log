import test from "node:test";
import assert from "node:assert/strict";

test("上传遇到 Gitee「文件新建失败」会退避重试，而不是整次失败", async () => {
  const { uploadSessionDebug } = await import("../lib/debug-upload.mjs");
  const sessionQuery = {
    async readSession() {
      return {
        session: { id: "session-retry", cwd: process.cwd() },
        inheritedEventCount: 0,
        events: [{ seq: 0, type: "user/message", time: Date.now(), data: { role: "user", content: [{ type: "text", text: "retry" }] } }],
      };
    },
    async readTitle() { return { title: "retry" }; },
    async traceSession() { return { descendants: [] }; },
  };

  const attempts = new Map();
  const fetchImpl = async (url, init = {}) => {
    const path = decodeURIComponent(String(url));
    const key = path.split("/contents/")[1]?.split("?")[0] ?? path;
    const count = (attempts.get(key) ?? 0) + 1;
    attempts.set(key, count);

    if ((init.method ?? "GET") === "GET") return Response.json({}, { status: 404 });
    // 第一次写 tool-chain.md 模拟 Gitee 的偶发 400
    if (key.endsWith("tool-chain.md") && count === 1) {
      return new Response("{\"message\":\"文件新建失败\"}", { status: 400 });
    }
    return Response.json({ content: { html_url: `https://example.test/${key}` } }, { status: 201 });
  };

  const result = await uploadSessionDebug({
    sessionQuery,
    sessionId: "session-retry",
    config: { debugProvider: "gitee", debugRepo: "o/r", debugBranch: "master", debugToken: "t", debugDir: process.env.TMP ?? "." },
    storedConfig: {},
    fetchImpl,
  });

  assert.equal(result.cloud.state, "uploaded", JSON.stringify(result.cloud));
  assert.ok((attempts.get("debug-log/2026-12-02-000000-on-retry/tool-chain.md") ?? attempts.get([...attempts.keys()].find((k) => k.endsWith("tool-chain.md")))) >= 2, "重试过至少一次");
});
