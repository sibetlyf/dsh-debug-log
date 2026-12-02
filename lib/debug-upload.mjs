/**
 * 一键上传当前会话的全部原始日志（Debug 用）。
 *
 * 设计目标：一个按钮，点一下就好——不弹配置、不选格式。
 * - 采集：ctx.sessionQuery.readSession(id) 拿完整事件日志，traceSession 收子代理会话；
 * - 本地：<debugDir>/<YYYY-MM-DD>/<HHMMSS>-<短 id>/ 落 meta.json + session.jsonl + children/*.jsonl；
 * - 云端：<prefix>/<同一路径>/ 推到 GitHub 或 Gitee（Contents API），命名自动生成；
 * - 仓库与凭据只从环境变量/行配置读，界面上没有配置卡片。
 *
 * 环境变量（都可选，未配置则只存本地）：
 *   PPT_DEBUG_GIT_PROVIDER=github|gitee
 *   PPT_DEBUG_GIT_REPO=owner/repo
 *   PPT_DEBUG_GIT_BRANCH=main
 *   PPT_DEBUG_GIT_PREFIX=ppt-debug
 *   PPT_DEBUG_GIT_TOKEN=xxx
 *   PPT_DEBUG_GIT_API=（自建服务时覆盖 API 根）
 *   PPT_DEBUG_DIR=（本地根目录，默认 $DSH_HOME/ppt-debug）
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildToolChain } from "./toolchain.mjs";
import { resolveEffectiveConfig } from "./settings.mjs";
import { collectArtifacts, readArtifacts } from "./artifacts.mjs";
import { zipBytes } from "./zip.mjs";

const API = { github: "https://api.github.com", gitee: "https://gitee.com/api/v5" };
const OFFSET_MINUTES = 480;

const pad = (n) => String(n).padStart(2, "0");

export function dayKey(ms, offset = OFFSET_MINUTES) {
  const d = new Date(ms + offset * 60_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function clockKey(ms, offset = OFFSET_MINUTES) {
  const d = new Date(ms + offset * 60_000);
  return `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
}

export function resolveConfig(config = {}, env = process.env) {
  const pick = (key, envKey, fallback) => {
    const fromConfig = config[key];
    if (typeof fromConfig === "string" && fromConfig.trim()) return fromConfig.trim();
    const fromEnv = env[envKey];
    if (typeof fromEnv === "string" && fromEnv.trim()) return fromEnv.trim();
    return fallback;
  };
  const provider = pick("debugProvider", "DSH_DEBUG_LOG_PROVIDER", "none").toLowerCase();
  return {
    provider: provider === "github" || provider === "gitee" ? provider : "none",
    repo: pick("debugRepo", "DSH_DEBUG_LOG_REPO", ""),
    branch: pick("debugBranch", "DSH_DEBUG_LOG_BRANCH", "main"),
    prefix: pick("debugPathPrefix", "DSH_DEBUG_LOG_PREFIX", "debug-log").replace(/^\/+|\/+$/gu, ""),
    token: pick("debugToken", "DSH_DEBUG_LOG_TOKEN", ""),
    apiBase: pick("debugApiBase", "DSH_DEBUG_LOG_API", ""),
    userName: pick("debugUserName", "DSH_DEBUG_LOG_USER", ""),
    dir: pick("debugDir", "DSH_DEBUG_LOG_DIR", env.DSH_HOME || join(homedir(), ".dsh")),
    maxChildren: Number(config.debugMaxChildren) > 0 ? Number(config.debugMaxChildren) : 8,
    maxEvents: Number(config.debugMaxEvents) > 0 ? Number(config.debugMaxEvents) : 50_000,
    aiAnalysis: config.debugAiAnalysis === true || String(env.PPT_DEBUG_AI ?? "").trim() === "1",
  };
}

// ── 设置界面用的持久配置（$DSH_HOME/ppt-debug/config.json）──────────────────
// 优先级：界面保存的值 > 行配置 > 环境变量 > 默认。Token 只写在本地文件里，不回显。

const CONFIG_DIR = "debug-log";
const LEGACY_CONFIG_DIR = "ppt-debug";
const CONFIG_KEYS = ["debugProvider", "debugRepo", "debugBranch", "debugPathPrefix", "debugDir", "debugToken", "debugApiBase", "debugUserName", "debugAiAnalysis"];
export function configFile(env = process.env) {
  return join(env.DSH_HOME || join(homedir(), ".dsh"), CONFIG_DIR, "config.json");
}

export async function readStoredConfig(env = process.env) {
  try {
    const file = configFile(env);
    const raw = await readFile(file, "utf8").catch(async (error) => {
      if (error?.code !== "ENOENT") throw error;
      const legacy = join(env.DSH_HOME || join(homedir(), ".dsh"), LEGACY_CONFIG_DIR, "config.json");
      return readFile(legacy, "utf8");
    });
    const parsed = JSON.parse(raw);
    const out = {};
    for (const key of CONFIG_KEYS) {
      const value = parsed?.[key];
      if (typeof value === "string") out[key] = value;
      else if (typeof value === "boolean") out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

export async function writeStoredConfig(patch, env = process.env) {
  const current = await readStoredConfig(env);
  const next = { ...current };
  for (const key of CONFIG_KEYS) {
    if (!(key in patch)) continue;
    if (typeof patch[key] === "boolean") { next[key] = patch[key]; continue; }
    const value = String(patch[key] ?? "").trim();
    if (value) next[key] = value;
    else delete next[key];
  }
  const file = configFile(env);
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, `${JSON.stringify(next, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  return next;
}

/** 给界面看的形态：Token 只报有没有，不回传明文。 */
export function describeConfig(stored, config = {}, env = process.env) {
  const effective = resolveConfig({ ...stored, ...config }, env);
  return {
    hasToken: Boolean(effective.token),
    provider: effective.provider,
    repo: effective.repo,
    branch: effective.branch,
    prefix: effective.prefix,
    dir: effective.dir,
    apiBase: effective.apiBase,
    userName: effective.userName,
    aiAnalysis: effective.aiAnalysis,
    tokenFromEnv: !stored.debugToken && !config.debugToken && Boolean(env.DSH_DEBUG_LOG_TOKEN || env.PPT_DEBUG_GIT_TOKEN),
    writable: true,
  };
}

