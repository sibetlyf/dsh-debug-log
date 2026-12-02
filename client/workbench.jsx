/**
 * 「调试工作台」：会话内的独立面板，分三块——
 * 1) 报告：本会话的调用链统计、失败工具、改稿时间线（PPT 插件在时才有）、最近交付；
 * 2) 配置：日志仓库/分支/前缀/令牌/AI 开关（与设置页共用同一份 config）；
 * 3) 历史：本机最近几次上报记录。
 */
import { useEffect, useState } from "react";
import { DebugConfigCard } from "./debug-config.jsx";
import { loadHistory, loadReport } from "./transport.mjs";

const CARD = {
  border: "1px solid var(--dsw-alias-border-l2, #2a323d)", borderRadius: 12, padding: 16, margin: "8px 0",
  color: "var(--dsw-alias-label-primary, #e6edf3)", fontSize: 13, lineHeight: 1.6,
};
const HINT = { fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)", margin: 0 };
const BTN = {
  appearance: "none", cursor: "pointer", font: "inherit", fontSize: 12, padding: "4px 12px",
  borderRadius: 8, border: "1px solid var(--dsw-alias-border-l2, #2a323d)", background: "none",
  color: "var(--dsw-alias-label-primary, #e6edf3)",
};
const BTN_ON = { ...BTN, background: "var(--dsw-alias-label-primary, #e6edf3)", color: "var(--dsw-alias-bg-layer-3, #161b22)" };

function Stat({ label, value, tone }) {
  return <div style={{ minWidth: 96 }}>
    <div style={{ fontSize: 22, fontWeight: 600, color: tone || "inherit" }}>{value}</div>
    <div style={HINT}>{label}</div>
  </div>;
}

function Report({ sessionId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  async function load() {
    if (!sessionId) return;
    setBusy(true);
    setError("");
    try {
      setData(await loadReport(sessionId));
    } catch (e) {
      setError(String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void load(); }, [sessionId]);

  if (!sessionId) return <p style={HINT}>没有会话 id，无法生成报告。</p>;
  const stats = data?.chain?.stats;

  return <>
    <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
      <button type="button" style={BTN_ON} disabled={busy} onClick={load}>{busy ? "生成中…" : "生成 / 刷新报告"}</button>
      <button type="button" style={BTN} disabled={!data} onClick={async () => {
        await navigator.clipboard?.writeText(data?.chain?.markdown ?? "");
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}>{copied ? "已复制" : "复制调用链 markdown"}</button>
      <span style={{ flex: 1 }} />
      {data?.extras?.ppt ? <span style={HINT}>已结合 PPT 插件</span> : <span style={HINT}>未检测到 PPT 插件</span>}
    </div>

    {error && <p style={{ ...HINT, color: "var(--dsw-alias-label-error, #f85149)" }}>{error}</p>}

    {stats && <>
      <div style={{ display: "flex", gap: 20, flexWrap: "wrap", marginBottom: 10 }}>
        <Stat label="工具调用" value={stats.total} />
        <Stat label="成功" value={stats.ok} />
        <Stat label="失败" value={stats.fail} tone={stats.fail ? "var(--dsw-alias-label-error, #f85149)" : undefined} />
        <Stat label="涉及工具" value={stats.tools} />
        <Stat label="事件" value={data.events} />
      </div>

      {stats.byTool?.length > 0 && <>
        <div style={{ ...HINT, margin: "8px 0 4px" }}>按工具</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {stats.byTool.slice(0, 12).map((tool) => <span key={tool.name} style={{
            ...BTN, cursor: "default", display: "inline-block",
            color: tool.fail ? "var(--dsw-alias-label-error, #f85149)" : "var(--dsw-alias-label-primary, #e6edf3)",
          }}>{tool.name} ×{tool.count}{tool.fail ? ` · 失败 ${tool.fail}` : ""}</span>)}
        </div>
      </>}

      {data.failures?.length > 0 && <>
        <div style={{ ...HINT, margin: "12px 0 4px" }}>失败调用（最近 {data.failures.length} 条）</div>
        <div style={{ maxHeight: 180, overflow: "auto", fontFamily: "Consolas, monospace", fontSize: 12 }}>
          {data.failures.map((row, index) => <div key={index} style={{ padding: "2px 0" }}>
            {row.time ? new Date(row.time).toLocaleTimeString("zh-CN", { hour12: false }) : "--:--:--"} · {row.tool} → {row.result || "（无返回）"}
          </div>)}
        </div>
      </>}

      {data.timeline && <>
        <div style={{ ...HINT, margin: "12px 0 4px" }}>改稿时间线（来自 PPT 插件）</div>
        <pre style={{
          margin: 0, padding: 10, borderRadius: 8, background: "var(--dsw-alias-bg-layer-2, #0d1117)",
          maxHeight: 220, overflow: "auto", fontSize: 12, whiteSpace: "pre-wrap",
        }}>{data.timeline}</pre>
      </>}

      {data.deliveries?.length > 0 && <>
        <div style={{ ...HINT, margin: "12px 0 4px" }}>最近交付（来自 PPT 插件）</div>
        {data.deliveries.slice(0, 6).map((item) => <div key={`${item.at}-${item.deck}`} style={{ ...HINT, padding: "2px 0" }}>
          {new Date(item.at).toLocaleString("zh-CN", { hour12: false })} · {item.project} · {item.deck}（{item.pageCount} 页）
        </div>)}
      </>}
    </>}
  </>;
}

function History() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    loadHistory(20).then((data) => setItems(Array.isArray(data?.items) ? data.items : []))
      .catch((e) => setError(String(e?.message ?? e)));
  }, []);
  if (error) return <p style={{ ...HINT, color: "var(--dsw-alias-label-error, #f85149)" }}>{error}</p>;
  if (!items) return <p style={HINT}>读取中…</p>;
  if (!items.length) return <p style={HINT}>还没有上报记录。提交一次反馈或上传一次日志后，这里会出现记录与本地目录。</p>;
  return <div style={{ display: "grid", gap: 6 }}>
    {items.map((item) => <div key={`${item.day}-${item.folder}`} style={{ borderTop: "1px solid var(--dsw-alias-border-l2, #2a323d)", paddingTop: 6 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "baseline" }}>
        <span style={HINT}>{item.day}</span>
        <span style={{ fontWeight: 600 }}>{item.title || item.folder}</span>
        <span style={HINT}>{item.kind}</span>
        <span style={{ flex: 1 }} />
        <span style={HINT}>{item.issue?.url ? "issue" : item.state}</span>
      </div>
      <div style={HINT}>{item.description}</div>
      <div style={{ ...HINT, fontFamily: "Consolas, monospace", wordBreak: "break-all" }}>{item.issue?.url || item.dir}</div>
    </div>)}
  </div>;
}

export function DebugWorkbench({ sessionId }) {
  const [tab, setTab] = useState("report");
  return <div style={CARD}>
    <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
      <button type="button" style={tab === "report" ? BTN_ON : BTN} onClick={() => setTab("report")}>报告</button>
      <button type="button" style={tab === "config" ? BTN_ON : BTN} onClick={() => setTab("config")}>配置</button>
      <button type="button" style={tab === "history" ? BTN_ON : BTN} onClick={() => setTab("history")}>历史</button>
    </div>
    {tab === "report" && <Report sessionId={sessionId} />}
    {tab === "config" && <ul style={{ listStyle: "none", padding: 0, margin: 0 }}><DebugConfigCard /></ul>}
    {tab === "history" && <History />}
  </div>;
}
