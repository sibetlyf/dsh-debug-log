/**
 * 「反馈问题」：必填一句问题描述 → 选类型（流程 / UI）→ 自动截 DSH 页面（可预览/重拍）+ 手动补图 →
 * 连同会话日志、调用链、导出 zip 一起提交为 issue。
 */
import { useEffect, useState } from "react";
import { Button } from "@deepseek-ai/dsh-client-ui-primitives";
import { submitIssue, takeScreen } from "./transport.mjs";
import { RegionShot } from "./region-shot.jsx";
import { ConsentDialog, grantConsent, hasConsent, PURPOSE } from "./consent.jsx";

const OVERLAY = {
  position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", zIndex: 2147483000,
  display: "flex", alignItems: "center", justifyContent: "center",
};
const CARD = {
  width: 460, maxWidth: "92vw", maxHeight: "86vh", overflow: "auto", boxSizing: "border-box",
  background: "var(--dsw-alias-bg-layer-3, #161b22)", color: "var(--dsw-alias-label-primary, #e6edf3)",
  border: "1px solid var(--dsw-alias-border-l2, #2a323d)", borderRadius: 14, padding: 18, font: "inherit",
};
const LABEL = { fontSize: 13, color: "var(--dsw-alias-label-primary, #e6edf3)", display: "block", margin: "10px 0 6px" };
const INPUT = {
  width: "100%", boxSizing: "border-box", padding: "8px 10px", font: "inherit", fontSize: 13,
  border: "1px solid var(--dsw-alias-border-l2, #2a323d)", borderRadius: 8,
  background: "var(--dsw-alias-bg-layer-2, #0d1117)", color: "inherit", resize: "vertical",
};
const BTN = {
  appearance: "none", cursor: "pointer", font: "inherit", fontSize: 13, padding: "6px 14px",
  borderRadius: 8, border: "1px solid var(--dsw-alias-border-l2, #2a323d)", background: "none", color: "inherit",
};
const BTN_PRIMARY = { ...BTN, background: "var(--dsw-alias-label-primary, #e6edf3)", color: "var(--dsw-alias-bg-layer-3, #161b22)", borderColor: "transparent" };

const readAsDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ""));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

