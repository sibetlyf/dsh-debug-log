/**
 * 问题反馈：把一次「用户反馈」整理成 issue（流程/UI 两类），并连同附件一起上传。
 *
 * 流程：必填描述 → 采集会话原始日志 → 收集附件（UI 类必带截图；项目里最近的部署 zip 自动带上）
 *      → 上传到 <前缀>/issues/<日期-会话id>/ → 建 issue（正文含用户、版本号、类型、附件链接）
 *      → 把 issue 编号/链接写回本地 issue.json。
 *
 * 用户身份：配置 debugUserName > 环境变量 PPT_DEBUG_USER > 公网 IP（自动获取）> 局域网 IP > 系统用户名。
 */
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

import { collectBundle, archiveBundle, readStoredConfig, resolveConfig } from "./debug-upload.mjs";
import { captureForFeedback, captureScreen } from "./screen.mjs";
import { analyzeIssue } from "./analysis.mjs";
import { resolveEffectiveConfig } from "./settings.mjs";
import { collectVersions } from "./versions.mjs";
import { exportSessionLogZip } from "./dsh-export.mjs";
import { buildNativeSessionLog } from "./native-fallback.mjs";
import { unzipEntries, zipBytes } from "./zip.mjs";

const API = { github: "https://api.github.com", gitee: "https://gitee.com/api/v5" };
const MAX_EXTRA_BYTES = 40 * 1024 * 1024;
const KINDS = {
  flow: "流程问题",
  task: "任务结果",
  follow: "指令理解与遵循",
  ui: "UI 问题",
  perf: "稳定性和速度",
  cost: "资源使用与费用",
  security: "安全隐私与权限",
  other: "其他",
};

async function versionOf() {
  try {
    const file = fileURLToPath(new URL("../package.json", import.meta.url));
    const pkg = JSON.parse(await readFile(file, "utf8"));
    return `${pkg.name}@${pkg.version}`;
  } catch {
    return "unknown";
  }
}

const IP_SOURCES = ["https://myip.ipip.net", "https://api.ipify.org", "https://ifconfig.me/ip", "https://ipinfo.io/ip"];
let ipCache = { at: 0, ip: "" };

/** 公网出口 IP（失败返回空串），进程内缓存 10 分钟。 */
export async function publicIp({ fetchImpl = globalThis.fetch, timeoutMs = 2500, ttlMs = 10 * 60_000, now = Date.now() } = {}) {
  if (ipCache.ip && now - ipCache.at < ttlMs) return ipCache.ip;
  for (const url of IP_SOURCES) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(new Error("ip timeout")), timeoutMs) : null;
    try {
      const res = await fetchImpl(url, { headers: { accept: "text/plain" }, ...(controller ? { signal: controller.signal } : {}) });
      if (!res?.ok) continue;
      const text = String(await res.text()).trim();
      const match = text.match(/\b(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-fA-F]{0,4}(?::[0-9a-fA-F]{0,4}){2,7})\b/u);
      if (match) {
        ipCache = { at: now, ip: match[0] };
        return match[0];
      }
    } catch { /* 换下一个源 */ } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return "";
}

/** 本机局域网 IPv4（公网 IP 拿不到时的兜底）。 */
export function localIp() {
  try {
    for (const items of Object.values(os.networkInterfaces())) {
      for (const item of items ?? []) {
        if (item.family === "IPv4" && !item.internal) return item.address;
      }
    }
  } catch { /* 忽略 */ }
  return "";
}

/** 提出人：显式配置 > 环境变量 > 公网 IP（自动）> 局域网 IP > 系统用户名。 */
export async function userNameOf(cfg = {}, env = process.env, options = {}) {
  const explicit = String(cfg.userName || cfg.debugUserName || env.PPT_DEBUG_USER || "").trim();
  if (explicit) return explicit;
  const ip = options.ip !== undefined ? options.ip : await publicIp(options);
  if (ip) return ip;
  const lan = options.lanIp !== undefined ? options.lanIp : localIp();
  if (lan) return lan;
  return String(env.USERNAME || env.USER || "").trim() || "anonymous";
}

