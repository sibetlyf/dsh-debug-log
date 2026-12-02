/**
 * 交付记录与改稿时间线：纯本地，不联网。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildTimeline, deliveriesFile, listDeliveries, recordDelivery } from "../lib/deliveries.mjs";

const env = () => ({ DSH_HOME: mkdtempSync(join(tmpdir(), "ppt-deliveries-")) });

test("交付记录：追加、按时间倒序、落盘 JSON", async () => {
  const e = env();
  assert.deepEqual(await listDeliveries({ env: e }), []);

  await recordDelivery({ at: 1000, project: "a", deck: "a/a.pptx", pageCount: 8, pageVersions: [{ pageId: 1 }] }, e);
  await recordDelivery({ at: 2000, project: "b", deck: "b/b.pptx", pageCount: 3, pageVersions: [] }, e);

  const items = await listDeliveries({ env: e });
  assert.equal(items.length, 2);
  assert.equal(items[0].project, "b", "最新的在最前");
  assert.equal(items[0].pageCount, 3);
  assert.equal(items[1].pageVersions, 1, "只存页版本数量");

  const stored = JSON.parse(readFileSync(deliveriesFile(e), "utf8"));
  assert.equal(stored.length, 2);
  assert.equal(stored[0].deck, "b/b.pptx");
});

test("改稿时间线：按轮聚合工具步骤，标出失败轮", async () => {
  const events = [
    { seq: 0, type: "turn/start", time: 1000, data: { turn: 1 } },
    { seq: 1, type: "tool/call", time: 1100, data: { callId: "c1", name: "write_outline", arguments: "{}", turn: 1 } },
    { seq: 2, type: "tool/result", time: 1200, data: { message: { toolCallId: "c1", isError: false }, turn: 1 } },
    { seq: 3, type: "tool/call", time: 1300, data: { callId: "c2", name: "update_pages", arguments: JSON.stringify({ pages: [{ pageId: 1 }, { pageId: 2 }] }), turn: 1 } },
    { seq: 4, type: "tool/result", time: 1400, data: { message: { toolCallId: "c2", isError: false }, turn: 1 } },
    { seq: 5, type: "turn/end", time: 1500, data: { turn: 1, reason: { kind: "completed" } } },
    { seq: 6, type: "turn/start", time: 2000, data: { turn: 2 } },
    { seq: 7, type: "tool/call", time: 2100, data: { callId: "c3", name: "export_deck", arguments: "{}", turn: 2 } },
    { seq: 8, type: "tool/result", time: 2200, data: { message: { toolCallId: "c3", isError: true }, error: { code: "PPTX_EXPORT_FAILED" }, turn: 2 } },
    { seq: 9, type: "turn/end", time: 2300, data: { turn: 2, reason: { kind: "error", error: { code: "PPTX_EXPORT_FAILED" } } } },
    { seq: 10, type: "tool/call", time: 2400, data: { callId: "c4", name: "unknown_tool", arguments: "{}", turn: 2 } },
    { seq: 11, type: "tool/result", time: 2500, data: { message: { toolCallId: "c4" }, turn: 2 } },
  ];
  const sessionQuery = {
    async readSession(id) { return { session: { id }, events }; },
  };
  const result = await buildTimeline({ sessionQuery, sessionId: "session-x" });
  assert.equal(result.turns, 2);
  assert.equal(result.steps, 3, "未知工具不计数");
  assert.match(result.markdown, /第 1 轮/);
  assert.match(result.markdown, /写入整稿大纲/);
  assert.match(result.markdown, /同步 2 页/);
  assert.match(result.markdown, /第 2 轮 · .*失败/);
  assert.match(result.markdown, /导出 PPTX.*失败/);
});

test("改稿时间线：没有 PPT 步骤时给出空态说明", async () => {
  const sessionQuery = { async readSession() { return { session: { id: "s" }, events: [] }; } };
  const result = await buildTimeline({ sessionQuery, sessionId: "s" });
  assert.equal(result.turns, 0);
  assert.match(result.markdown, /没有 PPT 步骤记录/);
});
