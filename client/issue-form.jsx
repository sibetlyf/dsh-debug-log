/**
 * 反馈弹窗（参考 DSH 原生「提交反馈」的样子）：
 * 类型胶囊 + 一个输入框 + 提交；输入框里可以直接粘贴截图。
 * 日志、调用链、会话 ZIP 由宿主自动带，不再在界面上让用户选。
 */
import { useEffect, useState } from "react";
import { exportNativeLog, submitIssue, uploadSessionLog } from "./transport.mjs";
import { startJob } from "./jobs.js";
import { ConsentDialog, grantConsent, hasConsent, PURPOSE } from "./consent.jsx";

const KINDS = [
  { id: "flow", label: "流程问题" },
  { id: "task", label: "任务结果" },
  { id: "follow", label: "指令理解与遵循" },
  { id: "ui", label: "UI 问题" },
  { id: "perf", label: "稳定性和速度" },
  { id: "cost", label: "资源使用与费用" },
  { id: "security", label: "安全隐私与权限" },
  { id: "other", label: "其他" },
];
const MAX_IMAGES = 4;

const OVERLAY = {
  position: "fixed", inset: 0, zIndex: 2147483000, background: "rgba(0,0,0,.45)",
  display: "flex", alignItems: "center", justifyContent: "center", padding: 16,
};
const CARD = {
  width: "100%", maxWidth: 620, maxHeight: "88vh", overflow: "auto",
  background: "var(--dsw-alias-bg-layer-1, #0d1117)", color: "var(--dsw-alias-label-primary, #e6edf3)",
  border: "1px solid var(--dsw-alias-border-l2, #2a323d)", borderRadius: 14, padding: 20,
  boxShadow: "0 12px 40px rgba(0,0,0,.35)",
};
const HINT = { margin: 0, fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)", lineHeight: 1.6 };
const CHIP = {
  appearance: "none", cursor: "pointer", font: "inherit", fontSize: 13, padding: "6px 12px",
  borderRadius: 999, border: "1px solid var(--dsw-alias-border-l2, #2a323d)", background: "none",
  color: "var(--dsw-alias-label-secondary, #9aa7b4)",
};
const CHIP_ON = { ...CHIP, background: "var(--dsw-alias-label-primary, #e6edf3)", color: "var(--dsw-alias-bg-layer-3, #161b22)", borderColor: "transparent" };
const BOX = {
  boxSizing: "border-box", width: "100%", minHeight: 140, resize: "vertical", padding: "10px 12px",
  font: "inherit", fontSize: 13, lineHeight: 1.6, borderRadius: 10,
  border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
  background: "var(--dsw-alias-bg-layer-2, #161b22)", color: "var(--dsw-alias-label-primary, #e6edf3)",
};
const BTN = {
  appearance: "none", cursor: "pointer", font: "inherit", fontSize: 13, padding: "8px 14px",
  borderRadius: 10, border: "1px solid var(--dsw-alias-border-l2, #2a323d)", background: "none",
  color: "var(--dsw-alias-label-secondary, #9aa7b4)",
};
const BTN_PRIMARY = { ...BTN, background: "var(--dsw-alias-label-primary, #e6edf3)", color: "var(--dsw-alias-bg-layer-3, #161b22)", borderColor: "transparent" };
const THUMB = { width: 64, height: 64, objectFit: "cover", borderRadius: 8, border: "1px solid var(--dsw-alias-border-l2, #2a323d)" };

const readAsDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result ?? ""));
  reader.onerror = () => reject(reader.error ?? new Error("读取图片失败"));
  reader.readAsDataURL(file);
});