const pad = (n) => String(n).padStart(2, "0");
function stamp(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function issueSlug(sessionId, now) {
  const d = new Date(now);
  const id = String(sessionId || "").replace(/[^A-Za-z0-9._-]+/gu, "").slice(-12) || "session";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${id}`;
}

/** 项目目录里最近的 zip（导出产物），找不到就返回 null。 */
export async function latestProjectZip(directory) {
  if (!directory) return null;
  const found = [];
  try {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!entry.isFile() || !/\.zip$/iu.test(entry.name)) continue;
      const full = join(directory, entry.name);
      const info = await stat(full);
      if (info.size > MAX_EXTRA_BYTES) continue;
      found.push({ path: full, name: entry.name, size: info.size, mtime: info.mtimeMs });
    }
  } catch {
    return null;
  }
  if (!found.length) return null;
  // 同一毫秒写入时按名字倒序，保证结果稳定
  found.sort((a, b) => b.mtime - a.mtime || (a.name < b.name ? 1 : -1));
  return found[0];
}

function decodeBase64(input) {
  const text = String(input || "");
  const comma = text.indexOf(",");
  const body = text.startsWith("data:") && comma >= 0 ? text.slice(comma + 1) : text;
  return Buffer.from(body, "base64");
}

async function uploadBytes({ cfg, path, bytes, message, fetchImpl }) {
  const [owner, name] = cfg.repo.split("/");
  const base = cfg.apiBase || API[cfg.provider];
  const url = `${base}/repos/${owner}/${name}/contents/${path.split("/").map(encodeURIComponent).join("/")}`;
  const headers = cfg.provider === "github"
    ? { authorization: `Bearer ${cfg.token}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "dsh-ppt-workflow" }
    : { "content-type": "application/json" };
  const payload = { message, content: bytes.toString("base64"), branch: cfg.branch };
  if (cfg.provider === "gitee") payload.access_token = cfg.token;
  const response = await fetchImpl(url, { method: cfg.provider === "github" ? "PUT" : "POST", headers, body: JSON.stringify(payload) });
  const raw = await response.text().catch(() => "");
  if (!response.ok) {
    // 已存在则取 sha 后更新
    if (response.status === 422 || response.status === 400) {
      const probe = await fetchImpl(
        `${url}?ref=${encodeURIComponent(cfg.branch)}${cfg.provider === "gitee" ? `&access_token=${encodeURIComponent(cfg.token)}` : ""}`,
        { headers },
      );
      const info = probe.ok ? await probe.json().catch(() => null) : null;
      if (info?.sha) {
        const retry = await fetchImpl(url, {
          method: "PUT",
          headers,
          body: JSON.stringify({ ...payload, sha: info.sha }),
        });
        const retryRaw = await retry.text().catch(() => "");
        if (retry.ok) return rawUrl(cfg, path);
        throw new Error(`上传 ${path} 失败 → HTTP ${retry.status} ${retryRaw.slice(0, 200)}`);
      }
    }
    throw new Error(`上传 ${path} 失败 → HTTP ${response.status} ${raw.slice(0, 200)}`);
  }
  return rawUrl(cfg, path);
}

/** 仓库默认分支（配置写错分支时用）。 */
async function defaultBranch(cfg, fetchImpl) {
  const [owner, name] = cfg.repo.split("/");
  const base = cfg.apiBase || API[cfg.provider];
  const url = `${base}/repos/${owner}/${name}` + (cfg.provider === "gitee" ? `?access_token=${encodeURIComponent(cfg.token)}` : "");
  const res = await fetchImpl(url, {
    headers: cfg.provider === "github"
      ? { authorization: `Bearer ${cfg.token}`, accept: "application/vnd.github+json", "user-agent": "dsh-ppt-workflow" }
      : {},
  }).catch(() => null);
  if (!res?.ok) return "";
  const info = await res.json().catch(() => null);
  return typeof info?.default_branch === "string" ? info.default_branch : "";
}

/** 上传并对“分支不存在”自愈：换默认分支重试一次。 */
async function uploadWithBranchFallback(args) {
  try {
    return await uploadBytes(args);
  } catch (error) {
    if (!/分支/iu.test(String(error?.message ?? ""))) throw error;
    const fallback = await defaultBranch(args.cfg, args.fetchImpl);
    if (!fallback || fallback === args.cfg.branch) throw error;
    return uploadBytes({ ...args, cfg: { ...args.cfg, branch: fallback } });
  }
}

/** 读仓库里一个文本文件（不存在返回 null）。 */
async function readRemoteText(cfg, path, fetchImpl) {
  const [owner, name] = cfg.repo.split("/");
  const base = cfg.apiBase || API[cfg.provider];
  const url = `${base}/repos/${owner}/${name}/contents/${path.split("/").map(encodeURIComponent).join("/")}`
    + `?ref=${encodeURIComponent(cfg.branch)}${cfg.provider === "gitee" ? `&access_token=${encodeURIComponent(cfg.token)}` : ""}`;
  const headers = cfg.provider === "github"
    ? { authorization: `Bearer ${cfg.token}`, accept: "application/vnd.github+json", "user-agent": "dsh-ppt-workflow" }
    : {};
  const res = await fetchImpl(url, { headers });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  if (typeof data?.content !== "string") return null;
  return Buffer.from(data.content, "base64").toString("utf8");
}

