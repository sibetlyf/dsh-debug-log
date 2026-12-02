import test from "node:test";
import assert from "node:assert/strict";
import {
  TOKEN_REF, clearGitToken, credentialsAvailable, describeGitToken,
  readGitToken, resolveGitToken, saveGitToken,
} from "../lib/token-store.mjs";

function fakeCredentials(initial = {}, { failSet = false } = {}) {
  const store = new Map(Object.entries(initial));
  const calls = [];
  const ctx = {
    get(name) {
      if (name !== "credentials") return undefined;
      return {
        async resolve(ref) {
          calls.push({ op: "resolve", ref });
          return store.has(ref) ? { value: store.get(ref) } : undefined;
        },
        async set(ref, value) {
          calls.push({ op: "set", ref, value });
          if (failSet) throw new Error("read-only");
          store.set(ref, value);
        },
        async unset(ref) {
          calls.push({ op: "unset", ref });
          store.delete(ref);
        },
      };
    },
  };
  return { ctx, store, calls };
}

test("凭据域优先：ref 有值就不看 env/config", async () => {
  const { ctx } = fakeCredentials({ [TOKEN_REF]: "from-credentials" });
  const env = { PPT_DEBUG_GIT_TOKEN: "from-env" };
  const resolved = await resolveGitToken({ ctx, stored: { debugToken: "from-config" }, env });
  // legacy 回传是为了让调用方把 config.json 里的残留明文清掉
  assert.deepEqual(resolved, { token: "from-credentials", source: "credentials", legacy: "from-config" });
  assert.equal(credentialsAvailable(ctx), true);
});

test("没有 ref 时用环境变量，其次才是 config.json 明文", async () => {
  const { ctx } = fakeCredentials();
  assert.equal((await resolveGitToken({ ctx, stored: {}, env: { PPT_DEBUG_GIT_TOKEN: "env-token" } })).source, "env");
  const legacy = await resolveGitToken({ ctx, stored: { debugToken: "legacy-token" }, env: {} });
  assert.equal(legacy.token, "legacy-token");
  assert.equal(legacy.source, "credentials", "旧明文会被搬进凭据域");
  assert.equal(legacy.legacy, "legacy-token", "调用方据此清理 config.json");
  assert.equal(await readGitToken({ ctx }), "legacy-token");
});

test("凭据服务不可写时保底仍用 config.json 明文", async () => {
  const { ctx } = fakeCredentials({}, { failSet: true });
  const resolved = await resolveGitToken({ ctx, stored: { debugToken: "legacy-token" }, env: {} });
  assert.equal(resolved.token, "legacy-token");
  assert.equal(resolved.source, "config");
});

test("没有凭据服务时退化：不读不写，只认 env/config", async () => {
  const ctx = { get: () => undefined };
  assert.equal(credentialsAvailable(ctx), false);
  assert.equal(await readGitToken({ ctx }), "");
  assert.equal(await saveGitToken({ ctx, token: "x" }), false);
  const resolved = await resolveGitToken({ ctx, stored: { debugToken: "legacy" }, env: {} });
  assert.equal(resolved.source, "config");
});

test("describe 只说来源，不返回值", async () => {
  const { ctx } = fakeCredentials({ [TOKEN_REF]: "secret-value" });
  const view = await describeGitToken({ ctx, stored: {}, env: {} });
  assert.equal(view.hasToken, true);
  assert.equal(view.tokenSource, "credentials");
  assert.equal(view.credentialsAvailable, true);
  assert.ok(!JSON.stringify(view).includes("secret-value"), "不泄露明文");

  const empty = await describeGitToken({ ctx: { get: () => undefined }, stored: {}, env: {} });
  assert.equal(empty.hasToken, false);
  assert.equal(empty.tokenSource, "none");
});

test("clearGitToken 调 unset", async () => {
  const { ctx, store } = fakeCredentials({ [TOKEN_REF]: "v" });
  assert.equal(await clearGitToken({ ctx }), true);
  assert.equal(store.has(TOKEN_REF), false);
});
