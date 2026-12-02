/**
 * 原生会话日志 ZIP 的本地兜底：当宿主没有 /api/session.export（或调用失败）时，
 * 用 sessionQuery 里的会话事件自己拼一个同结构的包：
 *   session.v4.jsonl
 *   subagents/<childId>/session.v4.jsonl
 *   media/<attachmentId>.<ext>（会话里引用到的附件）
 */
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { zipBytes } from "./zip.mjs";

const EXT_BY_MAGIC = [
  [[0x89, 0x50, 0x4e, 0x47], "png"],
  [[0xff, 0xd8, 0xff], "jpg"],
  [[0x47, 0x49, 0x46], "gif"],
  [[0x25, 0x50, 0x44, 0x46], "pdf"],
];

function extensionOf(buffer) {
  for (const [magic, ext] of EXT_BY_MAGIC) {
    if (magic.every((byte, index) => buffer[index] === byte)) return ext;
  }
  return "bin";
}

function jsonlOf(events) {
  return `${events.map((event) => JSON.stringify(event)).join("\n")}${events.length ? "\n" : ""}`;
}

/** 附件库里按 sha256 找字节：sha256:<hex> → objects/<前两位>/<其余> */
async function readAttachment(env, id) {
  const hash = String(id).replace(/^sha256:/u, "").trim();
  if (!/^[0-9a-f]{64}$/iu.test(hash)) return null;
  const base = join(String(env.DSH_HOME || "").trim() || join(homedir(), ".dsh"), "attachments", "v1", "objects");
  const direct = join(base, hash.slice(0, 2), hash.slice(2));
  const bytes = await readFile(direct).catch(() => null);
  return bytes ? { bytes, ext: extensionOf(bytes) } : null;
}

function attachmentIdsOf(events) {
  const ids = new Set();
  const text = events.map((event) => JSON.stringify(event)).join("\n");
  for (const match of text.matchAll(/sha256:[0-9a-f]{64}/giu)) ids.add(match[0].toLowerCase());
  return [...ids];
}

/**
 * @returns {Promise<{name:string, bytes:Buffer, source:"local-fallback"}|null>}
 */
export async function buildNativeSessionLog({ sessionQuery, sessionId, env = process.env }) {
  if (!sessionQuery?.readSession || !sessionId) return null;
  const main = await sessionQuery.readSession(sessionId).catch(() => null);
  const events = Array.isArray(main?.events) ? main.events : [];
  if (!events.length) return null;

  const entries = [{ name: "session.v4.jsonl", data: jsonlOf(events) }];

  // 子会话
  try {
    const tree = await sessionQuery.traceSession(sessionId);
    const children = Array.isArray(tree?.descendants) ? tree.descendants : [];
    for (const child of children.slice(0, 20)) {
      const id = child?.session?.header?.id ?? child?.session?.id ?? child?.id;
      if (!id) continue;
      const snapshot = await sessionQuery.readSession(id).catch(() => null);
      const childEvents = Array.isArray(snapshot?.events) ? snapshot.events : [];
      if (childEvents.length) entries.push({ name: `subagents/${id}/session.v4.jsonl`, data: jsonlOf(childEvents) });
    }
  } catch { /* 子会话取不到就只带主会话 */ }

  // 附件（media/ 目录）
  for (const id of attachmentIdsOf(events)) {
    const found = await readAttachment(env, id);
    if (found) entries.push({ name: `media/${id}.${found.ext}`, data: found.bytes });
  }

  const safeId = sessionId.replace(/[^a-z0-9_-]+/giu, "-");
  return { name: `dsh-session-${safeId}.zip`, bytes: zipBytes(entries), source: "local-fallback" };
}