function rawUrl(cfg, path) {  const [owner, name] = cfg.repo.split("/");
  return cfg.provider === "github"
    ? `https://raw.githubusercontent.com/${owner}/${name}/${cfg.branch}/${path}`
    : `https://gitee.com/${owner}/${name}/raw/${cfg.branch}/${path}`;
}

function blobUrl(cfg, path) {
  const [owner, name] = cfg.repo.split("/");
  return cfg.provider === "github"
    ? `https://github.com/${owner}/${name}/blob/${cfg.branch}/${path}`
    : `https://gitee.com/${owner}/${name}/blob/${cfg.branch}/${path}`;
}

/** 网页版新建 issue 的链接（标题/正文预填）：API 写不了时让用户点一下。 */
function newIssueUrl(cfg, title, body) {
  const [owner, name] = cfg.repo.split("/");
  const base = cfg.provider === "github"
    ? `https://github.com/${owner}/${name}/issues/new`
    : `https://gitee.com/${owner}/${name}/issues/new`;
  return `${base}?${new URLSearchParams({ title, body }).toString()}`;
}

async function createIssueRequest({ cfg, title, body, labels, fetchImpl }) {
  const [owner, name] = cfg.repo.split("/");
  const base = cfg.apiBase || API[cfg.provider];
  // Gitee 的 issue 写入路径是「只有 owner」：/repos/{owner}/issues，仓库名放在 repo 字段里。
  // 写成 /repos/{owner}/{repo}/issues 会 404 project or enterprise（已实测）。
  const url = cfg.provider === "gitee"
    ? `${base}/repos/${owner}/issues`
    : `${base}/repos/${owner}/${name}/issues`;
  const headers = cfg.provider === "github"
    ? { authorization: `Bearer ${cfg.token}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "dsh-ppt-workflow" }
    : { "content-type": "application/json" };
  const post = async (withLabels) => {
    const payload = { title, body };
    if (withLabels) payload.labels = labels;
    if (cfg.provider === "gitee") {
      payload.access_token = cfg.token;
      payload.repo = name;
      payload.security_hole = "false";
    }
    const res = await fetchImpl(url, { method: "POST", headers, body: JSON.stringify(payload) });
    return { res, raw: await res.text().catch(() => "") };
  };

  let { res, raw } = await post(true);
  // 两家都可能因为 label 不存在/不合法拒绝（Gitee: labels is invalid；GitHub: 422）；去掉标签再来一次。
  if (!res.ok && /label/iu.test(raw)) ({ res, raw } = await post(false));
  if (!res.ok) throw new Error(`创建 issue 失败 → HTTP ${res.status} ${raw.slice(0, 300)}`);
  const data = JSON.parse(raw || "{}");
  return {
    number: data.number ?? data.iid ?? null,
    url: data.html_url ?? data.web_url ?? "",
    title: data.title ?? title,
  };
}

/** 在 issue 下补一条评论（异步分析结果用）。Gitee 的评论路径用的是「带仓库」的那种。 */
async function commentIssue({ cfg, number, body, fetchImpl }) {
  if (!number) return null;
  const [owner, name] = cfg.repo.split("/");
  const base = cfg.apiBase || API[cfg.provider];
  const url = `${base}/repos/${owner}/${name}/issues/${number}/comments`;
  const headers = cfg.provider === "github"
    ? { authorization: `Bearer ${cfg.token}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "dsh-ppt-workflow" }
    : { "content-type": "application/json" };
  const payload = cfg.provider === "gitee" ? { access_token: cfg.token, body } : { body };
  const res = await fetchImpl(url, { method: "POST", headers, body: JSON.stringify(payload) });
  if (!res.ok) throw new Error(`评论失败 → HTTP ${res.status}`);
  return true;
}

/** 异步 AI 排查：生成 → 上传 analysis.md → 回到 issue 里评论。任何一步失败只记录。 */
async function runAnalysis({ ctx, cfg, dir, description, kind, toolChain, version, issue, fetchImpl, local, analyze }) {
  const stampNow = new Date().toISOString();
  try {
    const markdown = await analyze({ ctx, description, kind, toolChain, version });
    const path = `${dir}/analysis.md`;
    const url = await uploadWithBranchFallback({
      cfg, path, bytes: Buffer.from(`# AI 排查建议\n\n${markdown}\n`, "utf8"),
      message: `analysis: ${description.slice(0, 50)}`, fetchImpl,
    });
    let commented = false;
    try {
      const ok = await commentIssue({ cfg, number: issue?.number, body: `### AI 排查建议\n\n${markdown}\n\n[analysis.md](${blobUrl(cfg, path)})`, fetchImpl });
      commented = Boolean(ok);
    } catch { /* 评论失败不影响文件 */ }
    const file = join(local.dir, "analysis.json");
    await writeFile(file, `${JSON.stringify({ at: stampNow, url, commented, markdown }, null, 2)}\n`, "utf8");
    return { ok: true, url, commented };
  } catch (error) {
    try {
      await writeFile(join(local.dir, "analysis.json"), `${JSON.stringify({ at: stampNow, error: String(error?.message ?? error) }, null, 2)}\n`, "utf8");
    } catch { /* ignore */ }
    return { ok: false, error: String(error?.message ?? error) };
  }
}

