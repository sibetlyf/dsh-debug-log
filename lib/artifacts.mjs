/**
 * 采集会话工作目录里的制品：PPTX / PDF / 生成的图片。
 *
 * 只在「上传日志」时附带，默认开启（config: debugUploadArtifacts=false 可关）：
 * 交给宿主打包成 artifacts.zip 一起上传，避免逐个文件写仓库。
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";

const SKIP_DIRS = new Set(["node_modules", ".git", ".cache", "dist", "build", "temp", "tmp", ".dsh", ".venv"]);
const EXT_KIND = new Map([
  [".pptx", "deck"], [".ppt", "deck"],
  [".pdf", "doc"],
  [".png", "image"], [".jpg", "image"], [".jpeg", "image"], [".webp", "image"],
]);

const kindOf = (name) => EXT_KIND.get(name.slice(name.lastIndexOf(".")).toLowerCase()) ?? "";

/**
 * @param {object} args
 * @param {string} args.cwd 会话工作目录
 * @param {number} [args.maxFiles] 最多几个文件（默认 60）
 * @param {number} [args.maxBytes] 总字节上限（默认 32MB）
 * @param {number} [args.maxDepth] 目录深度（默认 3）
 * @returns {Promise<Array<{name:string,path:string,bytes:number,kind:string}>>}
 */
export async function collectArtifacts({ cwd, maxFiles = 60, maxBytes = 32 * 1024 * 1024, maxDepth = 3 } = {}) {
  if (!cwd) return [];
  const found = [];

  async function walk(dir, depth) {
    if (depth > maxDepth || found.length >= maxFiles) return;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (found.length >= maxFiles) return;
      if (entry.name.startsWith(".") && entry.name !== ".") continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
        await walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const kind = kindOf(entry.name);
      if (!kind) continue;
      const info = await stat(full).catch(() => null);
      if (!info) continue;
      found.push({
        name: relative(cwd, full).split("\\").join("/"),
        path: full,
        bytes: info.size,
        kind,
        mtime: info.mtimeMs,
      });
    }
  }

  await walk(cwd, 0);

  const sorted = found.sort((a, b) => b.mtime - a.mtime);
  const kept = [];
  let total = 0;
  for (const file of sorted) {
    if (total + file.bytes > maxBytes) continue;
    kept.push(file);
    total += file.bytes;
  }
  return kept.sort((a, b) => a.name.localeCompare(b.name));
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
