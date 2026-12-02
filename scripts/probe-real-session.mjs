import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import zlib from "node:zlib";
import { artifactPathsFromEvents, collectArtifacts } from "../lib/artifacts.mjs";

const root = "C:/Users/liyafeng/.dsh/sessions";
const dirs = [];
for (const ws of readdirSync(root)) {
  const wsPath = join(root, ws);
  let entries = [];
  try { entries = readdirSync(wsPath, { withFileTypes: true }); } catch { continue; }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = join(wsPath, entry.name);
    const file = join(dir, "session.v4.jsonl.zstd");
    try { dirs.push({ dir, file, mtime: statSync(file).mtimeMs }); } catch { /* skip */ }
  }
}
dirs.sort((a, b) => b.mtime - a.mtime);

function lines(file) {
  const raw = readFileSync(file);
  let text;
  try { text = zlib.zstdDecompressSync(raw).toString("utf8"); } catch { return []; }
  return text.split("\n").filter(Boolean);
}

let hit = null;
for (const item of dirs.slice(0, 200)) {
  const all = lines(item.file);
  if (!all.some((line) => line.includes("univer"))) continue;
  hit = { ...item, all };
  break;
}
if (!hit) { console.log("没有找到含 univer_export 的会话"); process.exit(0); }

const events = [];
let header = null;
for (const line of hit.all) {
  let parsed;
  try { parsed = JSON.parse(line); } catch { continue; }
  if (parsed?.type === "header" || parsed?.session) { header ??= parsed.session ?? parsed.header ?? null; continue; }
  if (parsed?.type) events.push(parsed);
}
console.log("session:", hit.dir.split(/[\\/]/u).pop());
console.log("events:", events.length, "| header.cwd:", header?.cwd, "| createdAt:", header?.createdAt);

const cwd = header?.cwd ?? "G:/dsh-test";
const paths = artifactPathsFromEvents(events, cwd);
console.log("事件里抽出的候选路径:", paths.length);
for (const item of paths.slice(0, 10)) console.log("  -", item.path);

const found = await collectArtifacts({ cwd, events, sinceMs: Number(header?.createdAt ?? 0) });
console.log("实际收进 artifacts 的:", found.length);
for (const item of found) console.log("  +", item.name, item.bytes);
