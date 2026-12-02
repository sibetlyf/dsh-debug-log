/**
 * 交付记录 + 改稿时间线（对应 dsh-worklog 的“日历/节点摘要”里对 PPT 有用的部分）。
 *
 * - 交付记录：每次 export_deck 成功追加一条（时间、项目、文件、页数、页版本），存 JSON。
 * - 改稿时间线：从会话事件里提炼每轮做了哪一步（写大纲/改稿/同步页面/生成成图/导出），
 *   生成 markdown 供复制——不需要 LLM，证据来自工具调用本身。
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, basename } from "node:path";

const MAX_RECORDS = 500;

export function deliveriesFile(env = process.env) {
  return join(env.DSH_HOME || join(homedir(), ".dsh"), "ppt-workflow", "deliveries.json");
}

export async function listDeliveries({ limit = 20, env = process.env } = {}) {
  try {
    const parsed = JSON.parse(await readFile(deliveriesFile(env), "utf8"));
    const items = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : []);
    return items.slice().sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, Math.max(1, limit));
  } catch {
    return [];
  }
}

export async function recordDelivery(record, env = process.env) {
  const items = await listDeliveries({ limit: MAX_RECORDS, env });
  const entry = {
    at: record.at ?? Date.now(),
    sessionId: record.sessionId ?? "",
    project: record.project ?? "",
    deck: record.deck ?? "",
    pageCount: Number(record.pageCount) || 0,
    pageVersions: Array.isArray(record.pageVersions) ? record.pageVersions.length : 0,
    outlinePath: record.outlinePath ?? "",
  };
  const next = [entry, ...items].slice(0, MAX_RECORDS);
  const file = deliveriesFile(env);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return entry;
}

const STEP_LABELS = {
  create_ppt_project: (args) => `新建项目${args?.title ? `《${args.title}》` : ""}`,
  write_outline: () => "写入整稿大纲",
  edit_outline: () => "改稿（edit_outline）",
  update_pages: (args) => `同步 ${Array.isArray(args?.pages) ? args.pages.length : "?"} 页`,
  image_generate: (args) => `生成成图 ${Array.isArray(args?.pages) ? `${args.pages.length} 张` : args?.path ? "1 张" : ""}`.trim(),
  review_preview: () => "样页送审",
  export_deck: (args) => `导出 PPTX${Array.isArray(args?.pages) ? `（${args.pages.length} 页）` : "（整稿）"}`,
  show_images: () => "查看成图",
  ppt_style_picker: () => "选风格",
};

function sessionIdOfHeader(snapshot) {
  return snapshot?.session?.id ?? snapshot?.sessionId ?? "";
}

/** 把一条会话的事件流压成“每轮做了什么”的时间线。 */
export async function buildTimeline({ sessionQuery, sessionId, limit = 40 }) {
  if (!sessionQuery) throw new Error("sessionQuery 不可用");
  const snapshot = await sessionQuery.readSession(sessionId);
  const events = Array.isArray(snapshot?.events) ? snapshot.events : [];
  const calls = new Map();
  const nodes = [];

  for (const event of events) {
    if (event?.type === "tool/call") {
      calls.set(event.data?.callId, { name: event.data?.name, args: event.data?.arguments, time: event.time, turn: event.data?.turn });
      continue;
    }
    if (event?.type === "turn/start") {
      nodes.push({ turn: event.data?.turn, time: event.time, steps: [], failed: false });
      continue;
    }
    if (event?.type === "turn/end") {
      const node = nodes.find((n) => n.turn === event.data?.turn);
      if (node && event.data?.reason?.kind === "error") node.failed = true;
      continue;
    }
    if (event?.type === "tool/result") {
      const call = calls.get(event.data?.message?.toolCallId);
      if (!call) continue;
      const label = STEP_LABELS[call.name];
      if (!label) continue;
      let args = {};
      try { args = typeof call.args === "string" ? JSON.parse(call.args) : (call.args ?? {}); } catch { args = {}; }
      const node = nodes.find((n) => n.turn === call.turn) ?? nodes.at(-1);
      if (!node) continue;
      node.steps.push({
        at: call.time,
        tool: call.name,
        text: label(args),
        isError: Boolean(event.data?.message?.isError),
      });
    }
  }

  const kept = nodes.filter((n) => n.steps.length > 0).slice(-limit);
  const lines = ["# 改稿记录", ""];
  if (!kept.length) lines.push("（这个会话里没有 PPT 步骤记录）");
  for (const node of kept) {
    const clock = new Date(node.time).toLocaleString("zh-CN", { hour12: false });
    lines.push(`## 第 ${node.turn} 轮 · ${clock}${node.failed ? " · 失败" : ""}`);
    for (const step of node.steps) lines.push(`- ${step.text}${step.isError ? "（失败）" : ""}`);
    lines.push("");
  }
  return {
    sessionId: sessionIdOfHeader(snapshot) || sessionId,
    turns: kept.length,
    steps: kept.reduce((sum, n) => sum + n.steps.length, 0),
    nodes: kept,
    markdown: lines.join("\n"),
  };
}
