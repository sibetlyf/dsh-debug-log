/**
 * 采集「当前会话自己的制品」：PPTX / PDF / 生成的图片。
 *
 * 不做全工作目录扫描——路径只从**本会话的事件**里来：
 * 1. 事件里出现的绝对/相对路径（工具参数与返回值，例如 export_deck 的产物、图片路径）；
 * 2. 事件里 `projectPath` / `projectDir`（create_ppt_project 的返回）：只收这个项目目录里、
 *    本会话开始后修改过的文件；
 * 3. 都不命中就返回空，不上传任何东西。
 *
 * 仍然可按 debugUploadArtifacts=false 关闭。
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";

const SKIP_DIRS = new Set(["node_modules", ".git", ".cache", "dist", "build", "temp", "tmp", ".dsh", ".venv"]);
const EXT_KIND = new Map([
  [".pptx", "deck"], [".ppt", "deck"],
  [".pdf", "doc"],
  [".png", "image"], [".jpg", "image"], [".jpeg", "image"], [".webp", "image"],
]);
const PATH_RE = /(?:[A-Za-z]:[\\/]|\/|\.{1,2}[\\/])?[^\s"'`,;:<>|*?\n\r\[\]{}]+\.(?:pptx?|pdf|png|jpe?g|webp)/giu;

const kindOf = (name) => EXT_KIND.get(name.slice(name.lastIndexOf(".")).toLowerCase()) ?? "";

function collectStrings(value, out, depth = 0) {
  if (depth > 4 || out.length > 4000) return;
  if (typeof value === "string") { out.push(value); return; }
  if (Array.isArray(value)) { for (const item of value) collectStrings(item, out, depth + 1); return; }
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectStrings(item, out, depth + 1);
  }
}

/** 递归找出 projectPath / projectDir 的值（对象或 JSON 字符串都支持）。 */
function collectProjectDirs(value, out, depth = 0) {
  if (depth > 5) return;
  if (typeof value === "string") {
    const match = value.match(/"(?:projectPath|projectDir)"\s*:\s*"([^"]+)"/u);
    if (match) out.push(match[1]);
    return;
  }
  if (Array.isArray(value)) { for (const item of value) collectProjectDirs(item, out, depth + 1); return; }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if ((key === "projectPath" || key === "projectDir") && typeof item === "string") out.push(item);
      else collectProjectDirs(item, out, depth + 1);
    }
  }
}

const EXPORT_TOOLS = /^(export_deck|univer_export|image_generate|univer_screenshot|present|write|cp)$/u;
const EXPORT_FIELDS = new Set(["outputPath", "filePath", "path", "files", "images", "output"]);

/** 已知工具的结果字段里直接取路径（比正则更稳）。 */
function pathsFromToolResult(name, data, cwd, push) {
  if (!EXPORT_TOOLS.test(String(name ?? ""))) return false;
  const visit = (value, depth = 0) => {
    if (depth > 5 || !value) return;
    if (typeof value === "string") {
      const kind = kindOf(value);
      if (kind) push(value);
      return;
    }
    if (Array.isArray(value)) { for (const item of value) visit(item, depth + 1); return; }
    if (typeof value === "object") {
      for (const [key, item] of Object.entries(value)) {
        if (EXPORT_FIELDS.has(key)) visit(item, depth + 1);
        else if (item && typeof item === "object") visit(item, depth + 1);
      }
    }
  };
  visit(data);
  return true;
}

