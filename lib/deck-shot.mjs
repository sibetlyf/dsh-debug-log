/**
 * 让 univer 自己渲染「卡片内容」：把项目里的 .univer 幻灯片某一页渲染成 PNG。
 * 不碰屏幕坐标——这是文件内容本身，不是界面截图。
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

/** 在目录（含一层子目录）里找最新的 .univer 文件。 */
export async function findDeckFile(dir) {
  if (!dir) return null;
  const candidates = [];
  const collect = async (path) => {
    const entries = await readdir(path, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      if (entry.isFile() && entry.name.endsWith(".univer")) candidates.push(join(path, entry.name));
    }
    return entries;
  };

  const entries = await collect(dir);
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === "node_modules") continue;
    await collect(join(dir, entry.name));
  }

  if (!candidates.length) return null;
  const stats = await Promise.all(candidates.map(async (path) => ({ path, mtime: (await stat(path).catch(() => ({ mtimeMs: 0 }))).mtimeMs })));
  stats.sort((a, b) => b.mtime - a.mtime);
  return stats[0].path;
}

/**
 * 渲染 .univer 的第一页（Slide 单元）。
 * @returns {Promise<{bytes:Buffer,file:string,unitId:string,name:string}|null>}
 */
export async function captureDeckPage({ ctx, cwd, outDir }) {
  const univer = ctx?.get?.("univer");
  if (!univer?.status || !univer?.screenshotUnit || !cwd || !outDir) return null;
  const file = await findDeckFile(cwd);
  if (!file) return null;

  const status = await univer.status({ workspace: cwd, file });
  const units = status?.result?.trunk?.units ?? [];
  const slide = units.find((unit) => unit.kind === "slide")
    ?? units.find((unit) => /slide/iu.test(String(unit.kind ?? "")) || /slide|演示|deck/iu.test(`${unit.name ?? ""}`));
  if (!slide) return null;

  const shot = await univer.screenshotUnit({
    workspace: cwd,
    file,
    unitId: slide.unitId,
    output: join(outDir, "deck-render"),
    outputWorkspace: cwd,
  });
  const first = shot?.result?.images?.[0]?.path;
  if (!first) return null;
  const bytes = await readFile(first);
  return { bytes, file, unitId: slide.unitId, name: slide.name ?? "" };
}
