/**
 * 调用链摘要：把一次会话里的工具调用压成一页「谁调了什么、成没成、返回了什么」。
 * 目标是「全面但简要」——每条一行，参数和结果都截断，用于快速定位问题。
 */
const ARG_KEYS = ["title", "path", "output", "project", "mode", "kind", "size", "styleId", "status"];

function clip(text, limit) {
  const value = String(text ?? "").replace(/\s+/gu, " ").trim();
  return value.length > limit ? `${value.slice(0, limit)}…` : value;
}

function blockText(message) {
  if (!message) return "";
  if (typeof message.content === "string") return message.content;
  if (!Array.isArray(message.content)) return "";
  return message.content
    .map((block) => {
      if (block?.type === "text") return block.text ?? "";
      if (block?.type === "tool-call") return `⟦调用 ${block.name ?? ""}⟧`;
      if (block?.type === "image") return "⟦图片⟧";
      if (block?.type === "file") return `⟦文件 ${block.attachment?.name ?? ""}⟧`;
      return "";
    })
    .filter(Boolean)
    .join(" ");
}

function summarizeArgs(args, limit) {
  let value = args;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return clip(value, limit); }
  }
  if (!value || typeof value !== "object") return "";
  const parts = [];
  for (const key of ARG_KEYS) {
    if (value[key] === undefined || value[key] === "") continue;
    parts.push(`${key}=${clip(typeof value[key] === "object" ? JSON.stringify(value[key]) : value[key], 40)}`);
  }
  if (Array.isArray(value.pages)) parts.push(`pages=${value.pages.length}`);
  if (Array.isArray(value.pageIds)) parts.push(`pageIds=${value.pageIds.length}`);
  if (!parts.length) {
    const keys = Object.keys(value).slice(0, 6);
    if (keys.length) parts.push(keys.join(","));
  }
  return clip(parts.join(" "), limit);
}

/**
 * @param {Array<object>} events 会话事件
 * @param {{maxLines?:number, argChars?:number, resultChars?:number}} options
 * @returns {{markdown:string, stats:{total:number, ok:number, fail:number, tools:number}}}
 */
export function buildToolChain(events, options = {}) {
  const maxLines = options.maxLines ?? 500;
  const argChars = options.argChars ?? 140;
  const resultChars = options.resultChars ?? 220;

  const pending = new Map();
  const rows = [];
  for (const event of Array.isArray(events) ? events : []) {
    if (event?.type === "tool/call") {
      pending.set(event.data?.callId, {
        name: event.data?.name ?? "?",
        args: event.data?.arguments,
        time: event.time,
        turn: event.data?.turn,
      });
      continue;
    }
    if (event?.type !== "tool/result") continue;
    const call = pending.get(event.data?.message?.toolCallId);
    if (!call) continue;
    pending.delete(event.data?.message?.toolCallId);
    rows.push({
      name: call.name,
      turn: call.turn,
      time: call.time,
      ms: typeof event.time === "number" && typeof call.time === "number" ? event.time - call.time : null,
      isError: Boolean(event.data?.message?.isError) || Boolean(event.data?.error),
      errorCode: event.data?.error?.code ?? "",
      args: summarizeArgs(call.args, argChars),
      result: clip(blockText(event.data?.message), resultChars),
    });
  }

  const toolStats = new Map();
  for (const row of rows) {
    const stat = toolStats.get(row.name) ?? { count: 0, fail: 0 };
    stat.count += 1;
    if (row.isError) stat.fail += 1;
    toolStats.set(row.name, stat);
  }
  const ok = rows.filter((row) => !row.isError).length;
  const fail = rows.length - ok;

  const lines = [
    "# 调用链（工具）",
    "",
    `- 总调用 **${rows.length}** 次 · 成功 ${ok} · 失败 ${fail} · 涉及 ${toolStats.size} 个工具`,
    rows.length ? `- 时间范围：${new Date(rows[0].time).toLocaleString("zh-CN", { hour12: false })} → ${new Date(rows.at(-1).time).toLocaleString("zh-CN", { hour12: false })}` : "",
    "",
  ].filter(Boolean);

  if (toolStats.size) {
    lines.push("## 按工具统计", "", "| 工具 | 次数 | 失败 |", "|---|---|---|");
    for (const [name, stat] of [...toolStats.entries()].sort((a, b) => b[1].count - a[1].count)) {
      lines.push(`| \`${name}\` | ${stat.count} | ${stat.fail || ""} |`);
    }
    lines.push("");
  }

  const kept = rows.slice(-maxLines);
  lines.push(`## 逐条调用${rows.length > kept.length ? `（只保留最后 ${kept.length} 条，共 ${rows.length} 条）` : ""}`, "");
  kept.forEach((row, index) => {
    const clock = typeof row.time === "number" ? new Date(row.time).toLocaleTimeString("zh-CN", { hour12: false }) : "--:--:--";
    const mark = row.isError ? `❌${row.errorCode ? ` ${row.errorCode}` : ""}` : "✅";
    const ms = row.ms === null ? "" : ` ${row.ms}ms`;
    const args = row.args ? ` · ${row.args}` : "";
    const result = row.result ? ` → ${row.result}` : "";
    lines.push(`${index + 1}. \`${clock}\`${row.turn ? ` turn ${row.turn}` : ""} · \`${row.name}\` ${mark}${ms}${args}${result}`);
  });
  if (!rows.length) lines.push("（本次会话没有工具调用）");

  return {
    markdown: `${lines.join("\n")}\n`,
    stats: {
      total: rows.length, ok, fail, tools: toolStats.size,
      byTool: [...toolStats.entries()]
        .map(([name, stat]) => ({ name, count: stat.count, fail: stat.fail }))
        .sort((a, b) => b.count - a.count || b.fail - a.fail),
    },
    rows: rows.map((row) => ({
      tool: row.name, turn: row.turn ?? null, time: row.time ?? null,
      ms: row.ms, isError: row.isError, args: row.args, result: row.result,
    })),
  };
}
