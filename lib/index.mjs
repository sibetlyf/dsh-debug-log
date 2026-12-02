/**
 * dsh-debug-log：会话调试日志 + 问题反馈上报。
 *
 * - 宿主路由：/api/debug-log-config、/api/debug-log-issue、/api/debug-log-shot、/api/debug-log-report、/api/debug-log-history
 * - 可选结合 PPT 插件：检测到 `pptDebugExtras` 服务时，额外上传卡片渲染图、交付记录与改稿时间线。
 * - 缺配置只提示，不阻塞；任何附加能力失败都不影响主流程。
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import {
  archiveBundle, collectBundle, createConfigHandler, readStoredConfig, registerDebugUpload, resolveConfig,
} from "./debug-upload.mjs";
import { createIssueHandler, createShotHandler } from "./issues.mjs";
import { resolveEffectiveConfig } from "./settings.mjs";
import { buildToolChain } from "./toolchain.mjs";

export const name = "debug-log";
export const inject = ["connection"];

function json(data, status = 200) {
  return Response.json(data, { status });
}

function sessionQueryOf(ctx) {
  return ctx.get?.("sessionQuery");
}

function pptExtrasOf(ctx) {
  const extras = ctx.get?.("pptDebugExtras");
  return extras && typeof extras === "object" ? extras : null;
}

/** 最近几次本地归档（每个目录里的 issue.json）。 */
async function listHistory({ dir, limit = 20 }) {
  const days = (await readdir(dir, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/u.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .reverse();
  const items = [];
  for (const day of days) {
    const folders = (await readdir(join(dir, day), { withFileTypes: true }).catch(() => []))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
      .reverse();
    for (const folder of folders) {
      const meta = await readFile(join(dir, day, folder, "issue.json"), "utf8").catch(() => "");
      if (!meta) continue;
      try {
        const parsed = JSON.parse(meta);
        items.push({
          day, folder,
          at: parsed.createdAt ?? "",
          title: parsed.title ?? "",
          kind: parsed.kindLabel ?? parsed.kind ?? "",
          user: parsed.user ?? "",
          description: parsed.description ?? "",
          issue: parsed.issue ?? null,
          state: parsed.issue?.url ? "issue" : parsed.upload?.state ?? "local",
          dir: join(dir, day, folder),
        });
      } catch { /* 跳过坏文件 */ }
      if (items.length >= limit) return items;
    }
  }
  return items;
}

export function apply(ctx, config = {}) {
  const disposers = [];

  const register = (label, path, methods, handler) => {
    try {
      disposers.push(ctx.connection.fetch.register({ path, methods, requestBody: "buffered", fetch: handler }));
    } catch (error) {
      ctx.logger?.("debug-log")?.warn?.(`${label} 注册失败：${error?.message ?? error}`);
    }
  };

  let unregisterDebugUpload = async () => {};
  try {
    unregisterDebugUpload = registerDebugUpload(ctx, config);
  } catch { /* 旧接口失败不影响其它路由 */ }
  if (typeof unregisterDebugUpload === "function") disposers.push(unregisterDebugUpload);

  register("配置", "/api/debug-log-config", ["GET", "POST"], createConfigHandler(() => config, process.env, ctx));

  register("反馈提交", "/api/debug-log-issue", ["POST"], createIssueHandler(() => ({
    ctx, sessionQuery: sessionQueryOf(ctx), config,
  })));

  register("截图", "/api/debug-log-shot", ["GET", "POST"], createShotHandler({
    deck: async (sessionId) => {
      const extras = pptExtrasOf(ctx);
      if (!extras?.deckShot || !sessionId) return null;
      return extras.deckShot({ sessionId }).catch(() => null);
    },
  }));

  register("报告", "/api/debug-log-report", ["GET"], async (request) => {
    if (request.method !== "GET") return new Response(null, { status: 405, headers: { allow: "GET" } });
    const sessionId = new URL(request.url).searchParams.get("sessionId") || "";
    if (!sessionId) return json({ ok: false, error: "缺少 sessionId" }, 400);
    const sessionQuery = sessionQueryOf(ctx);
    if (!sessionQuery?.readSession) return json({ ok: false, error: "sessionQuery 不可用" }, 503);
    try {
      const snapshot = await sessionQuery.readSession(sessionId);
      const events = Array.isArray(snapshot?.events) ? snapshot.events : [];
      const chain = buildToolChain(events);
      const extras = pptExtrasOf(ctx);
      const timeline = extras?.timeline ? await extras.timeline({ sessionId }).catch(() => null) : null;
      const deliveries = extras?.deliveries ? await extras.deliveries({ limit: 10 }).catch(() => null) : null;
      return json({
        ok: true,
        sessionId,
        title: snapshot?.title ?? "",
        events: events.length,
        chain: { stats: chain.stats, rows: chain.rows.slice(-200), markdown: chain.markdown },
        failures: chain.rows.filter((row) => row.isError).slice(-50),
        timeline,
        deliveries,
        extras: { ppt: Boolean(extras?.deckShot || extras?.timeline || extras?.deliveries) },
      });
    } catch (error) {
      return json({ ok: false, error: String(error?.message ?? error) }, 500);
    }
  });

  register("历史", "/api/debug-log-history", ["GET"], async (request) => {
    if (request.method !== "GET") return new Response(null, { status: 405, headers: { allow: "GET" } });
    const stored = await readStoredConfig();
    const effective = await resolveEffectiveConfig({ ctx, config, stored, env: process.env });
    const limit = Number(new URL(request.url).searchParams.get("limit")) || 20;
    return json({ ok: true, dir: effective.dir, items: await listHistory({ dir: effective.dir, limit }) });
  });

  // 让其它插件（例如 PPT）可以查询本次生效配置 / 主动触发一次归档。
  try {
    ctx.provide?.("debugLog", {
      async config() {
        const stored = await readStoredConfig();
        return resolveEffectiveConfig({ ctx, config, stored, env: process.env });
      },
      async archive(sessionId) {
        const sessionQuery = sessionQueryOf(ctx);
        if (!sessionQuery?.readSession || !sessionId) throw new Error("需要 sessionId");
        const stored = await readStoredConfig();
        const cfg = await resolveEffectiveConfig({ ctx, config, stored, env: process.env });
        const bundle = await collectBundle({ sessionQuery, sessionId, config: { ...stored, ...config }, now: Date.now() });
        return archiveBundle(bundle, { ...resolveConfig({ ...stored, ...config }), dir: cfg.dir });
      },
    });
  } catch { /* provide 失败不影响路由 */ }

  return async () => {
    for (const dispose of disposers) {
      try { await dispose(); } catch { /* 忽略 */ }
    }
  };
}
