import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectArtifacts, artifactPathsFromEvents } from "../lib/artifacts.mjs";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z1ZkAAAAASUVORK5CYII=", "base64");

test("只从事件里取路径：没被会话引用过的同类文件不上传", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "ppt-scope-"));
  mkdirSync(join(cwd, "other-deck"), { recursive: true });
  writeFileSync(join(cwd, "other-deck", "unrelated.pptx"), "old");
  mkdirSync(join(cwd, "ppt-demo", "assets", "images"), { recursive: true });
  mkdirSync(join(cwd, "ppt-demo", "exports"), { recursive: true });
  writeFileSync(join(cwd, "ppt-demo", "exports", "汇报.pptx"), "new");
  writeFileSync(join(cwd, "ppt-demo", "assets", "images", "01-cover.png"), PNG);

  const events = [
    { type: "tool/result", time: Date.now(), data: { result: { projectPath: join(cwd, "ppt-demo") } } },
  ];
  const found = await collectArtifacts({ cwd, events, sinceMs: Date.now() - 60_000 });
  const names = found.map((file) => file.name);
  assert.ok(names.includes("ppt-demo/exports/汇报.pptx"), `names=${names.join(",")}`);
  assert.ok(names.includes("ppt-demo/assets/images/01-cover.png"));
  assert.ok(!names.some((name) => name.includes("unrelated.pptx")), "会话外的文件不能带上");
});

test("事件里直接出现的产物路径也会被收进来（相对路径按 cwd 解析）", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "ppt-ref-"));
  mkdirSync(join(cwd, "out"), { recursive: true });
  writeFileSync(join(cwd, "out", "final.pptx"), "bytes");
  const events = [{ type: "tool/result", time: Date.now(), data: { result: { file: "out/final.pptx" } } }];
  const found = await collectArtifacts({ cwd, events, sinceMs: Date.now() - 60_000 });
  assert.deepEqual(found.map((file) => file.name), ["out/final.pptx"]);
});

test("会话开始之前就存在的老文件不重复上报", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "ppt-old-"));
  mkdirSync(join(cwd, "proj"), { recursive: true });
  const old = join(cwd, "proj", "old.pptx");
  writeFileSync(old, "old");
  utimesSync(old, new Date(Date.now() - 86_400_000), new Date(Date.now() - 86_400_000));
  const events = [{ type: "tool/result", time: Date.now(), data: { result: { projectPath: join(cwd, "proj") } } }];
  const found = await collectArtifacts({ cwd, events, sinceMs: Date.now() - 60_000 });
  assert.deepEqual(found, []);
});

test("artifactPathsFromEvents：只认制品后缀，忽略普通文本", () => {
  const events = [{
    type: "tool/result", time: 1,
    data: { text: "导出到 G:\\work\\a.pptx，图在 G:\\work\\p.png，日志在 session.jsonl" },
  }];
  const found = artifactPathsFromEvents(events, "G:\\work");
  const names = found.map((item) => item.path.replace(/\\/gu, "/"));
  assert.ok(names.some((name) => name.endsWith("a.pptx")), names.join(","));
  assert.ok(names.some((name) => name.endsWith("p.png")));
  assert.ok(!names.some((name) => name.endsWith("session.jsonl")));
});
