import test from "node:test";
import assert from "node:assert/strict";
import { zipBytes } from "../lib/zip.mjs";

function baseConfig() {
  return { debugProvider: "gitee", debugRepo: "o/r", debugBranch: "master", debugToken: "t" };
}

function fakeFetch() {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const path = decodeURIComponent(String(url));
    calls.push({ path, method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : null });
    if (path.includes("/contents/")) return Response.json({ content: { html_url: `https://x/${path.split("/").pop()}` } }, { status: 201 });
    if (/\/issues$/u.test(path)) return Response.json({ number: 1, html_url: "https://x/1" }, { status: 201 });
    return Response.json({}, { status: 404 });
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

test("客户端提交的原生 ZIP 优先于宿主导出与本地重建", async () => {
  const { submitIssue } = await import("../lib/issues.mjs");
  const zip = zipBytes([{ name: "session.v4.jsonl", data: "{\"type\":\"header\"}\n" }]);
  const fetchImpl = fakeFetch();

  const result = await submitIssue({
    sessionQuery: {
      async readSession() { return { session: { id: "s-native", cwd: process.cwd() }, events: [{ seq: 0, type: "user/message", time: Date.now(), data: { role: "user", content: [] } }] }; },
      async readTitle() { return { title: "t" }; },
      async traceSession() { return { descendants: [] }; },
    },
    sessionId: "s-native",
    description: "客户端带原生 zip",
    kind: "flow",
    nativeSessionLog: { name: "dsh-session-s-native.zip", data: zip.toString("base64") },
    nativeExport: async () => { throw new Error("宿主导出不可用"); },
    config: baseConfig(),
    storedConfig: {},
    fetchImpl,
    capture: async () => null,
  });

  assert.equal(result.state, "created");
  assert.equal(result.meta?.sessionLog?.source, "client");
  assert.equal(result.meta?.sessionLog?.name, "dsh-session-s-native.zip");
});
