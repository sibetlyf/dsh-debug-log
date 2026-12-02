import test from "node:test";
import assert from "node:assert/strict";
import { exportSessionLogZip, sessionLogZipName } from "../lib/dsh-export.mjs";

const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);

function handlerReturning(body, { status = 200, filename } = {}) {
  const calls = [];
  return {
    calls,
    async fetch(request) {
      calls.push(request.url);
      const headers = new Headers({ "content-type": "application/zip" });
      if (filename) headers.set("content-disposition", `attachment; filename="${filename}"`);
      return new Response(body, { status, headers });
    },
  };
}

test("命名与 DSH 一致：dsh-session-<id>.zip，非法字符替换下划线", () => {
  assert.equal(sessionLogZipName("session-4165b549-96f9-465f-892d-37d7e95b0fca"), "dsh-session-session-4165b549-96f9-465f-892d-37d7e95b0fca.zip");
  assert.equal(sessionLogZipName("a/b c"), "dsh-session-a_b_c.zip");
});

test("走 /api/session.export，带回 includeDescendants", async () => {
  const handler = handlerReturning(ZIP, { filename: "dsh-session-abc.zip" });
  const result = await exportSessionLogZip({ sessionId: "abc", fetchHandler: handler });
  assert.ok(result);
  assert.equal(result.name, "dsh-session-abc.zip");
  assert.deepEqual(result.bytes, ZIP);
  assert.match(handler.calls[0], /\/api\/session\.export\?sessionId=abc&includeDescendants=true$/u);
});

test("没有 content-disposition 时用默认文件名", async () => {
  const handler = handlerReturning(ZIP);
  const result = await exportSessionLogZip({ sessionId: "s-1", fetchHandler: handler });
  assert.equal(result.name, "dsh-session-s-1.zip");
});

test("接口失败、返回非 ZIP、缺少处理器都返回 null（不抛错）", async () => {
  assert.equal(await exportSessionLogZip({ sessionId: "x", fetchHandler: handlerReturning("nope", { status: 404 }) }), null);
  assert.equal(await exportSessionLogZip({ sessionId: "x", fetchHandler: handlerReturning(Buffer.from("<html>error</html>")) }), null);
  assert.equal(await exportSessionLogZip({ sessionId: "x", fetchHandler: { fetch: async () => { throw new Error("boom"); } } }), null);
  assert.equal(await exportSessionLogZip({ sessionId: "x", ctx: {} }), null);
  assert.equal(await exportSessionLogZip({ sessionId: "", fetchHandler: handlerReturning(ZIP) }), null);
});

test("超过上限的包不接收", async () => {
  const big = Buffer.concat([ZIP, Buffer.alloc(64)]);
  const result = await exportSessionLogZip({ sessionId: "x", fetchHandler: handlerReturning(big), maxBytes: 8 });
  assert.equal(result, null);
});