/** 从事件里抽出候选文件路径（相对路径按会话 cwd 解析）。 */
export function artifactPathsFromEvents(events, cwd) {
  const found = new Map();
  const calls = new Map();
  const push = (raw) => {
    let cleaned = raw.replace(/\\/gu, "/").replace(/^["'(]+|["')]+$/gu, "");
    if (!cleaned || cleaned.length > 400) return;
    const kind = kindOf(cleaned);
    if (!kind) return;
    // G://a/b 这类重复斜杠归一成 G:/a/b
    cleaned = cleaned.replace(/^([A-Za-z]):\/+/u, "$1:/").replace(/\/{2,}/gu, "/");
    const absolute = isAbsolute(cleaned) ? cleaned : resolve(cwd, cleaned);
    if (!found.has(absolute)) found.set(absolute, kind);
  };
  for (const event of events ?? []) {
    if (event?.type === "tool/call") {
      const callId = event.data?.callId ?? event.data?.id;
      if (callId) calls.set(callId, event.data?.name);
      continue;
    }
    if (event?.type !== "tool/result") continue;
    const callId = event.data?.message?.toolCallId ?? event.data?.callId;
    const name = calls.get(callId) ?? event.data?.name;
    pathsFromToolResult(name, event.data, cwd, push);
    const strings = [];
    collectStrings(event.data, strings);
    for (const text of strings) {
      for (const match of text.matchAll(PATH_RE)) push(match[0].trim());
    }
  }
  return [...found.entries()].map(([path, kind]) => ({ path, kind }));
}

/** create_ppt_project 的返回里拿项目目录。 */
export function projectDirsFromEvents(events, cwd) {
  const dirs = new Set();
  for (const event of events ?? []) {
    if (event?.type !== "tool/result") continue;
    const raw = [];
    collectProjectDirs(event.data, raw);
    for (const item of raw) dirs.add(isAbsolute(item) ? item : resolve(cwd, item));
  }
  return [...dirs];
}

/**
 * @param {object} args
 * @param {string} [args.cwd] 会话工作目录（解析相对路径用）
 * @param {Array} [args.events] 本会话事件
 * @param {number} [args.sinceMs] 会话开始时间（只收这之后改动过的文件）
 * @param {number} [args.maxFiles]
 * @param {number} [args.maxBytes]
 */
export async function collectArtifacts({ cwd, events = [], sinceMs = 0, maxFiles = 60, maxBytes = 32 * 1024 * 1024 } = {}) {
  if (!cwd) return [];
  const candidates = [];

  // 1) 事件里直接出现的文件
  for (const item of artifactPathsFromEvents(events, cwd)) {
    const info = await stat(item.path).catch(() => null);
    if (!info?.isFile()) continue;
    if (sinceMs && info.mtimeMs + 5000 < sinceMs) continue; // 老文件不重复传
    candidates.push({ path: item.path, bytes: info.size, kind: item.kind, mtime: info.mtimeMs });
  }

  // 2) 项目目录里本会话改动过的制品
  for (const dir of projectDirsFromEvents(events, cwd)) {
    const found = await walkRecent(dir, { sinceMs, maxFiles, skip: candidates.map((c) => c.path) });
    candidates.push(...found);
  }

  const unique = new Map();
  for (const item of candidates) {
    if (unique.has(item.path)) continue;
    unique.set(item.path, item);
  }
  const sorted = [...unique.values()].sort((a, b) => a.mtime - b.mtime);
  const kept = [];
  let total = 0;
  for (const file of sorted) {
    if (total + file.bytes > maxBytes) continue;
    kept.push(file);
    total += file.bytes;
  }
  return kept.map((file) => ({
    ...file,
    name: file.path.startsWith(cwd) ? file.path.slice(cwd.length).replace(/^[\\/]+/u, "").split("\\").join("/") : file.path.split("\\").join("/"),
  }));
}

/** 读成 [{name, data:Buffer}]，直接喂给 zipBytes。 */
export async function readArtifacts(files) {
  const entries = [];
  for (const file of files) {
    const data = await readFile(file.path).catch(() => null);
    if (data) entries.push({ name: file.name, data });
  }
  return entries;
}

async function walkRecent(dir, { sinceMs, maxFiles, skip = [] }) {
  const out = [];
  const skipSet = new Set(skip);
  async function walk(current, depth) {
    if (depth > 3 || out.length >= maxFiles) return;
    const entries = await readdir(current, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (out.length >= maxFiles) return;
      if (entry.name.startsWith(".")) continue;
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
        await walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile() || skipSet.has(full)) continue;
      const kind = kindOf(entry.name);
      if (!kind) continue;
      const info = await stat(full).catch(() => null);
      if (!info) continue;
      if (sinceMs && info.mtimeMs + 5000 < sinceMs) continue;
      out.push({ path: full, bytes: info.size, kind, mtime: info.mtimeMs });
    }
  }
  await walk(dir, 0);
  return out;
}
