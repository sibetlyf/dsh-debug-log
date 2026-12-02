/**
 * 一键上传会话日志：命名、归档、上传请求形状、HTTP 处理器。
 * 全部离线：注入假的 sessionQuery 与 fetch，只写临时目录。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  archiveName, clockKey, collectBundle, createConfigHandler, createHandler, dayKey, jsonlOf,
  reportIdFor, resolveConfig, uploadSessionDebug,
} from "../lib/debug-upload.mjs";

const NOW = Date.UTC(2026, 11, 1, 1, 31, 5); // 本地 +08 = 2026-12-01 09:31:05
const TITLE = "q4 launch demo";
const RID = "2026-12-01/q4-launch-demo_session-abcdef123";

// 隔离真实用户配置：本进程的 DSH_HOME 指向临时目录
process.env.DSH_HOME = mkdtempSync(join(tmpdir(), "ppt-debug-home-"));

function fakeSession({ header = { id: "session-abcdef123", cwd: "/work/ppt", createdAt: 1 }, events, children = {}, title = TITLE } = {}) {
  const all = events ?? [
    { seq: 0, type: "user/message", time: NOW - 5000, data: { role: "user", content: [{ type: "text", text: "做一份 PPT" }] } },
    { seq: 1, type: "tool/result", time: NOW - 2000, data: { message: { role: "tool", content: [], isError: true }, error: { code: "E_RENDER" } } },
    { seq: 2, type: "turn/end", time: NOW, data: { turn: 1, reason: { kind: "error", error: { code: "E_RENDER" } } } },
  ];
  return {
    async readSession(id) {
      if (children[id]) return { session: children[id].header, inheritedEventCount: 0, events: children[id].events };
      if (id !== header.id) throw new Error(`no session ${id}`);
      return { session: header, inheritedEventCount: 0, events: all };
    },
    async readTitle() { return { title }; },
    async traceSession() {
      return { descendants: Object.entries(children).map(([id, c]) => ({ session: { header: c.header }, descendants: [] })) };
    },
  };
}

const tmpDir = () => mkdtempSync(join(tmpdir(), "ppt-debug-"));

// ---------------------------------------------------------------------------

test("命名：日期/会话名称_session_id，非法字符被清理", () => {
  assert.equal(dayKey(NOW), "2026-12-01");
  assert.equal(clockKey(NOW), "093105");
  assert.equal(reportIdFor("session-abcdef123", NOW, TITLE), RID);
  assert.equal(archiveName("Q4 产品发布会", "session-x"), "Q4-产品发布会_session-x");
  assert.equal(archiveName('a/b:c*?"<>| d', "session-y"), "abc-d_session-y");
  assert.equal(archiveName("", "session-z"), "session-z", "没有标题时只用 id");
  assert.equal(archiveName("../..", "session-w"), "session-w");

  const cfg = resolveConfig({ debugProvider: "GitHub", debugRepo: "o/r" }, { DSH_DEBUG_LOG_TOKEN: "tok" });
  assert.equal(cfg.provider, "github");
  assert.equal(cfg.branch, "main");
  assert.equal(cfg.token, "tok");
  assert.equal(resolveConfig({}, {}).provider, "none");
});

test("collectBundle：原始事件逐行、含子会话与哈希，meta 记录标题与快照号", async () => {
  const sq = fakeSession({
    children: { "session-child9": { header: { id: "session-child9" }, events: [{ seq: 0, type: "user/message", time: 1, data: {} }] } },
  });
  const bundle = await collectBundle({ sessionQuery: sq, sessionId: "session-abcdef123", config: {}, now: NOW });

  assert.equal(bundle.reportId, RID);
  assert.deepEqual(bundle.files.map((f) => f.name), ["meta.json", "session.jsonl", "children/session-child9.jsonl", "tool-chain.md"]);
  assert.match(bundle.files.find((f) => f.name === "tool-chain.md").text, /# 调用链/);

  const lines = bundle.files[1].text.trim().split("\n");
  assert.equal(lines.length, 3);
  assert.equal(JSON.parse(lines[2]).data.reason.kind, "error");

  const meta = JSON.parse(bundle.files[0].text);
  assert.equal(meta.title, TITLE);
  assert.equal(meta.snapshot, "093105");
  assert.equal(meta.events, 3);
  assert.equal(meta.truncated, false);
  assert.equal(meta.capturedThroughSeq, 2);
  assert.equal(meta.children.length, 1);
  assert.match(meta.sha256, /^[0-9a-f]{64}$/);

  const capped = await collectBundle({ sessionQuery: sq, sessionId: "session-abcdef123", config: { debugMaxEvents: 2 }, now: NOW });
  const cappedMeta = JSON.parse(capped.files[0].text);
  assert.equal(cappedMeta.events, 2);
  assert.equal(cappedMeta.truncated, true);
});

test("uploadSessionDebug：未配置仓库时只落本地，目录带会话名与 id", async () => {
  const dir = tmpDir();
  const result = await uploadSessionDebug({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    config: { debugDir: dir }, storedConfig: {}, now: NOW,
  });
  assert.equal(result.ok, true);
  assert.equal(result.reportId, RID);
  assert.equal(result.cloud.state, "local-only");

  const folder = join(dir, "2026-12-01", "q4-launch-demo_session-abcdef123");
  assert.equal(result.local.dir, folder);
  assert.ok(existsSync(join(folder, "meta.json")));
  assert.ok(existsSync(join(folder, "session.jsonl")));
  assert.deepEqual(readdirSync(join(folder, "snapshots")), ["093105.jsonl"]);
  assert.ok(readFileSync(join(folder, "session.jsonl"), "utf8").includes("E_RENDER"));
});

test("同一天再次上传：同一目录，快照按时间累加", async () => {
  const dir = tmpDir();
  const config = { debugDir: dir };
  await uploadSessionDebug({ sessionQuery: fakeSession({}), sessionId: "session-abcdef123", config, storedConfig: {}, now: NOW });
  const later = await uploadSessionDebug({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123", config, storedConfig: {},
    now: NOW + 65_000,
  });
  assert.equal(later.reportId, RID, "同一天同一会话复用目录");
  assert.deepEqual(readdirSync(join(dir, "2026-12-01", "q4-launch-demo_session-abcdef123", "snapshots")), ["093105.jsonl", "093210.jsonl"]);
});

test("上传 GitHub：PUT 到 <prefix>/<日期>/<会话名_id>/<文件>，带 base64 与分支", async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : null });
    if ((init.method ?? "GET") === "GET") return { status: 404, ok: false, json: async () => ({}), text: async () => "" };
    const payload = { content: { html_url: "https://github.com/o/r/blob/main/ppt-debug/x/session.jsonl" } };
    return { status: 200, ok: true, json: async () => payload, text: async () => JSON.stringify(payload) };
  };
  const result = await uploadSessionDebug({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    config: { debugDir: tmpDir(), debugProvider: "github", debugRepo: "o/r", debugToken: "tok" },
    storedConfig: {}, fetchImpl, now: NOW,
  });
  assert.equal(result.cloud.state, "uploaded");
  assert.match(result.cloud.url, /github\.com\/o\/r/);

  const puts = calls.filter((c) => c.method === "PUT");
  assert.equal(puts.length, 3); // meta.json + session.jsonl + tool-chain.md（没有子代理）
  const target = puts.find((c) => c.url.includes("session.jsonl"));
  assert.ok(decodeURIComponent(target.url).includes("/contents/debug-log/2026-12-01/q4-launch-demo_session-abcdef123/session.jsonl"));
  assert.equal(target.body.branch, "main");
  assert.ok(Buffer.from(target.body.content, "base64").toString("utf8").includes("E_RENDER"));
});

test("上传 Gitee：新建用 POST，token 进 body；HTTP 失败退回 local-only 并带原因", async () => {
  const okCalls = [];
  const giteeOk = async (url, init = {}) => {
    okCalls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : null });
    if ((init.method ?? "GET") === "GET") return { status: 404, ok: false, json: async () => ({}), text: async () => "" };
    const payload = { content: { html_url: "https://gitee.com/o/r/blob/master/x" } };
    return { status: 200, ok: true, json: async () => payload, text: async () => JSON.stringify(payload) };
  };
  const ok = await uploadSessionDebug({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    config: { debugDir: tmpDir(), debugProvider: "gitee", debugRepo: "o/r", debugToken: "g" },
    storedConfig: {}, fetchImpl: giteeOk, now: NOW,
  });
  assert.equal(ok.cloud.state, "uploaded");
  assert.equal(okCalls.find((c) => c.method === "POST").body.access_token, "g");

  const denied = async () => ({ status: 403, ok: false, json: async () => ({}), text: async () => "forbidden" });
  const failed = await uploadSessionDebug({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    config: { debugDir: tmpDir(), debugProvider: "github", debugRepo: "o/r", debugToken: "bad" },
    storedConfig: {}, fetchImpl: denied, now: NOW,
  });
  assert.equal(failed.cloud.state, "local-only");
  assert.match(failed.cloud.message, /HTTP 403/);
  assert.ok(existsSync(join(failed.local.dir, "session.jsonl")), "上传失败但本地日志仍在");
});

test("分支不存在时退回仓库默认分支", async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? "GET";
    calls.push({ url, method, body: init.body ? JSON.parse(init.body) : null });
    if (url.includes("/repos/o/r?") || url.endsWith("/o/r")) {
      return { status: 200, ok: true, json: async () => ({ default_branch: "master" }), text: async () => "{}" };
    }
    if (method === "GET") return { status: 404, ok: false, json: async () => ({}), text: async () => "" };
    const body = init.body ? JSON.parse(init.body) : {};
    if (body.branch !== "master") {
      return { status: 400, ok: false, json: async () => ({}), text: async () => '{"message":"只允许在分支上创建或更新文件"}' };
    }
    const payload = { content: { html_url: "https://gitee.com/o/r/blob/master/x" } };
    return { status: 200, ok: true, json: async () => payload, text: async () => JSON.stringify(payload) };
  };
  const result = await uploadSessionDebug({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    config: { debugDir: tmpDir(), debugProvider: "gitee", debugRepo: "o/r", debugBranch: "main", debugToken: "t" },
    storedConfig: {}, fetchImpl, now: NOW,
  });
  assert.equal(result.cloud.state, "uploaded");
  assert.equal(result.cloud.branch, "master");
  const posts = calls.filter((c) => c.method === "POST");
  assert.equal(posts.at(-1).body.branch, "master");
  assert.equal(posts.some((c) => c.body.branch === "main"), true);
});

test("HTTP 处理器：只接受 POST + JSON + sessionId", async () => {
  const handler = createHandler(() => ({ sessionQuery: fakeSession({}), config: { debugDir: tmpDir() } }));

  assert.equal((await handler({ method: "GET" })).status, 405);
  assert.equal((await handler({ method: "POST", json: async () => { throw new Error("no json"); } })).status, 400);
  assert.equal((await handler({ method: "POST", json: async () => ({}) })).status, 400);

  const ok = await handler({ method: "POST", json: async () => ({ sessionId: "session-abcdef123" }) });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.ok, true);
  assert.equal(body.reportId, `${dayKey(Date.now())}/q4-launch-demo_session-abcdef123`);
});

test("jsonlOf：空事件返回空串，每条一行", () => {
  assert.equal(jsonlOf([]), "");
  assert.equal(jsonlOf([{ a: 1 }, { b: 2 }]), '{"a":1}\n{"b":2}\n');
});

test("设置卡片：读写 config.json，token 只报存在、非法值被拒", async () => {
  const env = { DSH_HOME: mkdtempSync(join(tmpdir(), "ppt-debug-cfg-")) };
  const handler = createConfigHandler(() => ({}), env);

  const initial = await (await handler({ method: "GET" })).json();
  assert.equal(initial.provider, "none");
  assert.equal(initial.hasToken, false);
  assert.equal(initial.prefix, "debug-log");

  const saved = await handler({ method: "POST", json: async () => ({
    debugProvider: "gitee", debugRepo: "o/r", debugBranch: "dev", debugPathPrefix: "logs", debugToken: "secret",
  }) });
  assert.equal(saved.status, 200);
  const savedBody = await saved.json();
  assert.equal(savedBody.provider, "gitee");
  assert.equal(savedBody.repo, "o/r");
  assert.equal(savedBody.branch, "dev");
  assert.equal(savedBody.prefix, "logs");
  assert.equal(savedBody.hasToken, true);
  assert.equal(savedBody.token, undefined, "不回显 token");

  const file = join(env.DSH_HOME, "debug-log", "config.json");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).debugToken, "secret");

  await handler({ method: "POST", json: async () => ({ debugBranch: "release" }) });
  const after = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(after.debugBranch, "release");
  assert.equal(after.debugToken, "secret");

  assert.equal((await handler({ method: "POST", json: async () => ({ debugProvider: "svn" }) })).status, 400);
  assert.equal((await handler({ method: "POST", json: async () => ({ debugRepo: "no-slash" }) })).status, 400);
  assert.equal((await handler({ method: "DELETE" })).status, 405);
});

test("落盘上传优先用界面保存的配置", async () => {
  const result = await uploadSessionDebug({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    config: { debugDir: tmpDir() },
    storedConfig: { debugProvider: "gitee", debugRepo: "o/r", debugToken: "t" },
    fetchImpl: async (url, init = {}) => {
      if ((init.method ?? "GET") === "GET") return { status: 404, ok: false, json: async () => ({}), text: async () => "" };
      const payload = { content: { html_url: "https://gitee.com/o/r/blob/master/x" } };
      return { status: 200, ok: true, json: async () => payload, text: async () => JSON.stringify(payload) };
    },
    now: NOW,
  });
  assert.equal(result.cloud.state, "uploaded");
});
