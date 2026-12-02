/**
 * 插件页里的配置入口：
 * - `view: 'summary'`：插件卡片上的一行说明；
 * - `view: 'page'`：完整配置表单（与「调试工作台 → 配置」共用同一个组件）。
 */
import { DebugConfigCard } from "./debug-config.jsx";

const HINT = { fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)", margin: 0 };

export function DebugConfigEntry({ view } = {}) {
  if (view === "summary") {
    return <p style={HINT}>会话调试日志与问题反馈：仓库、分支、前缀、令牌与 AI 开关（默认值来自 cordis.patch.yml）</p>;
  }
  return <ul style={{ listStyle: "none", padding: 0, margin: 0 }}><DebugConfigCard /></ul>;
}
