import test from "node:test";
import assert from "node:assert/strict";
import { artifactPathsFromEvents } from "../lib/artifacts.mjs";

test("univer_export 的 outputPath（反斜杠 / 转义斜杠）都能识别", () => {
  const events = [
    { type: "tool/call", data: { callId: "c1", name: "univer_export", arguments: { output: "deck.pptx" } } },
    { type: "tool/result", data: { message: { toolCallId: "c1" }, result: { outputPath: "G:\\dsh-test\\我能做什么-能力展示.pptx" } } },
    { type: "tool/call", data: { callId: "c2", name: "univer_screenshot" } },
    { type: "tool/result", data: { message: { toolCallId: "c2" }, result: { images: [{ path: "G:\\dsh-test\\capability-svg\\shots\\page-01.png" }] } } },
  ];
  const found = artifactPathsFromEvents(events, "G:\\dsh-test");
  const names = found.map((item) => item.path.replace(/\\/gu, "/"));
  assert.ok(names.some((name) => name.endsWith("我能做什么-能力展示.pptx")), names.join(","));
  assert.ok(names.some((name) => name.endsWith("page-01.png")));
});

test("JSON 字符串里带双反斜杠的路径也能归一成 Windows 绝对路径", () => {
  const events = [{
    type: "tool/result",
    data: { text: "{\"outputPath\":\"G:\\\\dsh-test\\\\a.pptx\"}" },
  }];
  const found = artifactPathsFromEvents(events, "G:\\dsh-test");
  const names = found.map((item) => item.path.replace(/\\/gu, "/"));
  assert.ok(names.some((name) => name.endsWith("a.pptx")), names.join(","));
});