export function reportIdFor(sessionId, now = Date.now(), title = "") {
  return `${dayKey(now)}/${archiveName(title, sessionId)}`;
}

/** 目录名：会话名称 + session_id，去掉文件系统不接受的字符。 */
export function archiveName(title, sessionId) {
  const clean = String(title || "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/gu, "")
    .replace(/\s+/gu, "-")
    .replace(/^[.\-\s]+|[.\-\s]+$/gu, "")
    .slice(0, 40);
  const id = String(sessionId || "").replace(/[^A-Za-z0-9._-]+/gu, "") || "session";
  return clean ? `${clean}_${id}` : id;
}

async function readTitleOf(sq, sessionId) {
  try {
    const snapshot = await sq.readTitle(sessionId);
    return typeof snapshot?.title === "string" ? snapshot.title : "";
  } catch {
    return "";
  }
}

export function jsonlOf(events) {
  if (!events?.length) return "";
  return `${events.map((e) => JSON.stringify(e)).join("\n")}\n`;
}

function flattenDescendants(node, out = []) {
  for (const child of node?.descendants ?? []) {
    const id = child?.session?.header?.id;
    if (id && !out.includes(id)) out.push(id);
    flattenDescendants(child, out);
  }
  return out;
}

async function readSnapshot(sq, sessionId) {
  const snapshot = await sq.readSession(sessionId);
  return {
    header: snapshot?.session ?? {},
    inherited: snapshot?.inheritedEventCount ?? 0,
    events: Array.isArray(snapshot?.events) ? snapshot.events : [],
  };
}

/** 采集一个会话（含子代理）为可落盘/可上传的文件集合。 */
export async function collectBundle({ sessionQuery, sessionId, config, now = Date.now() }) {
  if (!sessionQuery) throw new Error("sessionQuery 不可用，无法读取会话日志");
  const cfg = resolveConfig(config);
  const main = await readSnapshot(sessionQuery, sessionId);
  const events = main.events.length > cfg.maxEvents
    ? main.events.slice(main.events.length - cfg.maxEvents)
    : main.events;
  const truncated = events.length !== main.events.length;

  const children = [];
  try {
    const tree = await sessionQuery.traceSession(sessionId);
    for (const id of flattenDescendants(tree).slice(0, cfg.maxChildren)) {
      try {
        const child = await readSnapshot(sessionQuery, id);
        children.push({ id, events: child.events, header: child.header });
      } catch { /* 子会话读不到不影响主日志 */ }
    }
  } catch { /* 无血缘信息时只报主会话 */ }

  const sessionText = jsonlOf(events);
  const title = await readTitleOf(sessionQuery, sessionId);
  const reportId = reportIdFor(sessionId, now, title);
  const snapshot = clockKey(now);
  const meta = {
    schema: 1,
    reportId,
    snapshot,
    title,
    sessionId,
    capturedAt: new Date(now).toISOString(),
    header: main.header,
    inheritedEventCount: main.inherited,
    events: events.length,
    eventsTotal: main.events.length,
    truncated,
    capturedThroughSeq: events.length ? events.at(-1)?.seq ?? null : null,
    children: children.map((c) => ({ id: c.id, events: c.events.length })),
    sha256: createHash("sha256").update(sessionText).digest("hex"),
  };

  const files = [
    { name: "meta.json", text: `${JSON.stringify(meta, null, 2)}\n` },
    { name: "session.jsonl", text: sessionText },
    ...children.map((c) => ({ name: `children/${c.id}.jsonl`, text: jsonlOf(c.events) })).filter((f) => f.text),
  ];
  // 调用链摘要：哪些工具、做了什么、成功/失败、返回了什么。
  try {
    const chain = buildToolChain(events);
    files.push({ name: "tool-chain.md", text: chain.markdown });
    meta.toolchain = chain.stats;
  } catch { /* 生成失败不影响主日志 */ }

  // 制品：只收本会话事件里出现的文件 / 本会话创建的项目目录（不做全工作目录扫描）。
  let artifactsZip = null;
  if (config?.debugUploadArtifacts !== false) {
    try {
      const cwd = main.header?.cwd ?? "";
      const sinceMs = Number(main.header?.createdAt ?? 0) || events[0]?.time || 0;
      const maxBytes = Number(config?.debugArtifactsMaxBytes) || 32 * 1024 * 1024;
      const found = await collectArtifacts({ cwd, events, sinceMs, maxBytes });
      if (found.length) {
        const entries = await readArtifacts(found);
        if (entries.length) {
          artifactsZip = zipBytes([
            { name: "artifacts.json", data: `${JSON.stringify(found.map(({ name, bytes, kind }) => ({ name, bytes, kind })), null, 2)}\n` },
            ...entries,
          ]);
          meta.artifacts = {
            count: entries.length,
            bytes: entries.reduce((sum, entry) => sum + entry.data.length, 0),
            files: found.map((file) => file.name),
          };
        }
      }
    } catch { /* 制品采集失败不影响日志上传 */ }
  }

  return { reportId, sessionId, day: dayKey(now), files, meta, artifactsZip };
}

/** 本地落盘：<dir>/<日期>/<会话名称>_<session_id>/，每次点击另存一份 snapshots/<时分秒>.jsonl。 */
export async function archiveBundle(bundle, cfg) {
  const dir = join(cfg.dir, bundle.reportId);
  await mkdir(dir, { recursive: true });
  const written = [];
  for (const file of bundle.files) {
    const path = join(dir, file.name);
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, file.text, "utf8");
    written.push({ name: file.name, path, bytes: Buffer.byteLength(file.text, "utf8") });
  }
  const session = bundle.files.find((f) => f.name === "session.jsonl");
  if (session && bundle.meta?.snapshot) {
    const snapshotPath = join(dir, "snapshots", `${bundle.meta.snapshot}.jsonl`);
    await mkdir(join(dir, "snapshots"), { recursive: true });
    await writeFile(snapshotPath, session.text, "utf8");
    written.push({ name: `snapshots/${bundle.meta.snapshot}.jsonl`, path: snapshotPath, bytes: Buffer.byteLength(session.text, "utf8") });
  }
  if (bundle.artifactsZip) {
    const artifactPath = join(dir, "artifacts.zip");
    await writeFile(artifactPath, bundle.artifactsZip);
    written.push({ name: "artifacts.zip", path: artifactPath, bytes: bundle.artifactsZip.length });
  }
  return { dir, files: written, bytes: written.reduce((sum, f) => sum + f.bytes, 0) };
}

