/**
 * 问题反馈 → issue：必填描述、流程/UI 分类、UI 必带截图、自动带日志与导出 zip。
 * 全部离线（注入 fake sessionQuery / fetch），只写临时目录。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createShotHandler, latestProjectZip, publicIp, submitIssue, userNameOf } from "../lib/issues.mjs";
import { unzipEntries, zipBytes } from "../lib/zip.mjs";

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), "ppt-issue-home-"));
const NOW = Date.UTC(2026, 11, 1, 4, 30, 0);

function fakeSession({ cwd = "G:\\work\\ppt", title = "q4 launch demo" } = {}) {
  const header = { id: "session-abcdef123", cwd, createdAt: 1 };
  return {
    async readSession() {
      return {
        session: header, inheritedEventCount: 0,
        events: [{ seq: 0, type: "user/message", time: NOW, data: { role: "user", content: [{ type: "text", text: "hi" }] } }],
      };
    },
    async readTitle() { return { title }; },
    async traceSession() { return { descendants: [] }; },
  };
}

function giteeFetch(issueResponse = { number: 42, html_url: "https://gitee.com/o/r/issues/42" }) {
  const calls = [];
  const impl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : null });
    if ((init.method ?? "GET") === "POST" && url.endsWith("/issues")) {
      return { status: 201, ok: true, json: async () => issueResponse, text: async () => JSON.stringify(issueResponse) };
    }
    if ((init.method ?? "GET") === "POST") {
      const payload = { content: { html_url: "https://gitee.com/o/r/blob/master/x" } };
      return { status: 201, ok: true, json: async () => payload, text: async () => JSON.stringify(payload) };
    }
    return { status: 404, ok: false, json: async () => ({}), text: async () => "" };
  };
  impl.calls = calls;
  return impl;
}

const config = (extra = {}) => ({
  debugDir: mkdtempSync(join(tmpdir(), "ppt-issue-")),
  debugProvider: "gitee", debugRepo: "o/r", debugBranch: "master", debugToken: "t", debugUserName: "liyafeng",
  ...extra,
});

test("描述必填、类型只能是流程/UI、UI 必须有截图", async () => {
  const sq = fakeSession({});
  const capture = async () => null; // 模拟自动截屏失败
  await assert.rejects(() => submitIssue({ sessionQuery: sq, sessionId: "s", description: "   ", kind: "flow", config: config(), capture }), /说明问题/);
  await assert.rejects(() => submitIssue({ sessionQuery: sq, sessionId: "s", description: "x", kind: "bug", config: config(), capture }), /流程问题/);
  // 自动截屏失败且没有手动截图时，UI 问题才报错
  await assert.rejects(() => submitIssue({ sessionQuery: sq, sessionId: "s", description: "x", kind: "ui", config: config(), capture }), /截图/);
});

test("流程问题不强制截图：不传就不截、也不带 screen.png", async () => {
  let captured = 0;
  const fetchImpl = giteeFetch();
  const result = await submitIssue({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    description: "流程卡住了，没有截图", kind: "flow", config: config(),
    capture: async () => { captured += 1; return Buffer.from("SHOULD-NOT-USE"); },
    fetchImpl, now: NOW,
  });
  assert.equal(result.state, "created");
  assert.equal(captured, 0, "流程问题不额外截屏");
  const uploads = fetchImpl.calls.filter((c) => c.method === "POST" && c.url.includes("/contents/"));
  const names = uploads.map((c) => decodeURIComponent(c.url.split("/").at(-1)));
  assert.ok(!names.includes("screen.png"), "没有页面截图");
  const issueCall = fetchImpl.calls.find((c) => c.url.endsWith("/issues"));
  assert.ok(!issueCall.body.body.includes("DSH 页面截图"), "正文不出现截图段");
});

test("自动截屏：不手动附也算有截图", async () => {
  const fetchImpl = giteeFetch();
  const result = await submitIssue({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    description: "自动截图即可", kind: "ui", config: config(),
    capture: async () => Buffer.from("PNG-AUTO-SHOT"), fetchImpl, now: NOW,
  });
  assert.equal(result.state, "created");
  const uploads = fetchImpl.calls.filter((c) => c.method === "POST" && c.url.includes("/contents/"));
  assert.ok(uploads.some((c) => decodeURIComponent(c.url).endsWith("/screen.png")), "自动截图已上传");
  const issueCall = fetchImpl.calls.find((c) => c.url.endsWith("/issues"));
  assert.match(issueCall.body.body, /DSH 页面截图（自动）/);
});

test("标签不被接受时去掉 labels 重试", async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method: init.method ?? "GET", body });
    if ((init.method ?? "GET") === "POST" && url.endsWith("/issues")) {
      if (body?.labels) {
        return { status: 400, ok: false, json: async () => ({}), text: async () => '{"messages":["labels is invalid"]}' };
      }
      const payload = { number: 9, html_url: "https://gitee.com/o/r/issues/9" };
      return { status: 201, ok: true, json: async () => payload, text: async () => JSON.stringify(payload) };
    }
    if ((init.method ?? "GET") === "POST") {
      const payload = { content: { html_url: "https://gitee.com/o/r/blob/master/x" } };
      return { status: 201, ok: true, json: async () => payload, text: async () => JSON.stringify(payload) };
    }
    return { status: 404, ok: false, json: async () => ({}), text: async () => "" };
  };
  const result = await submitIssue({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    description: "标签不合法也能提", kind: "flow", config: config(), fetchImpl, now: NOW,
  });
  assert.equal(result.state, "created");
  assert.equal(result.issue.number, 9);
  const issueCalls = calls.filter((c) => c.url.endsWith("/issues"));
  assert.equal(issueCalls.length, 2);
  assert.deepEqual(issueCalls[0].body.labels, ["流程问题"]);
  assert.equal(issueCalls[1].body.labels, undefined, "重试时不再带 labels");
});

test("issue 建不成时退回整包链接（不撒散文件）", async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : null });
    if (url.endsWith("/issues")) {
      return { status: 404, ok: false, json: async () => ({}), text: async () => '{"message":"Not Found Project"}' };
    }
    if ((init.method ?? "GET") === "POST") {
      const payload = { content: { html_url: "https://gitee.com/o/r/blob/master/x" } };
      return { status: 201, ok: true, json: async () => payload, text: async () => JSON.stringify(payload) };
    }
    return { status: 404, ok: false, json: async () => ({}), text: async () => "" };
  };
  const result = await submitIssue({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    description: "issue 权限不足时也要能拿到包", kind: "flow", config: config(), fetchImpl, now: NOW,
  });
  assert.equal(result.state, "indexed");
  assert.match(result.url, /raw\/master/);
  assert.match(result.message, /登记/);
  const uploads = calls.filter((c) => c.method === "POST" && c.url.includes("/contents/"));
  assert.ok(uploads.length >= 1, "至少上传整包");
  assert.ok(decodeURIComponent(uploads[0].url).endsWith("feedback.zip"));
  assert.ok(uploads.some((c) => decodeURIComponent(c.url).endsWith("INDEX.md")), "登记到反馈索引");
});

test("流程问题：上传附件并建 issue，正文含用户、版本、描述", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ppt-issue-proj-"));
  writeFileSync(join(dir, "deck-v3.zip"), "PK zip content");
  const fetchImpl = giteeFetch();
  const result = await submitIssue({
    sessionQuery: fakeSession({ cwd: dir }), sessionId: "session-abcdef123",
    description: "导出后第 3 页标题被裁掉", kind: "flow", config: config(), fetchImpl, now: NOW,
  });

  assert.equal(result.state, "created");
  assert.equal(result.issue.number, 42);
  assert.equal(result.zip, true, "项目里的导出 zip 被带上");

  const issueCall = fetchImpl.calls.find((c) => c.url.endsWith("/issues"));
  assert.ok(issueCall.url.endsWith("/repos/o/issues"), "Gitee 写入路径只有 owner");
  assert.equal(issueCall.body.repo, "r", "仓库名放在 repo 字段");
  assert.equal(issueCall.body.security_hole, "false");
  assert.match(issueCall.body.title, /^\[流程问题\]/);
  assert.match(issueCall.body.body, /提出人\*\*：liyafeng/);
  assert.match(issueCall.body.body, /反馈插件\*\*：@cmjt\/dsh-debug-log@/);
  assert.match(issueCall.body.body, /导出后第 3 页标题被裁掉/);
  assert.deepEqual(issueCall.body.labels, ["流程问题"]);
  assert.match(issueCall.body.body, /调用链：\[tool-chain\.md\]\(https:\/\/gitee\.com\/o\/r\/blob\/master\//);
  assert.match(issueCall.body.body, /次调用 · 成功 \d+ · 失败 \d+ · \d+ 个工具/);

  const uploads = fetchImpl.calls.filter((c) => c.method === "POST" && c.url.includes("/contents/"));
  const names = uploads.map((u) => decodeURIComponent(u.url.split("/").at(-1)));
  assert.ok(names.includes("feedback.zip"), "整包上传");
  assert.ok(names.includes("session.jsonl"), "日志单独传一份供正文链接");
  assert.ok(names.includes("meta.json"));
  const zipUpload = uploads.find((u) => decodeURIComponent(u.url).endsWith("feedback.zip"));
  const zipBuffer = Buffer.from(zipUpload.body.content, "base64");
  assert.equal(zipBuffer.subarray(0, 2).toString("latin1"), "PK", "是 zip");
  assert.ok(zipBuffer.includes(Buffer.from("session.jsonl")), "包内有会话日志");
  assert.ok(zipBuffer.includes(Buffer.from("deck.zip")), "包内带项目导出 zip");
  assert.match(issueCall.body.body, /会话日志：\[session\.jsonl\]\(https:\/\/gitee\.com\/o\/r\/blob\/master\//);
  assert.match(issueCall.body.body, /元信息：\[meta\.json\]/);
  assert.match(issueCall.body.body, /\[feedback\.zip\]\(https:\/\/gitee\.com\/o\/r\/raw\/master\//);

  const localIssue = JSON.parse(readFileSync(join(result.local.dir, "issue.json"), "utf8"));
  assert.equal(localIssue.issue.number, 42);
  assert.equal(localIssue.user, "liyafeng");
  assert.equal(localIssue.description, "导出后第 3 页标题被裁掉");
});

test("UI 问题：截图内联到 issue 正文", async () => {
  const fetchImpl = giteeFetch({ number: 7, html_url: "https://gitee.com/o/r/issues/7" });
  const png = Buffer.from("fake-png").toString("base64");
  const result = await submitIssue({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    description: "选风格卡片错位", kind: "ui", screenshot: `data:image/png;base64,${png}`,
    config: config(), capture: async () => Buffer.from("PNG-AUTO"), fetchImpl, now: NOW,
  });
  assert.equal(result.state, "created");
  const issueCall = fetchImpl.calls.find((c) => c.url.endsWith("/issues"));
  assert.match(issueCall.body.title, /^\[UI 问题\]/);
  assert.match(issueCall.body.body, /DSH 页面截图（自动）/);
  assert.match(issueCall.body.body, /截图（手动补充）/);
  assert.match(issueCall.body.body, /!\[截图（手动补充）\]\(https:\/\/gitee\.com\/o\/r\/raw\/master\//);
  assert.deepEqual(issueCall.body.labels, ["UI 问题"]);
  const uploads = fetchImpl.calls.filter((c) => c.method === "POST" && c.url.includes("/contents/"));
  const shot = uploads.find((c) => c.url.endsWith("screenshot.png"));
  assert.ok(shot, "手动截图被上传");
  assert.equal(Buffer.from(shot.body.content, "base64").toString(), "fake-png");
  assert.ok(uploads.some((c) => c.url.endsWith("screen.png")), "自动截图也被上传");
});

test("未配置仓库：只落本地，issue.json 记录原因", async () => {
  const result = await submitIssue({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    description: "只是本地留档", kind: "flow", config: { debugDir: mkdtempSync(join(tmpdir(), "ppt-issue-local-")) }, now: NOW,
  });
  assert.equal(result.state, "local-only");
  assert.equal(result.issue, null);
  assert.ok(existsSync(join(result.local.dir, "issue.json")));
  assert.match(result.message, /仅保存在本地|未配置仓库/);
});

test("latestProjectZip 取最新 zip，没有则 null", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ppt-issue-zip-"));
  assert.equal(await latestProjectZip(dir), null);
  writeFileSync(join(dir, "a.zip"), "1");
  writeFileSync(join(dir, "b.zip"), "2");
  writeFileSync(join(dir, "notes.txt"), "x");
  const found = await latestProjectZip(dir);
  assert.equal(found.name, "b.zip");
  assert.equal(await latestProjectZip(""), null);
});

test("提交前预览过的那张优先：不再重新截屏", async () => {
  let captured = 0;
  const fetchImpl = giteeFetch();
  const result = await submitIssue({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    description: "用预览的那张", kind: "ui",
    autoScreenshot: `data:image/png;base64,${Buffer.from("PREVIEW-PNG").toString("base64")}`,
    config: config(),
    capture: async () => { captured += 1; return null; },
    fetchImpl, now: NOW,
  });
  assert.equal(result.state, "created");
  assert.equal(captured, 0, "已有预览就不再截");
  const uploads = fetchImpl.calls.filter((c) => c.method === "POST" && c.url.includes("/contents/"));
  const screen = uploads.find((c) => decodeURIComponent(c.url).endsWith("/screen.png"));
  assert.equal(Buffer.from(screen.body.content, "base64").toString(), "PREVIEW-PNG");
});

test("截图接口：返回 DSH 窗口图与来源；截不到时 503", async () => {
  const ok = await createShotHandler({ capture: async () => ({ bytes: Buffer.from("WINDOW-PNG"), source: "window" }) })({ method: "POST" });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.ok, true);
  assert.equal(body.source, "window");
  assert.match(body.image, /^data:image\/png;base64,/);
  assert.equal(Buffer.from(body.image.split(",")[1], "base64").toString(), "WINDOW-PNG");

  const fallback = await createShotHandler({ capture: async () => ({ bytes: Buffer.from("FULL"), source: "screen" }) })({ method: "POST" });
  const fallbackBody = await fallback.json();
  assert.equal(fallbackBody.source, "screen", "窗口截不到时整屏兜底");

  const fail = await createShotHandler({ capture: async () => null })({ method: "POST" });
  assert.equal(fail.status, 503);
});

test("开启 AI 分析：异步上传 analysis.md 并评论到 issue", async () => {
  const fetchImpl = giteeFetch();
  const result = await submitIssue({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    description: "导出后第 3 页标题被裁掉", kind: "flow",
    config: config({ debugAiAnalysis: true }), capture: async () => null,
    analyze: async () => "## 现象\n标题被裁\n\n## 可能原因\n- 版式越界",
    fetchImpl, now: NOW,
  });
  assert.equal(result.state, "created");
  assert.equal(result.analysisPending, true);

  await new Promise((resolve) => setTimeout(resolve, 80));
  const uploads = fetchImpl.calls.filter((c) => c.method === "POST" && c.url.includes("/contents/"));
  assert.ok(uploads.some((c) => decodeURIComponent(c.url).endsWith("/analysis.md")), "分析结果已上传");
  assert.ok(fetchImpl.calls.some((c) => c.url.includes("/comments")), "回到 issue 里评论");
  const local = JSON.parse(readFileSync(join(result.local.dir, "analysis.json"), "utf8"));
  assert.match(local.markdown, /可能原因/);
});

test("卡片内容：univer 渲染图与页面截图并存", async () => {
  const fetchImpl = giteeFetch();
  const result = await submitIssue({
    sessionQuery: fakeSession({}), sessionId: "session-abcdef123",
    description: "卡片里的标题溢出", kind: "ui",
    autoScreenshot: `data:image/png;base64,${Buffer.from("WINDOW").toString("base64")}`,
    deckScreenshot: `data:image/png;base64,${Buffer.from("DECK").toString("base64")}`,
    config: config(), capture: async () => null, fetchImpl, now: NOW,
  });
  assert.equal(result.state, "created");
  const uploads = fetchImpl.calls.filter((c) => c.method === "POST" && c.url.includes("/contents/"));
  const names = uploads.map((c) => decodeURIComponent(c.url.split("/").at(-1)));
  assert.ok(names.includes("screen.png"), "页面截图");
  assert.ok(names.includes("deck-page.png"), "卡片渲染图");
  const issueCall = fetchImpl.calls.find((c) => c.url.endsWith("/issues"));
  assert.match(issueCall.body.body, /卡片内容（univer 渲染）/);
  assert.match(issueCall.body.body, /DSH 页面截图（自动）/);
  const zip = uploads.find((c) => decodeURIComponent(c.url).endsWith("/feedback.zip"));
  const zipBuffer = Buffer.from(zip.body.content, "base64");
  assert.ok(zipBuffer.includes(Buffer.from("deck-page.png")), "整包里也有卡片图");
});

test("反馈时带上 DSH 原生会话日志 ZIP（同「下载session日志」）", async () => {
  const fetchImpl = giteeFetch();
  const calls = [];
  const result = await submitIssue({
    sessionQuery: fakeSession({}), sessionId: "session-4165b549-96f9-465f-892d-37d7e95b0fca",
    description: "顺带传原生日志", kind: "flow", config: config(), capture: async () => null,
    nativeExport: async ({ sessionId }) => {
      calls.push(sessionId);
      return {
        name: `dsh-session-${sessionId}.zip`,
        bytes: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]),
      };
    },
    fetchImpl, now: NOW,
  });

  assert.equal(result.state, "created");
  assert.deepEqual(calls, ["session-4165b549-96f9-465f-892d-37d7e95b0fca"]);
  const uploads = fetchImpl.calls.filter((c) => c.method === "POST" && c.url.includes("/contents/"));
  const names = uploads.map((c) => decodeURIComponent(c.url.split("/").at(-1)));
  assert.ok(names.includes("dsh-session-session-4165b549-96f9-465f-892d-37d7e95b0fca.zip"), `实际上传：${names.join(",")}`);
  const issueCall = fetchImpl.calls.find((c) => c.url.endsWith("/issues"));
  assert.match(issueCall.body.body, /DSH 会话日志（同「下载session日志」）/);
  assert.match(issueCall.body.body, /dsh-session-session-4165b549/);
});

test("feedback.zip 合并 DSH 原生日志内容（session.v4.jsonl 与 media/）", async () => {
  const fetchImpl = giteeFetch();
  const nativeZip = zipBytes([
    { name: "session.v4.jsonl", data: "{\"type\":\"header\"}\n" },
    { name: "media/abc.png", data: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
  ]);
  const result = await submitIssue({
    sessionQuery: fakeSession({}), sessionId: "session-4165b549-96f9-465f-892d-37d7e95b0fca",
    description: "合并原生日志", kind: "flow", config: config(), capture: async () => null,
    nativeExport: async ({ sessionId }) => ({ name: `dsh-session-${sessionId}.zip`, bytes: nativeZip }),
    fetchImpl, now: NOW,
  });
  assert.equal(result.state, "created");

  const uploads = fetchImpl.calls.filter((c) => c.method === "POST" && c.url.includes("/contents/"));
  const zipUpload = uploads.find((c) => decodeURIComponent(c.url).endsWith("/feedback.zip"));
  const buf = Buffer.from(zipUpload.body.content, "base64");
  const merged = unzipEntries(buf).map((entry) => entry.name);
  assert.ok(merged.includes("session.v4.jsonl"), `实际条目：${merged.join(",")}`);
  assert.ok(merged.includes("media/abc.png"));
  assert.ok(merged.includes("session.jsonl"), "自己的日志仍在");
  assert.equal(unzipEntries(buf).find((e) => e.name === "session.v4.jsonl").data.toString(), "{\"type\":\"header\"}\n");
});

test("会话 zip：标准 ZIP 结构，条目可读", () => {
  const zip = zipBytes([
    { name: "session.jsonl", data: "{\"seq\":0}\n" },
    { name: "meta.json", data: "{\"schema\":1}\n" },
  ]);
  assert.equal(zip.subarray(0, 4).toString("latin1"), "PK\u0003\u0004");
  assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50, "EOCD 在末尾");
  assert.equal(zip.readUInt16LE(zip.length - 22 + 10), 2, "中央目录记录 2 条");
  assert.ok(zip.includes(Buffer.from("session.jsonl")), "文件名写入");
  assert.ok(zip.includes(Buffer.from("{\"seq\":0}\n")), "数据以 store 模式原样写入");
});

test("userNameOf 优先级：配置 > 环境变量 > 公网 IP > 局域网 IP > 系统", async () => {
  assert.equal(await userNameOf({ userName: "cfg" }, { USERNAME: "os" }, { ip: "9.9.9.9" }), "cfg");
  assert.equal(await userNameOf({}, { PPT_DEBUG_USER: "env", USERNAME: "os" }, { ip: "9.9.9.9" }), "env");
  assert.equal(await userNameOf({}, { USERNAME: "os" }, { ip: "203.0.113.7", lanIp: "" }), "203.0.113.7");
  assert.equal(await userNameOf({}, { USERNAME: "os" }, { ip: "", lanIp: "192.168.1.9" }), "192.168.1.9");
  assert.equal(await userNameOf({}, { USERNAME: "os" }, { ip: "", lanIp: "" }), "os");
  assert.equal(await userNameOf({}, {}, { ip: "", lanIp: "" }), "anonymous");
});

test("publicIp：从第一个可用源取 IP，并解析纯文本响应", async () => {
  const answers = { "https://api.ipify.org": "203.0.113.9\n", "https://ifconfig.me/ip": "1.1.1.1" };
  const fetchImpl = async (url) => ({
    ok: Boolean(answers[url]),
    text: async () => answers[url] ?? "",
  });
  const ip = await publicIp({ fetchImpl, now: Date.now() + 4 * 60_000 });
  assert.match(ip, /^\d{1,3}(\.\d{1,3}){3}$/u);

  const deadFetch = async () => ({ ok: false, text: async () => "" });
  assert.equal(await publicIp({ fetchImpl: deadFetch, ttlMs: 0, now: Date.now() + 86_400_000 }), "");
});
