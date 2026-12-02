import test from "node:test";
import assert from "node:assert/strict";
import { unzipEntries } from "../lib/zip.mjs";
import { buildNativeSessionLog } from "../lib/native-fallback.mjs";

test("宿主没有导出接口时，用会话事件重建原生日志 ZIP", async () => {
  const sessionQuery = {
    async readSession(id) {
      if (id === "child-1") {
        return { session: { id }, events: [{ seq: 0, type: "user/message", time: 1, data: { role: "user", content: [] } }] };
      }
      return {
        session: { id },
        events: [
          { seq: 0, type: "user/message", time: 1, data: { role: "user", content: [{ type: "text", text: "hi" }] } },
          { seq: 1, type: "tool/result", time: 2, data: { message: { toolCallId: "c1" }, result: { image: "sha256:" + "a".repeat(64) } } },
        ],
      };
    },
    async traceSession() { return { descendants: [{ session: { header: { id: "child-1" } }, descendants: [] }] }; },
  };
  const built = await buildNativeSessionLog({ sessionQuery, sessionId: "session-x", env: { DSH_HOME: process.env.DSH_HOME ?? "." } });
  assert.ok(built, "应当生成兜底包");
  assert.equal(built.source, "local-fallback");
  assert.match(built.name, /^dsh-session-session-x\.zip$/u);
  const names = unzipEntries(built.bytes).map((entry) => entry.name);
  assert.ok(names.includes("session.v4.jsonl"), names.join(","));
  assert.ok(names.includes("subagents/child-1/session.v4.jsonl"), names.join(","));
});

test("没有任何事件时不做兜底（返回 null，让上层保留「未生成」状态）", async () => {
  const built = await buildNativeSessionLog({
    sessionQuery: { async readSession() { return { session: { id: "x" }, events: [] }; } },
    sessionId: "x",
  });
  assert.equal(built, null);
});
