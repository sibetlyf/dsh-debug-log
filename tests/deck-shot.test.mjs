import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { captureDeckPage, findDeckFile } from "../lib/deck-shot.mjs";

test("findDeckFile 取最新的 .univer（含一层子目录）", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ppt-deck-"));
  mkdirSync(join(dir, "sub"));
  writeFileSync(join(dir, "old.univer"), "x");
  writeFileSync(join(dir, "sub", "new.univer"), "y");
  writeFileSync(join(dir, "notes.md"), "z");
  utimesSync(join(dir, "old.univer"), new Date(1000), new Date(1000));
  utimesSync(join(dir, "sub", "new.univer"), new Date(2000), new Date(2000));

  const found = await findDeckFile(dir);
  assert.ok(found?.endsWith("new.univer"), `实际拿到 ${found}`);
  assert.equal(await findDeckFile(join(dir, "empty")), null);
});

test("captureDeckPage：调到 univer 服务，选中 slide 单元，读回 PNG", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ppt-deck-page-"));
  writeFileSync(join(dir, "deck.univer"), "x");
  const calls = [];
  const univer = {
    async status(request) {
      calls.push({ op: "status", request });
      return { result: { trunk: { units: [
        { unitId: "u-sheet", name: "数据", kind: "sheet", type: 1 },
        { unitId: "u-slide", name: "测试演示", kind: "slide", type: 3 },
      ] } } };
    },
    async screenshotUnit(request) {
      calls.push({ op: "screenshotUnit", request });
      const out = join(request.output, "page-1.png");
      mkdirSync(request.output, { recursive: true });
      writeFileSync(out, "PNG");
      return { result: { images: [{ path: out }] } };
    },
  };
  const ctx = { get: (name) => (name === "univer" ? univer : undefined) };

  const shot = await captureDeckPage({ ctx, cwd: dir, outDir: dir });
  assert.equal(shot.unitId, "u-slide");
  assert.equal(shot.bytes.toString(), "PNG");
  assert.equal(calls[1].request.unitId, "u-slide");
  assert.equal(calls[1].request.workspace, dir);
});

test("captureDeckPage：没有 univer 服务 / 没有文件时返回 null", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ppt-deck-none-"));
  assert.equal(await captureDeckPage({ ctx: { get: () => undefined }, cwd: dir, outDir: dir }), null);
  assert.equal(await captureDeckPage({ ctx: { get: () => ({ status() {}, screenshotUnit() {} }) }, cwd: dir, outDir: dir }), null);
});