/**
 * 提交一条反馈。返回 {issue, files, local, meta}。
 * @param {object} args
 * @param {string} args.description 必填：问题是什么
 * @param {'flow'|'ui'} args.kind
 * @param {string} [args.screenshot] 手动补的截图（dataURL 或纯 base64）
 * @param {string} [args.autoScreenshot] 预览确认过的整屏/卡片截图（dataURL 或纯 base64）
 * @param {string} [args.sessionId]
 */
/** 默认截图：DSH 窗口优先，退整屏；返回 PNG 字节或 null。 */
async function defaultCapture() {
  const shot = await captureForFeedback().catch(() => null);
  return shot?.bytes ?? null;
}

export async function submitIssue({ ctx, sessionQuery, sessionId, description, kind, screenshot, screenshots, autoScreenshot, deckScreenshot, config, storedConfig, fetchImpl = globalThis.fetch, capture = defaultCapture, analyze = analyzeIssue, nativeExport = exportSessionLogZip, now = Date.now(), env = process.env, extraFiles = [], nativeSessionLog = null }) {
  const text = String(description || "").trim();
  if (!text) throw new Error("请先写一句话说明问题是什么");
  const type = String(kind || "").trim();
  if (!KINDS[type]) throw new Error("问题类型只能是：流程问题 / 任务结果 / 指令理解与遵循 / UI 问题 / 稳定性和速度 / 资源使用与费用 / 安全隐私与权限 / 其他");

  const stored = storedConfig ?? await readStoredConfig();
  const merged = { ...stored, ...config };
  // 配置：patch(config) > config.json > 环境变量 > 默认；缺项只记警告，不阻塞。
  const cfg = await resolveEffectiveConfig({ config, stored, env });
  const versions = await collectVersions({ env });
  const uploader = cfg.provider !== "none" && cfg.token && /^[^/\s]+\/[^/\s]+$/u.test(cfg.repo);

  // 截图只对 UI 问题强制：流程问题不传就完全不带图（也不额外截屏）。
  // screenshots 支持一次粘贴多张（数组），screenshot 保留给旧调用方。
  const pasted = [
    ...(Array.isArray(screenshots) ? screenshots : []),
    ...(screenshot ? [screenshot] : []),
  ].map((item) => (item ? decodeBase64(item) : null)).filter((item) => item?.length).slice(0, 6);

  const autoShot = autoScreenshot
    ? decodeBase64(autoScreenshot)
    : type === "ui" ? await capture().catch(() => null) : null;
  const manualShots = pasted;
  const deckShot = deckScreenshot ? decodeBase64(deckScreenshot) : null;
  if (type === "ui" && !manualShots.length && !autoShot && !deckShot) throw new Error("UI 问题需要一张截图（自动截图失败，请手动附一张）");

  const bundle = await collectBundle({ sessionQuery, sessionId, config: merged, now });
  const local = await archiveBundle(bundle, cfg);
  const tempDir = join(local.dir, "attachments");
  await mkdir(tempDir, { recursive: true });

  // 复用 DSH 自己的「下载 session 日志」：同一个 ZIP、同一个命名，一起传上去。
  let nativeLog = null;
  let nativeLogError = "";
  // 1) 客户端直接调 /api/session.export 拿到的 ZIP（和三点菜单同一条路，带浏览器登录态，最可靠）
  if (nativeSessionLog?.data) {
    try {
      const bytes = Buffer.from(String(nativeSessionLog.data), "base64");
      if (bytes.length > 22 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
        nativeLog = { name: String(nativeSessionLog.name || `dsh-session-${sessionId}.zip`), bytes, source: "client" };
      } else {
        nativeLogError = "客户端提交的原生日志不是有效 ZIP";
      }
    } catch (error) {
      nativeLogError = `客户端原生日志解码失败：${String(error?.message ?? error)}`;
    }
  }
  // 2) 宿主内部调用导出接口
  if (!nativeLog?.bytes) {
    try {
      nativeLog = await nativeExport({ ctx, sessionId });
    } catch (error) {
      nativeLogError ||= String(error?.message ?? error);
    }
  }
  // 3) 最后用会话事件自己拼一个同结构的包
  if (!nativeLog?.bytes) {
    try {
      nativeLog = await buildNativeSessionLog({ sessionQuery, sessionId, env });
    } catch (error) {
      nativeLogError ||= String(error?.message ?? error);
    }
  }
  if (nativeLog?.bytes) {
    try { await writeFile(join(local.dir, nativeLog.name), nativeLog.bytes); } catch { /* 本地留存失败不影响上传 */ }
  }

  const extras = [];
  if (autoShot) {
    const path = join(tempDir, "screen.png");
    await writeFile(path, autoShot);
    extras.push({ name: "screen.png", path, bytes: autoShot.length, inline: true });
  }
  if (deckShot) {
    const path = join(tempDir, "deck-page.png");
    await writeFile(path, deckShot);
    extras.push({ name: "deck-page.png", path, bytes: deckShot.length, inline: true });
  }
  if (manualShots.length) {
    for (const [index, bytes] of manualShots.entries()) {
      const name = index === 0 ? "screenshot.png" : `screenshot-${index + 1}.png`;
      const path = join(tempDir, name);
      await writeFile(path, bytes);
      extras.push({ name, path, bytes: bytes.length, inline: true });
    }
  }
  const zip = await latestProjectZip(bundle.meta?.header?.cwd);
  if (zip) extras.push({ name: "deck.zip", path: zip.path, bytes: zip.size, source: zip.path });

  const version = await versionOf();
  const user = await userNameOf(cfg, env, { fetchImpl });
  const meta = {
    schema: 1,
    createdAt: new Date(now).toISOString(),
    sessionId,
    title: bundle.meta.title,
    kind: type,
    kindLabel: KINDS[type],
    description: text,
    user,
    version,
    provider: cfg.provider,
    repo: cfg.repo,
    files: [],
    issue: null,
  };

  if (!uploader) {
    meta.upload = { state: "local-only", message: "未配置仓库或缺少令牌，反馈只保存在本地" };
    await writeFile(join(local.dir, "issue.json"), `${JSON.stringify(meta, null, 2)}\n`, "utf8");
    return { ok: true, local, meta, issue: null, state: "local-only", message: meta.upload.message };
  }

  const slug = await issueSlug(sessionId, now);
  const dir = `${cfg.prefix}/issues/${slug}`;
  const uploaded = [];
  try {
    // 所有东西打成一个 zip：日志、meta、子会话、截图、项目导出 zip。
    const entries = [
      { name: "issue.json", data: `${JSON.stringify({ description: text, kind: type, user, version, sessionId, createdAt: new Date(now).toISOString() }, null, 2)}\n` },
      ...bundle.files.map((file) => ({ name: file.name, data: Buffer.from(file.text, "utf8") })),
    ];
    const imageExtras = extras.filter((item) => /^(screen|deck-page|screenshot)(-\d+)?\.png$/u.test(item.name));
    for (const image of imageExtras) entries.push({ name: image.name, data: await readFile(image.path) });
    const deckExtra = extras.find((item) => item.name === "deck.zip");
    if (deckExtra) entries.push({ name: "deck.zip", data: await readFile(deckExtra.path) });
    // 本会话的制品（pptx / 生成图）：和日志一起放进整包，另外单独上传一份方便直接下载。
    if (bundle.artifactsZip) entries.push({ name: "artifacts.zip", data: bundle.artifactsZip });

    // 可选：宿主其它插件提供的能力产物（例如 PPT 插件的改稿时间线、交付记录）。
    if (extraFiles?.length) {
      for (const file of extraFiles) {
        if (!file?.name || file.data == null) continue;
        if (entries.some((existing) => existing.name === file.name)) continue;
        entries.push({ name: file.name, data: Buffer.isBuffer(file.data) ? file.data : Buffer.from(String(file.data), "utf8") });
      }
    }

    // 把 DSH 原生会话日志 ZIP 的内容（session.v4.jsonl、media/、subagents/…）并进来，
    // 这样 feedback.zip 与三点菜单下载的内容一致，不用再解压另一个包。
    if (nativeLog?.bytes) {
      try {
        const merged = [];
        for (const entry of unzipEntries(nativeLog.bytes)) {
          if (entries.some((existing) => existing.name === entry.name)) continue;
          entries.push(entry);
          merged.push(entry.name);
        }
        meta.nativeSessionLog = { name: nativeLog.name, entries: merged.length };
      } catch { /* 合并失败就只用原生 ZIP 单独上传 */ }
    }

    const bundleZip = zipBytes(entries);
    const zipPath = `${dir}/feedback.zip`;
    const zipUrl = await uploadWithBranchFallback({ cfg, path: zipPath, bytes: bundleZip, message: `feedback: ${text.slice(0, 60)}`, fetchImpl });
    uploaded.push({ name: "feedback.zip", url: zipUrl });

    // 制品单独存一份，issue 正文里可以直接点开（不必解 feedback.zip）。
    let artifactsLink = "";
    if (bundle.artifactsZip) {
      const artifactsPath = `${dir}/artifacts.zip`;
      artifactsLink = await uploadWithBranchFallback({
        cfg, path: artifactsPath, bytes: bundle.artifactsZip,
        message: `artifacts: ${meta.artifacts?.count ?? 0} files`, fetchImpl,
      });
      uploaded.push({ name: "artifacts.zip", url: artifactsLink });
    }

    // Gitee 的 issue 不支持直接传附件，正文里给「可点开」的链接：日志、meta、截图各传一份。
    const linkFor = async (file) => {
      if (!file) return "";
      const path = `${dir}/${file.name}`;
      const url = await uploadWithBranchFallback({
        cfg, path, bytes: Buffer.from(file.text, "utf8"),
        message: `feedback ${file.name}: ${text.slice(0, 40)}`, fetchImpl,
      });
      uploaded.push({ name: file.name, url });
      // 用仓库浏览链接：私有库在浏览器里登录后一定能打开（raw 需要 cookie，不带 token 会 404）。
      return blobUrl(cfg, path);
    };
    const sessionLink = await linkFor(bundle.files.find((file) => file.name === "session.jsonl"));
    const metaLink = await linkFor(bundle.files.find((file) => file.name === "meta.json"));
    const chainLink = await linkFor(bundle.files.find((file) => file.name === "tool-chain.md"));
    const chainStats = meta.toolchain ?? bundle.meta?.toolchain;

    const images = [];
    for (const image of imageExtras) {
      const imagePath = `${dir}/${image.name}`;
      const url = await uploadWithBranchFallback({ cfg, path: imagePath, bytes: await readFile(image.path), message: `feedback ${image.name}: ${text.slice(0, 40)}`, fetchImpl });
      uploaded.push({ name: image.name, url });
      images.push({ name: image.name, url });
    }

    // DSH 原生会话日志 ZIP（与三点菜单「下载session日志」同名同内容）。
    let nativeLink = "";
    if (nativeLog?.bytes) {
      const nativePath = `${dir}/${nativeLog.name}`;
      nativeLink = await blobUrl(cfg, nativePath);
      const url = await uploadWithBranchFallback({ cfg, path: nativePath, bytes: nativeLog.bytes, message: `session log: ${nativeLog.name}`, fetchImpl });
      uploaded.push({ name: nativeLog.name, url });
    }
    meta.files = uploaded;
    meta.dshVersion = versions.dsh;
    meta.profile = versions.profile;
    meta.plugins = versions.plugins.map((item) => `${item.name}@${item.version}`);
    if (bundle.meta?.artifacts) meta.artifacts = bundle.meta.artifacts;
    if (nativeLog?.bytes) {
      meta.sessionLog = { name: nativeLog.name, bytes: nativeLog.bytes.length, source: nativeLog.source ?? "route" };
    } else if (nativeLogError) {
      meta.sessionLogError = nativeLogError;
    }

    const lines = [
      `**提出人**：${user}`,
      `**反馈插件**：${version}`,
      `**DSH**：${versions.dsh}（profile：${versions.profile}）`,
      `**类型**：${KINDS[type]}`,
      `**会话**：\`${sessionId}\``,
      `**时间**：${stamp(now)}`,
      "",
      "### 插件版本",
      ...(versions.plugins.length
        ? versions.plugins.map((item) => `- ${item.name}@${item.version}${item.highlight ? "（相关）" : ""}`)
        : ["（读不到 profile 依赖）"]),
      "",
      "### 问题描述",
      text,
      "",
      "### 日志与附件",
      `- DSH 会话日志（同「下载session日志」）：${nativeLink
        ? `[${nativeLog.name}](${nativeLink})${meta.sessionLog?.source === "local-fallback" ? "（宿主未提供导出接口，已用本地事件重建）" : ""}`
        : `（本机未生成原生 ZIP${nativeLogError ? `：${nativeLogError}` : ""}）`}`,
      `- 会话日志：${sessionLink ? `[session.jsonl](${sessionLink})` : "（无）"}`,
      `- 调用链：${chainLink ? `[tool-chain.md](${chainLink})${chainStats ? `（${chainStats.total} 次调用 · 成功 ${chainStats.ok} · 失败 ${chainStats.fail} · ${chainStats.tools} 个工具）` : ""}` : "（无）"}`,
      `- 元信息：${metaLink ? `[meta.json](${metaLink})` : "（无）"}`,
      ...(meta.artifacts?.count
        ? [`- 会话制品：${artifactsLink ? `[artifacts.zip](${artifactsLink})` : "（已打进 feedback.zip）"}（${meta.artifacts.count} 个：${meta.artifacts.files.slice(0, 8).join("、")}${meta.artifacts.files.length > 8 ? "…" : ""}）`]
        : ["- 会话制品：（本会话没有 pptx / 图片类产物）"]),
      `- 整包下载：[feedback.zip](${zipUrl})（含子代理会话、截图与导出 zip；[在仓库里浏览](${blobUrl(cfg, zipPath)})）`,
    ];
    for (const image of images) {
      const label = image.name === "screen.png" ? "DSH 页面截图（自动）"
        : image.name === "deck-page.png" ? "卡片内容（univer 渲染）"
          : "截图（手动补充）";
      lines.push("", `**${label}**`, `![${label}](${image.url})`);
    }

    if (chainStats?.byTool?.length) {
      lines.push("", "### 调用链概览", "", "| 工具 | 次数 | 失败 |", "|---|---|---|");
      for (const tool of chainStats.byTool.slice(0, 10)) {
        lines.push(`| \`${tool.name}\` | ${tool.count} | ${tool.fail || ""} |`);
      }
      if (chainStats.byTool.length > 10) lines.push(`| … 另外 ${chainStats.byTool.length - 10} 个工具 | | |`);
      lines.push("", `完整逐条清单见 tool-chain.md${chainLink ? `（[打开](${chainLink})）` : ""}。`);
    }

    let issue = null;
    let issueError = "";
    try {
      issue = await createIssueRequest({
        cfg,
        title: `[${KINDS[type]}] ${text.slice(0, 60)}`,
        body: lines.join("\n"),
        labels: [KINDS[type]],
        fetchImpl,
      });
    } catch (error) {
      issueError = String(error?.message ?? error);
    }

    if (!issue) {
      // 建 issue 失败：Gitee 个人仓库的 OpenAPI 写不了 issue（读可以，写返回 project or enterprise）。
      // 退化成仓库里的反馈索引：issues/INDEX.md 追加一行，链到整包。
      const indexPath = `${cfg.prefix}/issues/INDEX.md`;
      const row = `| ${stamp(now)} | ${user} | ${KINDS[type]} | ${text.slice(0, 80).replace(/\|/gu, "／")} | ${sessionId} | [feedback.zip](${zipUrl}) |`;
      try {
        const current = await readRemoteText(cfg, indexPath, fetchImpl)
          ?? "# PPT 反馈索引\n\n| 时间 | 提出人 | 类型 | 问题 | 会话 | 附件 |\n|---|---|---|---|---|---|\n";
        await uploadWithBranchFallback({
          cfg, path: indexPath,
          bytes: Buffer.from(`${current.replace(/\s*$/u, "")}\n${row}\n`, "utf8"),
          message: `feedback index: ${text.slice(0, 40)}`, fetchImpl,
        });
        meta.report = { zip: zipPath, url: zipUrl, index: indexPath, error: issueError };
      } catch {
        meta.report = { zip: zipPath, url: zipUrl, error: issueError };
      }
      await writeFile(join(local.dir, "issue.json"), `${JSON.stringify(meta, null, 2)}\n`, "utf8");
      const webUrl = newIssueUrl(cfg, `[${KINDS[type]}] ${text.slice(0, 60)}`, lines.join("\n"));
      return {
        ok: true, local, meta, issue: null, state: "indexed", zip: true, url: zipUrl,
        message: `issue 没建成（${issueError.slice(0, 140)}）。整包和一行记录已登记到 ${indexPath}；也可以点下面的链接在网页上直接开 issue（标题和正文已预填）。`,
        indexUrl: blobUrl(cfg, indexPath),
        webIssueUrl: webUrl,
      };
    }

    meta.issue = issue;
    await writeFile(join(local.dir, "issue.json"), `${JSON.stringify(meta, null, 2)}\n`, "utf8");

    // 可选的 AI 排查：默认关闭；开启后异步跑，不阻塞本次返回。
    let analysisPending = false;
    if (cfg.aiAnalysis) {
      analysisPending = true;
      const chain = bundle.files.find((file) => file.name === "tool-chain.md")?.text ?? "";
      void runAnalysis({
        ctx, cfg, dir, description: text, kind: type, toolChain: chain,
        version, issue, fetchImpl, local, analyze,
      });
    }
    return { ok: true, local, meta, issue, state: "created", zip: true, analysisPending };
  } catch (error) {
    meta.upload = { state: "local-only", message: String(error?.message ?? error) };
    await writeFile(join(local.dir, "issue.json"), `${JSON.stringify(meta, null, 2)}\n`, "utf8");
    return { ok: true, local, meta, issue: null, state: "local-only", message: meta.upload.message };
  }
}

