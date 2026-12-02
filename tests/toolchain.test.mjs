import test from "node:test";
import assert from "node:assert/strict";
import { buildToolChain } from "../lib/toolchain.mjs";

const T0 = Date.UTC(2026, 11, 1, 4, 0, 0);

function events() {
  return [
    { type: "tool/call", time: T0, data: { callId: "c1", name: "ppt_outline", arguments: { title: "季度汇报", pages: [1, 2] }, turn: 1 } },
    { type: "tool/result", time: T0 + 120, data: { message: { toolCallId: "c1", content: [{ type: "text", text: "已生成 3 页大纲" }] } } },
    { type: "tool/call", time: T0 + 500, data: { callId: "c2", name: "export_deck", arguments: { path: "out/deck.pptx" }, turn: 2 } },
    { type: "tool/result", time: T0 + 900, data: { message: { toolCallId: "c2", isError: true, content: [{ type: "text", text: "导出失败：模板缺失" }] } } },
  ];
}

test("调用链：统计 + 逐条，含成功/失败与返回摘要", () => {
  const { markdown, stats } = buildToolChain(events());
  assert.deepEqual({ total: stats.total, ok: stats.ok, fail: stats.fail, tools: stats.tools },
    { total: 2, ok: 1, fail: 1, tools: 2 });
  assert.deepEqual(stats.byTool.map((t) => `${t.name}:${t.count}:${t.fail}`).sort(),
    ["export_deck:1:1", "ppt_outline:1:0"]);
  assert.match(markdown, /总调用 \*\*2\*\* 次 · 成功 1 · 失败 1/);
  assert.match(markdown, /\| `ppt_outline` \| 1 \|/);
  assert.match(markdown, /\| `export_deck` \| 1 \| 1 \|/);
  assert.match(markdown, /`ppt_outline` ✅ 120ms · title=季度汇报 pages=2 → 已生成 3 页大纲/);
  assert.match(markdown, /`export_deck` ❌ 400ms · path=out\/deck\.pptx → 导出失败：模板缺失/);
});

test("调用链：没有调用时给出说明", () => {
  const { markdown, stats } = buildToolChain([]);
  assert.equal(stats.total, 0);
  assert.match(markdown, /本次会话没有工具调用/);
});

test("调用链：只保留最后 N 条并说明总数", () => {
  const many = [];
  for (let i = 0; i < 5; i += 1) {
    many.push({ type: "tool/call", time: T0 + i, data: { callId: `x${i}`, name: "same_tool", arguments: {} } });
    many.push({ type: "tool/result", time: T0 + i + 1, data: { message: { toolCallId: `x${i}`, content: [{ type: "text", text: `r${i}` }] } } });
  }
  const { markdown, stats } = buildToolChain(many, { maxLines: 2 });
  assert.equal(stats.total, 5);
  assert.match(markdown, /只保留最后 2 条，共 5 条/);
  assert.match(markdown, /→ r4$/mu);
});
