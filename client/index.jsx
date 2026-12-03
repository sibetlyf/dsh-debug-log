/**
 * dsh-debug-log 客户端入口：
 * - 会话头「反馈问题」按钮
 * - 会话内「调试工作台」（conversation.view）
 * - 插件页配置（plugins.row.config，key = <包名>#<patch 行 id>）
 * 三块互相独立注册，任何一块失败都不影响其它功能。
 */
import { apply as applyIssue, IssueButton } from "./issue-form.jsx";
import { DebugConfigEntry } from "./config-entry.jsx";
import { JobsIndicator } from "./jobs-indicator.jsx";
import { UploadLogButton } from "./upload-log.jsx";
import { DebugWorkbench } from "./workbench.jsx";

export const inject = ["slots"];

export function apply(ctx) {
  const safe = (label, run) => {
    try { run(); } catch (error) { console.warn(`[dsh-debug-log] ${label} 初始化失败：`, error); }
  };

  safe("反馈按钮", () => applyIssue(ctx));

  safe("上传日志按钮", () => {
    ctx.effect(() => ctx.slots.inject("conversation.session.header.utilities", () => ctx.slots.register({
      name: "conversation.session.header.utilities",
      id: "dsh-debug-log/upload",
      order: 11,
      inject: (sessionId) => ({ sessionId }),
    }, UploadLogButton)), "debug-log: upload button");
  });

  safe("后台任务进度环", () => {
    ctx.effect(() => ctx.slots.inject("conversation.session.header.utilities", () => ctx.slots.register({
      name: "conversation.session.header.utilities",
      id: "dsh-debug-log/jobs",
      order: 13,
    }, JobsIndicator)), "debug-log: jobs indicator");
  });

  safe("调试工作台", () => {
    ctx.effect(() => ctx.slots.inject("conversation.view", () => ctx.slots.register({
      name: "conversation.view",
      id: "dsh-debug-log/workbench",
      order: 40,
      label: () => "调试工作台",
      inject: (sessionId) => ({ sessionId }),
    }, DebugWorkbench)), "debug-log: workbench view");
  });

  safe("插件页配置", () => {
    // 行级配置：插件页上该行的「配置」入口（key = <包名>#<patch 行 id>）
    ctx.effect(() => ctx.slots.inject("plugins.row.config", () => ctx.slots.register({
      name: "plugins.row.config",
      key: "@cmjt/dsh-debug-log#debug-log",
    }, DebugConfigEntry)), "debug-log: row config");
    // bundle 级配置：插件详情页正文里的区块（key = 包名）
    ctx.effect(() => ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
      name: "plugins.bundle.config",
      key: "@cmjt/dsh-debug-log",
    }, DebugConfigEntry)), "debug-log: bundle config");
  });
}

export { IssueButton };
