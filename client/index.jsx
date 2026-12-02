/**
 * dsh-debug-log 客户端入口：
 * - 会话头「反馈问题」按钮（提交 issue / 存本地）
 * - 会话内「调试工作台」（报告 / 配置 / 历史）
 * - 设置页「调试日志与反馈」卡片
 * 三块互相独立注册，任何一块失败都不影响其它功能。
 */
import { apply as applyIssue, IssueButton } from "./issue-form.jsx";
import { DebugConfigCard } from "./debug-config.jsx";
import { DebugWorkbench } from "./workbench.jsx";

export const inject = ["slots"];

export function apply(ctx) {
  const safe = (label, run) => {
    try { run(); } catch (error) { console.warn(`[dsh-debug-log] ${label} 初始化失败：`, error); }
  };

  safe("反馈按钮", () => applyIssue(ctx));

  safe("调试工作台", () => {
    ctx.effect(() => ctx.slots.inject("conversation.view", () => ctx.slots.register({
      name: "conversation.view",
      id: "dsh-debug-log/workbench",
      order: 40,
      label: "调试工作台",
      inject: (sessionId) => ({ sessionId }),
    }, DebugWorkbench)));
  });

  safe("设置卡片", () => {
    ctx.effect(() => ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
      name: "plugins.bundle.config",
      id: "dsh-debug-log/config",
      order: 60,
      label: "调试日志与反馈",
    }, () => <ul style={{ listStyle: "none", padding: 0, margin: 0 }}><DebugConfigCard /></ul>)));
  });
}

export { IssueButton };
