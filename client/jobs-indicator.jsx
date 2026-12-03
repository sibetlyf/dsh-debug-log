/**
 * 会话头的小进度环：后台任务在跑时转圈 + 百分比，完成后短暂显示结果。
 * 点击展开一个迷你面板看状态 / 错误 / issue 链接，不占用主界面。
 */
import { useEffect, useState } from "react";
import { dismiss, list, subscribe } from "./jobs.js";

const SIZE = 18;
const STROKE = 2.4;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const HINT = { fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)", margin: 0, lineHeight: 1.5 };

function Ring({ progress, tone }) {
  const offset = CIRCUMFERENCE * (1 - Math.min(100, Math.max(0, progress)) / 100);
  return <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}
    style={{ transform: "rotate(-90deg)", display: "block" }} aria-hidden="true">
    <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" strokeWidth={STROKE}
      stroke="var(--dsw-alias-border-l2, #2a323d)" />
    <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" strokeWidth={STROKE}
      stroke={tone} strokeLinecap="round" strokeDasharray={CIRCUMFERENCE} strokeDashoffset={offset}
      style={{ transition: "stroke-dashoffset .45s ease" }} />
  </svg>;
}

export function JobsIndicator() {
  const [jobs, setJobs] = useState(() => list());
  const [open, setOpen] = useState(false);

  useEffect(() => subscribe(setJobs), []);
  if (!jobs.length) return null;

  const active = jobs.filter((job) => job.state === "running");
  const failed = jobs.find((job) => job.state === "failed");
  const done = jobs.find((job) => job.state === "done");
  const current = active[0] ?? failed ?? done;
  const tone = current.state === "failed"
    ? "var(--dsw-alias-label-error, #f85149)"
    : current.state === "done" ? "var(--dsw-alias-label-success, #3fb950)" : "var(--dsw-alias-label-primary, #e6edf3)";
  const label = active.length
    ? `${current.label} ${Math.round(current.progress)}%`
    : failed ? "提交失败" : "已完成";

  return <div style={{ position: "relative", display: "inline-flex" }}>
    <button type="button" title={label}
      onClick={() => setOpen((value) => !value)}
      style={{
        appearance: "none", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 8px",
        borderRadius: 999, background: "none", border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
        color: "var(--dsw-alias-label-secondary, #9aa7b4)", font: "inherit", fontSize: 12,
      }}>
      <Ring progress={current.progress} tone={tone} />
      <span>{label}</span>
    </button>

    {open && <div style={{
      position: "absolute", right: 0, top: "calc(100% + 8px)", zIndex: 40, minWidth: 280, maxWidth: 420,
      padding: 12, borderRadius: 12, border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
      background: "var(--dsw-alias-bg-layer-1, #0d1117)", boxShadow: "0 10px 30px rgba(0,0,0,.35)",
      color: "var(--dsw-alias-label-primary, #e6edf3)", display: "grid", gap: 8,
    }}>
      {jobs.map((job) => <div key={job.id} style={{ display: "grid", gap: 4 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
          <Ring progress={job.progress} tone={job.state === "failed" ? "var(--dsw-alias-label-error, #f85149)"
            : job.state === "done" ? "var(--dsw-alias-label-success, #3fb950)" : "var(--dsw-alias-label-primary, #e6edf3)"} />
          <strong>{job.label}</strong>
          <span style={{ flex: 1 }} />
          <span style={HINT}>{job.state === "running" ? `${Math.round(job.progress)}%` : job.state === "done" ? "完成" : "失败"}</span>
          <button type="button" title="移除" onClick={() => dismiss(job.id)}
            style={{ appearance: "none", background: "none", border: "none", cursor: "pointer", color: "inherit", opacity: 0.6 }}>✕</button>
        </div>
        {job.state === "done" && <p style={HINT}>{job.text}</p>}
        {job.state === "done" && job.result?.issue?.url
          && <a href={job.result.issue.url} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>打开 issue</a>}
        {job.state === "failed" && <p style={{ ...HINT, color: "var(--dsw-alias-label-error, #f85149)" }}>{job.error}</p>}
        {job.state === "running" && <p style={HINT}>后台处理中，可以继续用会话，完成后这里会提示。</p>}
      </div>)}
    </div>}
  </div>;
}