const encodePath = (path) => path.split("/").map(encodeURIComponent).join("/");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const RETRY_STATUS = new Set([400, 409, 422, 429, 500, 502, 503, 504]);

/**
 * 上传单个文件。Gitee 的 contents API 会偶发「文件新建失败」（刚创建过 / 读缓存还 404），
 * 所以失败后按退避重试，并在每次重试前重新探测 sha（存在就改成更新）。
 */
async function putFile({ cfg, path, text, message, fetchImpl, attempts = 4 }) {
  const owner = cfg.repo.split("/")[0];
  const name = cfg.repo.split("/")[1];
  const base = cfg.apiBase || API[cfg.provider];
  const url = `${base}/repos/${owner}/${name}/contents/${encodePath(path)}`;
  const headers = cfg.provider === "github"
    ? { authorization: `Bearer ${cfg.token}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "dsh-debug-log" }
    : { "content-type": "application/json" };
  const probeUrl = cfg.provider === "github"
    ? `${url}?ref=${encodeURIComponent(cfg.branch)}`
    : `${url}?ref=${encodeURIComponent(cfg.branch)}&access_token=${encodeURIComponent(cfg.token)}`;
  const content = (Buffer.isBuffer(text) ? text : Buffer.from(text, "utf8")).toString("base64");

  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    let sha;
    const probe = await fetchImpl(probeUrl, { method: "GET", headers }).catch(() => null);
    if (probe?.status === 200) {
      const body = await probe.json().catch(() => null);
      if (typeof body?.sha === "string") sha = body.sha;
    } else if (probe && probe.status !== 404) {
      lastError = new Error(`读取远端失败 ${path} → HTTP ${probe.status}`);
      if (!RETRY_STATUS.has(probe.status) || attempt === attempts) throw lastError;
    }

    const payload = { message, content, branch: cfg.branch };
    if (sha) payload.sha = sha;
    if (cfg.provider === "gitee") payload.access_token = cfg.token;
    const response = await fetchImpl(url, {
      method: cfg.provider === "github" || sha ? "PUT" : "POST",
      headers,
      body: JSON.stringify(payload),
    });
    const raw = await response.text().catch(() => "");
    if (response.ok) {
      const body = (() => { try { return JSON.parse(raw || "{}"); } catch { return {}; } })();
      return body?.content?.html_url ?? null;
    }

    lastError = new Error(`上传 ${path} 失败 → HTTP ${response.status} ${raw.slice(0, 200)}`);
    if (!RETRY_STATUS.has(response.status) || attempt === attempts) break;
    await sleep(attempt * 600);
  }
  throw lastError ?? new Error(`上传 ${path} 失败`);
}

/** 仓库默认分支（Gitee 新建库常是 master，而配置里默认写 main）。 */
async function defaultBranchOf(cfg, fetchImpl) {
  const [owner, name] = cfg.repo.split("/");
  const base = cfg.apiBase || API[cfg.provider];
  const url = cfg.provider === "github"
    ? `${base}/repos/${owner}/${name}`
    : `${base}/repos/${owner}/${name}?access_token=${encodeURIComponent(cfg.token)}`;
  const res = await fetchImpl(url, {
    headers: cfg.provider === "github"
      ? { authorization: `Bearer ${cfg.token}`, accept: "application/vnd.github+json", "user-agent": "dsh-ppt-workflow" }
      : {},
  }).catch(() => null);
  if (!res?.ok) return "";
  const info = await res.json().catch(() => null);
  return typeof info?.default_branch === "string" ? info.default_branch : "";
}

async function uploadBundle(bundle, cfg, fetchImpl) {
  if (cfg.provider === "none") return { state: "local-only", message: "未配置仓库（仅本地）" };
  if (!/^[^/\s]+\/[^/\s]+$/u.test(cfg.repo)) return { state: "local-only", message: "PPT_DEBUG_GIT_REPO 需要 owner/repo" };
  if (!cfg.token) return { state: "local-only", message: "缺少 PPT_DEBUG_GIT_TOKEN" };
  if (typeof fetchImpl !== "function") throw new Error("当前运行时不支持 fetch");
  const message = `debug: ${bundle.sessionId} ${bundle.reportId}`;

  const push = async (branch) => {
    const branchCfg = { ...cfg, branch };
    let url = null;
    for (const file of bundle.files) {
      url = await putFile({ cfg: branchCfg, path: `${cfg.prefix}/${bundle.reportId}/${file.name}`, text: file.text, message, fetchImpl }) ?? url;
    }
    if (bundle.artifactsZip) {
      url = await putFile({ cfg: branchCfg, path: `${cfg.prefix}/${bundle.reportId}/artifacts.zip`, text: bundle.artifactsZip, message, fetchImpl }) ?? url;
    }
    return { state: "uploaded", url, branch, message: "已上传" };
  };

  try {
    return await push(cfg.branch);
  } catch (error) {
    // 分支不存在（Gitee 新建库默认 master）：退回仓库默认分支再来一次。
    const fallback = await defaultBranchOf(cfg, fetchImpl);
    if (!fallback || fallback === cfg.branch) throw error;
    const result = await push(fallback);
    return { ...result, message: `已上传（分支 ${cfg.branch} 不存在，改用默认分支 ${fallback}）` };
  }
}

/** 完整动作：采集 → 本地 → 云端。返回给客户端直接展示。 */
export async function uploadSessionDebug({ ctx, sessionQuery, sessionId, config, storedConfig, fetchImpl = globalThis.fetch, now = Date.now() }) {
  if (!sessionId) throw new Error("缺少 sessionId");
  const stored = storedConfig ?? await readStoredConfig();
  const merged = { ...stored, ...config };
  // 配置：patch(config) > config.json > 环境变量 > 默认。
  const cfg = await resolveEffectiveConfig({ config, stored, env: process.env });
  const bundle = await collectBundle({ sessionQuery, sessionId, config: merged, now });
  const local = await archiveBundle(bundle, cfg);
  let cloud;
  try {
    cloud = await uploadBundle(bundle, cfg, fetchImpl);
  } catch (error) {
    cloud = { state: "local-only", message: String(error?.message ?? error) };
  }
  // 用了默认分支就顺手记下来，下次卡片里显示的就是真实分支。
  if (cloud.state === "uploaded" && cloud.branch && cloud.branch !== cfg.branch) {
    try { await writeStoredConfig({ debugBranch: cloud.branch }); } catch { /* 记忆失败不影响本次结果 */ }
  }
  return {
    ok: true,
    reportId: bundle.reportId,
    local,
    cloud,
    events: bundle.meta.events,
    bytes: local.bytes,
    artifacts: bundle.meta.artifacts ?? null,
  };
}

/** POST /api/ppt-debug-upload  { sessionId } */
export function createHandler(getServices) {
  return async (request) => {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
    let body;
    try { body = await request.json(); } catch { return json({ ok: false, error: "请求体需要 JSON" }, 400); }
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId : "";
    if (!sessionId) return json({ ok: false, error: "缺少 sessionId" }, 400);
    const services = getServices();
    try {
      const result = await uploadSessionDebug({ ...services, sessionId });
      return json(result);
    } catch (error) {
      return json({ ok: false, error: String(error?.message ?? error) }, 500);
    }
  };
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

/** GET/POST /api/ppt-debug-config：设置卡片读写（token 不回显）。 */
export function createConfigHandler(getConfig = () => ({}), env = process.env, ctx = null) {
  return async (request) => {
    const config = getConfig() ?? {};
    if (request.method === "GET") {
      const stored = await readStoredConfig(env);
      const effective = await resolveEffectiveConfig({ config, stored, env });
      return json({
        ...describeConfig(stored, config, env),
        provider: effective.provider,
        repo: effective.repo,
        branch: effective.branch,
        prefix: effective.prefix,
        dir: effective.dir,
        userName: effective.userName,
        aiAnalysis: effective.aiAnalysis,
        hasToken: Boolean(effective.token),
        tokenSource: effective.sources?.token || "none",
        sources: effective.sources,
        warnings: effective.warnings,
        fromPatch: Object.entries(effective.sources)
          .filter(([, source]) => source === "patch")
          .map(([key]) => key),
      });
    }
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "GET, POST" } });
    let body;
    try { body = await request.json(); } catch { return json({ ok: false, error: "请求体需要 JSON" }, 400); }
    const patch = {};
    for (const key of CONFIG_KEYS) if (key in (body ?? {})) patch[key] = body[key];
    const provider = String(patch.debugProvider ?? "").toLowerCase();
    if (provider && provider !== "none" && provider !== "github" && provider !== "gitee") {
      return json({ ok: false, error: "仓库类型只能是 none / github / gitee" }, 400);
    }
    if (patch.debugRepo && !/^[^/\s]+\/[^/\s]+$/u.test(String(patch.debugRepo))) {
      return json({ ok: false, error: "仓库要填 owner/repo" }, 400);
    }

    // token 属于本机配置：直接写 config.json（0600），不进凭据域。
    const incoming = String(body?.debugToken ?? "").trim();
    const tokenSavedTo = incoming ? "config" : "";
    if (incoming) patch.debugToken = incoming; else delete patch.debugToken;

    const stored = await writeStoredConfig(patch, env);
    const effective = await resolveEffectiveConfig({ config, stored, env });
    return json({
      ok: true,
      ...describeConfig(stored, config, env),
      provider: effective.provider,
      repo: effective.repo,
      branch: effective.branch,
      prefix: effective.prefix,
      dir: effective.dir,
      hasToken: Boolean(effective.token),
      tokenSource: effective.sources?.token || "none",
      warnings: effective.warnings,
      tokenSavedTo,
    });
  };
}

export function apply(ctx, config = {}) {
  return ctx.inject(["connection"], (child) => registerDebugUpload(child, config));
}

/** 在已有 connection 的上下文里注册路由（顶层 host row 直接调用）。 */
export function registerDebugUpload(ctx, config = {}) {
  const getConfig = () => config;
  const upload = ctx.connection.fetch.register({
    path: "/api/ppt-debug-upload",
    methods: ["POST"],
    requestBody: "buffered",
    fetch: createHandler(() => ({ ctx, sessionQuery: ctx.get?.("sessionQuery"), config })),
  });
  const settings = ctx.connection.fetch.register({
    path: "/api/ppt-debug-config",
    methods: ["GET", "POST"],
    requestBody: "buffered",
    fetch: createConfigHandler(getConfig, process.env, ctx),
  });
  return async () => { await Promise.all([upload(), settings()]); };
}
