import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dshHome, resolveEffectiveConfig } from "../lib/settings.mjs";

const HOME = mkdtempSync(join(tmpdir(), "ppt-settings-"));

test("UI 保存的 config.json 优先于 patch、环境变量与默认", async () => {
  const env = { DSH_HOME: HOME, DSH_DEBUG_LOG_REPO: "env/repo", DSH_DEBUG_LOG_BRANCH: "env-branch" };
  const effective = await resolveEffectiveConfig({
    config: { debugProvider: "gitee", debugRepo: "patch/repo", debugBranch: "patch-branch", debugToken: "patch-token" },
    stored: { debugRepo: "file/repo", debugToken: "file-token" },
    env,
  });
  assert.equal(effective.repo, "file/repo");
  assert.equal(effective.sources.repo, "file");
  assert.equal(effective.token, "file-token");
  assert.equal(effective.sources.token, "file");
  // config.json 没写的项才回落到 patch
  assert.equal(effective.branch, "patch-branch");
  assert.equal(effective.sources.branch, "patch");
  assert.deepEqual(effective.warnings, []);
});

test("config.json 与 patch 都没写的项回落到环境变量", async () => {
  const env = { DSH_HOME: HOME, DSH_DEBUG_LOG_REPO: "env/repo", DSH_DEBUG_LOG_TOKEN: "env-token" };
  const effective = await resolveEffectiveConfig({ config: { debugProvider: "gitee" }, stored: {}, env });
  assert.equal(effective.repo, "env/repo");
  assert.equal(effective.sources.repo, "env");
  assert.equal(effective.token, "env-token");
  assert.equal(effective.sources.token, "env");
});

test("都不配置时给警告但不抛错，本地目录默认 DSH 工作目录", async () => {
  const effective = await resolveEffectiveConfig({ config: {}, stored: {}, env: { DSH_HOME: HOME } });
  assert.equal(effective.provider, "none");
  assert.equal(effective.dir, dshHome({ DSH_HOME: HOME }));
  assert.equal(effective.dir, HOME);
  assert.equal(effective.aiAnalysis, false);
  assert.ok(effective.warnings.length >= 2);
  assert.ok(effective.warnings.some((warning) => warning.includes("仓库类型")));
  assert.ok(effective.warnings.some((warning) => warning.includes("仓库令牌")));
});

test("debugDir 显式配置优先于默认", async () => {
  const effective = await resolveEffectiveConfig({
    config: {}, stored: { debugDir: join(HOME, "custom") }, env: { DSH_HOME: HOME },
  });
  assert.equal(effective.dir, join(HOME, "custom"));
  assert.equal(effective.sources.dir, "file");
});

test("仓库格式不对给警告但不阻塞", async () => {
  const effective = await resolveEffectiveConfig({
    config: { debugProvider: "gitee", debugRepo: "bad-repo", debugToken: "t" }, stored: {}, env: { DSH_HOME: HOME },
  });
  assert.equal(effective.repo, "bad-repo");
  assert.ok(effective.warnings.some((warning) => warning.includes("owner/repo")));
});

test("AI 开关：patch 布尔优先，环境变量 DSH_DEBUG_LOG_AI=1 次之", async () => {
  const fromPatch = await resolveEffectiveConfig({ config: { debugAiAnalysis: false }, stored: {}, env: { DSH_HOME: HOME, DSH_DEBUG_LOG_AI: "1" } });
  assert.equal(fromPatch.aiAnalysis, false);
  const fromEnv = await resolveEffectiveConfig({ config: {}, stored: {}, env: { DSH_HOME: HOME, DSH_DEBUG_LOG_AI: "1" } });
  assert.equal(fromEnv.aiAnalysis, true);
});
