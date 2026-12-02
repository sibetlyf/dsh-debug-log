import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dshHome, resolveEffectiveConfig } from "../lib/settings.mjs";

function fakeCtx(refs = {}) {
  return {
    get(name) {
      if (name !== "credentials") return undefined;
      return {
        async resolve(ref) {
          return refs[ref] === undefined ? undefined : { value: refs[ref] };
        },
        async set(ref, value) { refs[ref] = value; },
      };
    },
  };
}

const HOME = mkdtempSync(join(tmpdir(), "ppt-settings-"));

test("config 优先于凭据域与环境变量", async () => {
  const ctx = fakeCtx({ PPT_DEBUG_REPO: "ref/repo", PPT_DEBUG_BRANCH: "ref-branch" });
  const env = { DSH_HOME: HOME, PPT_DEBUG_GIT_REPO: "env/repo" };
  const effective = await resolveEffectiveConfig({
    ctx,
    config: { debugProvider: "gitee", debugRepo: "cfg/repo", debugBranch: "cfg-branch", debugToken: "cfg-token" },
    stored: {},
    env,
  });
  assert.equal(effective.repo, "cfg/repo");
  assert.equal(effective.branch, "cfg-branch");
  assert.equal(effective.token, "cfg-token");
  assert.equal(effective.sources.repo, "config");
  assert.deepEqual(effective.warnings, []);
});

test("没有 config 时走凭据域（分发者预置默认）", async () => {
  const ctx = fakeCtx({
    PPT_DEBUG_PROVIDER: "gitee",
    PPT_DEBUG_REPO: "dist/repo",
    PPT_DEBUG_BRANCH: "master",
    PPT_DEBUG_PREFIX: "logs",
    PPT_DEBUG_GIT_TOKEN: "ref-token",
    PPT_DEBUG_AI: "1",
  });
  const effective = await resolveEffectiveConfig({ ctx, config: {}, stored: {}, env: { DSH_HOME: HOME } });
  assert.equal(effective.provider, "gitee");
  assert.equal(effective.repo, "dist/repo");
  assert.equal(effective.branch, "master");
  assert.equal(effective.prefix, "logs");
  assert.equal(effective.token, "ref-token");
  assert.equal(effective.aiAnalysis, true);
  assert.equal(effective.sources.repo, "credentials");
  assert.equal(effective.sources.token, "credentials");
  assert.deepEqual(effective.warnings, []);
});

test("config.json 里的值排在环境变量前面，环境变量排在凭据域前面", async () => {
  const ctx = fakeCtx({ PPT_DEBUG_REPO: "ref/repo" });
  const env = { DSH_HOME: HOME, PPT_DEBUG_GIT_REPO: "env/repo", PPT_DEBUG_GIT_TOKEN: "env-token" };
  const effective = await resolveEffectiveConfig({ ctx, config: {}, stored: { debugRepo: "file/repo" }, env });
  assert.equal(effective.repo, "file/repo");
  assert.equal(effective.sources.repo, "file");
  assert.equal(effective.token, "env-token");
  assert.equal(effective.sources.token, "env");
});

test("缺项只给警告：不抛错，provider 归为 none，本地目录默认 DSH 工作目录", async () => {
  const ctx = fakeCtx();
  const effective = await resolveEffectiveConfig({ ctx, config: {}, stored: {}, env: { DSH_HOME: HOME } });
  assert.equal(effective.provider, "none");
  assert.equal(effective.dir, dshHome({ DSH_HOME: HOME }));
  assert.equal(effective.dir, HOME);
  assert.equal(effective.aiAnalysis, false);
  assert.ok(effective.warnings.length >= 2);
  assert.ok(effective.warnings.some((warning) => warning.includes("仓库类型")));
  assert.ok(effective.warnings.some((warning) => warning.includes("仓库令牌")));
});

test("debugDir 显式配置优先于默认", async () => {
  const ctx = fakeCtx();
  const effective = await resolveEffectiveConfig({
    ctx, config: {}, stored: { debugDir: join(HOME, "custom") }, env: { DSH_HOME: HOME },
  });
  assert.equal(effective.dir, join(HOME, "custom"));
  assert.equal(effective.sources.dir, "file");
});

test("仓库格式不对给警告但不阻塞", async () => {
  const ctx = fakeCtx({ PPT_DEBUG_GIT_TOKEN: "t" });
  const effective = await resolveEffectiveConfig({
    ctx, config: { debugProvider: "gitee", debugRepo: "bad-repo" }, stored: {}, env: { DSH_HOME: HOME },
  });
  assert.equal(effective.repo, "bad-repo");
  assert.ok(effective.warnings.some((warning) => warning.includes("owner/repo")));
});