function IssueForm({ sessionId, onClose }) {
  const [consented, setConsented] = useState(() => hasConsent());
  const [showConsent, setShowConsent] = useState(false);
  const [kind, setKind] = useState("flow");
  const [description, setDescription] = useState("");
  const [images, setImages] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!consented) setShowConsent(true);
  }, [consented]);

  async function addFiles(files) {
    const picked = [...files].filter((file) => /^image\//u.test(file.type)).slice(0, MAX_IMAGES - images.length);
    if (!picked.length) return;
    const encoded = [];
    for (const file of picked) {
      try { encoded.push({ name: file.name || "paste.png", dataUrl: await readAsDataUrl(file) }); } catch { /* 跳过坏图 */ }
    }
    if (encoded.length) setImages((prev) => [...prev, ...encoded].slice(0, MAX_IMAGES));
  }

  function closeThen(run) {
    // 先关弹窗，再把重活丢到后台；这样点完提交立刻回到会话，进度在会话头的环里看。
    setError("");
    onClose();
    setTimeout(run, 0);
  }

  function submit() {
    if (!description.trim()) { setError("先写一句说明问题是什么"); return; }
    if (kind === "ui" && images.length === 0) { setError("UI 问题请附图：直接粘贴到输入框即可"); return; }
    const payload = {
      sessionId,
      description: description.trim(),
      kind,
      screenshots: images.map((item) => item.dataUrl),
    };
    closeThen(() => startJob({
      label: "提交反馈",
      run: async () => {
        const native = await exportNativeLog(sessionId).catch(() => null);
        return submitIssue({ ...payload, ...(native ? { nativeSessionLog: native } : {}) });
      },
      successText: (result) => (result?.issue?.url ? "已提交，点开可见 issue" : `已存本地：${result?.message ?? "未配置仓库"}`),
    }));
  }

  function uploadOnly() {
    closeThen(() => startJob({
      label: "上传日志",
      run: () => uploadSessionLog(sessionId),
      successText: (data) => (data?.cloud?.state === "uploaded"
        ? `已上传${data?.artifacts?.count ? `（含 ${data.artifacts.count} 个制品）` : ""}`
        : `已存本地：${data?.cloud?.message ?? "未配置仓库"}`),
    }));
  }

  return <div style={OVERLAY} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    {showConsent && <ConsentDialog purpose={PURPOSE}
      onAccept={() => { grantConsent(); setConsented(true); setShowConsent(false); }}
      onDecline={onClose} />}

    <div style={CARD}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 14 }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>提交反馈</h3>
        <span style={{ flex: 1 }} />
        <button type="button" style={{ ...BTN, border: "none", padding: 4 }} title="关闭" onClick={onClose}>✕</button>
      </div>

      {<>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
          {KINDS.map((item) => <button key={item.id} type="button"
            style={kind === item.id ? CHIP_ON : CHIP} onClick={() => setKind(item.id)}>{item.label}</button>)}
        </div>

        <textarea style={BOX} value={description}
          placeholder="填写详情以帮助改进体验，提交内容会包括当前对话的日志（可直接粘贴截图）"
          onChange={(event) => setDescription(event.target.value)}
          onPaste={(event) => {
            const files = [...(event.clipboardData?.files ?? [])].filter((file) => /^image\//u.test(file.type));
            if (!files.length) return;
            event.preventDefault();
            void addFiles(files);
          }} />

        {images.length > 0 && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
          {images.map((item, index) => <div key={`${item.name}-${index}`} style={{ position: "relative" }}>
            <img src={item.dataUrl} alt={item.name} style={THUMB} />
            <button type="button" title="移除"
              style={{ position: "absolute", top: -6, right: -6, width: 20, height: 20, borderRadius: 10, border: "none",
                cursor: "pointer", background: "rgba(0,0,0,.7)", color: "#fff", fontSize: 11 }}
              onClick={() => setImages((prev) => prev.filter((_, i) => i !== index))}>✕</button>
          </div>)}
        </div>}

        <p style={{ ...HINT, marginTop: 8 }}>
          粘贴图片可直接附上（最多 {MAX_IMAGES} 张）。日志、调用链和本会话 ZIP 会自动带上。
        </p>

        {error && <p style={{ ...HINT, color: "var(--dsw-alias-label-error, #f85149)", marginTop: 8 }}>{error}</p>}

        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 14 }}>
          <label style={{ ...BTN, display: "inline-flex", alignItems: "center" }}>
            选图
            <input type="file" accept="image/*" multiple style={{ display: "none" }}
              onChange={(event) => { void addFiles(event.target.files ?? []); event.target.value = ""; }} />
          </label>
          <button type="button" style={{ ...BTN, border: "none", padding: "4px 6px" }} title="不建 issue，只把本会话日志+制品传到仓库"
            onClick={uploadOnly}>只上传日志</button>
          <span style={{ flex: 1 }} />
          <span style={{ ...HINT, opacity: 0.7 }}>{typeof __DSH_DEBUG_LOG_VERSION__ === "undefined" ? "" : `v${__DSH_DEBUG_LOG_VERSION__}`}</span>
          <button type="button" style={BTN} onClick={onClose}>取消</button>
          <button type="button" style={BTN_PRIMARY} onClick={submit}>提交</button>
        </div>
      </>}
    </div>
  </div>;
}

export function IssueButton({ sessionId }) {
  const [open, setOpen] = useState(false);
  if (!sessionId) return null;
  return <>
    <button type="button" className="dsh-debug-log-issue" title="反馈问题：描述 + 类型（UI 类附截图），日志会自动带上"
      style={{ ...BTN, border: "none", padding: "4px 8px", color: "inherit" }}
      onClick={() => setOpen(true)}>反馈问题</button>
    {open && <IssueForm sessionId={sessionId} onClose={() => setOpen(false)} />}
  </>;
}

export function apply(ctx) {
  ctx.effect(() => ctx.slots.inject("conversation.session.header.utilities", () => ctx.slots.register({
    name: "conversation.session.header.utilities",
    id: "dsh-debug-log/issue",
    order: 12,
    inject: (sessionId) => ({ sessionId }),
  }, IssueButton)));
}
