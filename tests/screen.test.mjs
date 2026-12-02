import test from "node:test";
import assert from "node:assert/strict";
import { captureDshWindow, captureForFeedback, captureScreen, LINUX_SCREEN_COMMANDS } from "../lib/screen.mjs";

test("不支持的平台直接返回 null，不抛错", async () => {
  assert.equal(await captureDshWindow({ platform: "aix" }), null);
  assert.equal(await captureScreen({ platform: "aix" }), null);
  assert.equal(await captureForFeedback({ platform: "aix" }), null);
});

test("Linux 整屏候选工具顺序固定，可按装了的工具兜底", () => {
  const names = LINUX_SCREEN_COMMANDS.map((item) => item.command);
  assert.deepEqual(names, ["grim", "gnome-screenshot", "spectacle", "scrot", "import"]);
  for (const item of LINUX_SCREEN_COMMANDS) {
    const args = item.args("/tmp/out.png");
    assert.ok(Array.isArray(args) && args.includes("/tmp/out.png"), `${item.command} 参数里要有输出路径`);
  }
});

test("Linux / macOS 在没有截图工具时安全降级为 null（不抛错）", async () => {
  // CI 里通常没有 xdotool/import/screencapture，验证降级路径
  const linux = await captureScreen({ platform: "linux", timeoutMs: 1500 });
  assert.ok(linux === null || Buffer.isBuffer(linux));
  const mac = await captureScreen({ platform: "darwin", timeoutMs: 1500 });
  assert.ok(mac === null || Buffer.isBuffer(mac));
});