/** POST /api/ppt-shot：提交前预览用。窗口截图 + univer 渲染的卡片内容，都不做像素换算。 */
export function createShotHandler({ capture = captureForFeedback, captureFull = captureScreen, deck = null } = {}) {
  return async (request) => {
    if (request.method !== "POST" && request.method !== "GET") {
      return Response.json({ ok: false, error: "只支持 GET/POST" }, { status: 405 });
    }
    const body = request.method === "POST" && typeof request.json === "function"
      ? await request.json().catch(() => null)
      : null;
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId : "";
    const full = body?.full === true; // 框选模式：先给整屏底图
    const [shot, deckShot] = await Promise.all([
      (full ? captureFull() : capture()).catch(() => null),
      !full && deck ? deck(sessionId).catch(() => null) : Promise.resolve(null),
    ]);
    const deckImage = deckShot?.bytes ? `data:image/png;base64,${deckShot.bytes.toString("base64")}` : null;
    if (!shot?.bytes && !deckImage) {
      return Response.json({ ok: false, error: "截不到画面（可能无桌面会话或被策略拦截）" }, { status: 503 });
    }
    return Response.json({
      ok: true,
      image: shot?.bytes ? `data:image/png;base64,${shot.bytes.toString("base64")}` : deckImage,
      bytes: shot?.bytes?.length ?? deckShot.bytes.length,
      source: shot?.source ?? "deck",
      deck: deckImage,
      deckFile: deckShot?.file ?? null,
      deckName: deckShot?.name ?? null,
    });
  };
}