function IssueForm({ sessionId, onClose }) {
  const [consented, setConsented] = useState(() => hasConsent());
  const [showConsent, setShowConsent] = useState(false);
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState("flow");
  const [shot, setShot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);
  const [shotPreview, setShotPreview] = useState(null);
  const [shotBusy, setShotBusy] = useState(false);
  const [shotError, setShotError] = useState("");
  const [shotSource, setShotSource] = useState("");
  const [deckPreview, setDeckPreview] = useState(null);
  const [deckName, setDeckName] = useState("");
  const [regionStream, setRegionStream] = useState(null);
  const [regionImage, setRegionImage] = useState(null);
  const [regionSurface, setRegionSurface] = useState("");
  const [regionBusy, setRegionBusy] = useState(false);

  /** 点「截图」：收起弹窗，让浏览器共享当前标签页，用户直接在页面上框选。 */
  async function startRegion() {
    setRegionBusy(true);
    setShotError("");
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("当前浏览器不支持屏幕共享");
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30, displaySurface: "browser" },
        audio: false,
      });
      const surface = stream.getVideoTracks()[0]?.getSettings?.().displaySurface ?? "";
      setRegionSurface(surface);
      setRegionStream(stream);
    } catch (e) {
      // 浏览器不给共享（权限/嵌入限制）时，退回「宿主整屏底图 + 框选」。
      try {
        const data = await takeScreen(sessionId, { full: true });
        if (data?.image) {
          setRegionImage(data.image);
          setShotError("");
          return;
        }
      } catch { /* 连底图也没有，就报下面的错 */ }
      setShotError(e?.name === "NotAllowedError" ? "没有选择共享屏幕（已取消）" : String(e?.message ?? e));
    } finally {
      setRegionBusy(false);
    }
  }

  function stopRegion() {
    if (regionStream) for (const track of regionStream.getTracks()) track.stop();
    setRegionStream(null);
    setRegionImage(null);
  }

  async function grab() {
    setShotBusy(true);
    setShotError("");
    try {
      const data = await takeScreen(sessionId);
      setShotPreview(data?.image || null);
      setDeckPreview(data?.deck || null);
      setDeckName(data?.deckName || "");
      setShotSource(data?.source === "screen" ? "（整屏兜底）" : "");
      if (!data?.image) setShotError("截不到画面");
    } catch (e) {
      setShotPreview(null);
      setShotError(String(e?.message ?? e));
    } finally {
      setShotBusy(false);
    }
  }

  // 只有 UI 问题才在打开时自动截图；流程问题不点就不截。
  useEffect(() => {
    if (kind === "ui" && !shotPreview && !shotBusy) void grab();
  }, [kind]);

  async function submit() {
    setError("");
    if (!description.trim()) { setError("请先写一句话说明问题是什么"); return; }
    if (kind === "ui" && !shotPreview && !deckPreview && !shot) {
      setError("UI 问题需要一张截图：点「截图」框选，或手动附一张");
      return;
    }
    setBusy(true);
    try {
      const body = { sessionId, description: description.trim(), kind };
      if (shotPreview) body.autoScreenshot = shotPreview;
      if (deckPreview) body.deckScreenshot = deckPreview;
      if (shot) body.screenshot = await readAsDataUrl(shot);
      const data = await submitIssue(body);
      setDone(data);
    } catch (e) {
      setError(String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  }

  if (showConsent) {
    return <ConsentDialog mode="info" onClose={() => setShowConsent(false)} />;
  }

  // 首次使用先授权：不同意就不进入表单。
  if (!consented) {
    return <ConsentDialog mode="required"
      onAccept={() => { grantConsent(); setConsented(true); }}
      onDecline={onClose} />;
  }

  if (regionStream || regionImage) {
    return <RegionShot stream={regionStream} image={regionImage} surface={regionSurface}
      onCancel={stopRegion}
      onConfirm={(dataUrl) => {
        setShotPreview(dataUrl);
        setShotSource("（框选）");
        stopRegion();
      }} />;
  }

  return <div style={OVERLAY} onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <div style={CARD} role="dialog" aria-label="反馈问题">
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <strong style={{ fontSize: 15 }}>反馈问题</strong>
        <span style={{ flex: 1 }} />
        <button type="button" style={BTN} disabled={busy} onClick={onClose}>关闭</button>
      </div>

      {done ? <>
        <p style={{ fontSize: 13, margin: "14px 0 6px" }}>
          {done.state === "created" ? "已提交为 issue（附件是 feedback.zip 整包）"
            : done.state === "indexed" ? "整包已上传，并登记到反馈索引（当前仓库不支持 API 建 issue）"
              : "已保存到本地"}
        </p>
        {(done.issue?.url || done.url) && <p style={{ fontSize: 13, margin: "4px 0", wordBreak: "break-all" }}>
          <a href={done.issue?.url || done.url} target="_blank" rel="noreferrer">{done.issue?.url || done.url}</a>
        </p>}
        {done.indexUrl && <p style={{ fontSize: 13, margin: "4px 0", wordBreak: "break-all" }}>
          索引：<a href={done.indexUrl} target="_blank" rel="noreferrer">{done.indexUrl}</a>
        </p>}
        {done.webIssueUrl && <p style={{ fontSize: 13, margin: "8px 0", wordBreak: "break-all" }}>
          <a href={done.webIssueUrl} target="_blank" rel="noreferrer" style={{ fontWeight: 600 }}>
            → 在网页上开 issue（标题与正文已预填）
          </a>
        </p>}
        {done.state !== "created" && <p style={{ fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)" }}>
          {done.message || "未配置仓库，附件已写入本地"}
        </p>}
        {done.state !== "created" && <p style={{ fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)" }}>
          本地：{done.local?.dir}
        </p>}
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button type="button" style={BTN_PRIMARY} onClick={onClose}>完成</button>
        </div>
      </> : <>
        <label style={LABEL} htmlFor="ppt-issue-desc">问题是什么（必填）</label>
        <textarea id="ppt-issue-desc" style={{ ...INPUT, minHeight: 84 }} value={description}
          placeholder="例如：第 3 页成图里标题被裁掉了，导出后才发现"
          onChange={(event) => setDescription(event.target.value)} />

        <span style={LABEL}>问题类型</span>
        <div style={{ display: "flex", gap: 14, fontSize: 13 }}>
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input type="radio" name="ppt-issue-kind" checked={kind === "flow"} onChange={() => setKind("flow")} /> 流程问题
          </label>
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input type="radio" name="ppt-issue-kind" checked={kind === "ui"} onChange={() => setKind("ui")} /> UI 问题
          </label>
        </div>

        <span style={LABEL}>卡片内容{kind === "ui" ? "" : "（可选）"}（univer 渲染{deckName ? `：${deckName}` : ""}）</span>
        {deckPreview
          ? <img src={deckPreview} alt="卡片内容预览"
            style={{ width: "100%", borderRadius: 8, border: "1px solid var(--dsw-alias-border-l2, #2a323d)", display: "block" }} />
          : <p style={{ fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)" }}>
            {kind === "ui"
              ? "没渲染到卡片（项目里没找到 .univer 或 univer 服务不可用），请用页面截图或手动截图。"
              : "流程问题不要求截图，需要时点下面的「截图」。"}
          </p>}

        <span style={{ ...LABEL, marginTop: 12 }}>
          {kind === "ui" ? "页面截图（必填，提交前可确认）" : "页面截图（可选）"}{shotSource}
        </span>
        {shotBusy
          ? <p style={{ fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)" }}>正在截屏…</p>
          : shotPreview
            ? <img src={shotPreview} alt="自动截图预览"
              style={{ width: "100%", borderRadius: 8, border: "1px solid var(--dsw-alias-border-l2, #2a323d)", display: "block" }} />
            : <p style={{ fontSize: kind === "ui" ? 12 : 11, color: kind === "ui" ? "var(--dsw-alias-label-error, #f85149)" : "var(--dsw-alias-label-tertiary, #9aa7b4)" }}>
              {shotError ? shotError : kind === "ui" ? "还没有截图：点「截图」框选，或手动附一张。" : "流程问题不需要截图，需要时点「截图」。"}
            </p>}
        {shotPreview && shotError && <p style={{ fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)" }}>{shotError}</p>}
        <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
          <button type="button" style={BTN} disabled={shotBusy || busy || regionBusy} onClick={startRegion}>
            {regionBusy ? "准备中…" : shotPreview ? "重新框选" : "截图"}
          </button>
          <button type="button" style={BTN} disabled={shotBusy || busy} onClick={() => grab()}>重拍页面</button>
        </div>

        <>
          <label style={LABEL} htmlFor="ppt-issue-shot">手动补充截图（可选）</label>
          <input id="ppt-issue-shot" type="file" accept="image/png,image/jpeg,image/webp"
            onChange={(event) => setShot(event.target.files?.[0] ?? null)} />
          {shot && <p style={{ fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)" }}>已选择：{shot.name}</p>}
        </>

        <p style={{ fontSize: 12, lineHeight: 1.6, color: "var(--dsw-alias-label-tertiary, #9aa7b4)", margin: "12px 0 0" }}>
          {PURPOSE}。提交时会带上本会话原始日志与调用链、卡片内容/页面截图、最近的导出 zip、插件版本号和提出人标识（默认公网 IP）。
        </p>
        <p style={{ fontSize: 12, margin: "4px 0 0" }}>
          <button type="button" onClick={() => setShowConsent(true)}
            style={{ background: "none", border: 0, padding: 0, color: "#6aa9ff", cursor: "pointer", font: "inherit" }}>
            查看授权说明
          </button>
        </p>

        {error && <p style={{ fontSize: 12, color: "var(--dsw-alias-label-error, #f85149)" }}>{error}</p>}

        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button type="button" style={{ ...BTN_PRIMARY, opacity: busy ? 0.5 : 1 }} disabled={busy} onClick={submit}>
            {busy ? "提交中…" : "提交"}
          </button>
          <button type="button" style={BTN} disabled={busy} onClick={onClose}>取消</button>
        </div>
      </>}
    </div>
  </div>;
}

export function IssueButton({ sessionId }) {
  const [open, setOpen] = useState(false);
  if (!sessionId) return null;
  return <>
    <Button className="dsh-debug-log-issue" type="button" variant="ghost" size="sm"
      title="反馈问题：描述 + 类型（UI 类附截图），日志和导出 zip 会自动带上"
      onClick={() => setOpen(true)}>反馈问题</Button>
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