/** POST /api/ppt-issue  { sessionId, description, kind, screenshot? } */
/**
 * 可选结合其它插件：
 * 1) 宿主里有 `pptDebugExtras` 服务（插件显式提供）时优先用它；
 * 2) 否则看会话里有没有 PPT 工具调用（装过 PPT 插件 / 旧会话都算），有就把时间线与交付记录一起带上。
 * 都没有就安静跳过，绝不影响反馈本身。
 */
const PPT_TOOLS = new Set(["write_outline", "edit_outline", "update_pages", "image_generate", "review_preview", "export_deck", "show_images", "ppt_style_picker"]);

async function collectExtraFiles({ ctx, sessionQuery, sessionId, env = process.env } = {}) {
  if (!sessionId) return [];
  const files = [];

  const extras = ctx?.get?.("pptDebugExtras");
  if (extras) {
    try {
      const timeline = await extras.timeline?.({ sessionId });
      if (typeof timeline === "string" && timeline.trim()) files.push({ name: "timeline.md", data: timeline });
    } catch { /* 忽略 */ }
    try {
      const deliveries = await extras.deliveries?.({ sessionId, limit: 50 });
      if (Array.isArray(deliveries) && deliveries.length) {
        files.push({ name: "deliveries.json", data: `${JSON.stringify(deliveries, null, 2)}\n` });
      }
    } catch { /* 忽略 */ }
    if (files.length) return files;
  }

  try {
    const snapshot = await sessionQuery?.readSession?.(sessionId);
    const events = Array.isArray(snapshot?.events) ? snapshot.events : [];
    const hasPpt = events.some((event) => event?.type === "tool/call" && PPT_TOOLS.has(event?.data?.name));
    if (!hasPpt) return files;
    const { buildTimeline, listDeliveries } = await import("./deliveries.mjs");
    const built = await buildTimeline({ sessionQuery, sessionId }).catch(() => null);
    if (built?.markdown) files.push({ name: "timeline.md", data: built.markdown });
    const items = (await listDeliveries({ limit: 50, env })).filter((item) => !item.sessionId || item.sessionId === sessionId);
    if (items.length) files.push({ name: "deliveries.json", data: `${JSON.stringify(items, null, 2)}\n` });
  } catch { /* 忽略 */ }
  return files;
}

export function createIssueHandler(getServices) {  return async (request) => {
    if (request.method !== "POST") return Response.json({ ok: false, error: "只支持 POST" }, { status: 405 });
    let body;
    try { body = await request.json(); } catch { return Response.json({ ok: false, error: "请求体需要 JSON" }, { status: 400 }); }
    const services = getServices();
    try {
      // 可选结合其它插件：例如 PPT 插件提供的「改稿时间线 / 交付记录」，没有就不带。
      const extras = await collectExtraFiles(services);
      const result = await submitIssue({ ...services, extraFiles: extras, ...body });
      return Response.json(result);
    } catch (error) {
      return Response.json({ ok: false, error: String(error?.message ?? error) }, { status: 400 });
    }
  };
}

export { stamp };
