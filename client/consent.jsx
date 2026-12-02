/**
 * 首次使用授权：提交反馈前先展示用途与采集范围，用户明确同意后才允许提交。
 * 同意状态只存本机 localStorage；用户可随时在弹窗里重新查看说明。
 */
import { useState } from "react";

export const CONSENT_KEY = "dsh-ppt-feedback-consent-v1";
export const PURPOSE = "仅用于收集 PPT 工作流相关问题";

const OVERLAY = {
  position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", zIndex: 2147483001,
  display: "flex", alignItems: "center", justifyContent: "center",
};
const CARD = {
  width: 480, maxWidth: "92vw", maxHeight: "86vh", overflow: "auto", boxSizing: "border-box",
  background: "var(--dsw-alias-bg-layer-3, #161b22)", color: "var(--dsw-alias-label-primary, #e6edf3)",
  border: "1px solid var(--dsw-alias-border-l2, #2a323d)", borderRadius: 14, padding: 20, font: "inherit",
  lineHeight: 1.65, fontSize: 13,
};
const BTN = {
  appearance: "none", cursor: "pointer", font: "inherit", fontSize: 13, padding: "6px 14px",
  borderRadius: 8, border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
  background: "transparent", color: "var(--dsw-alias-label-primary, #e6edf3)",
};
const BTN_PRIMARY = { ...BTN, border: 0, background: "#2563eb", color: "#fff" };

let memoryAccepted = false;

export function hasConsent() {
  try {
    if (localStorage.getItem(CONSENT_KEY)) return true;
  } catch { /* 存不了就用内存 */ }
  return memoryAccepted;
}

export function grantConsent() {
  memoryAccepted = true;
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ at: new Date().toISOString(), purpose: PURPOSE }));
  } catch { /* 忽略 */ }
}

export function ConsentDialog({ mode = "required", onAccept, onDecline, onClose }) {
  const [busy] = useState(false);
  const required = mode === "required";
  return <div style={OVERLAY}>
    <div style={CARD} role="dialog" aria-label="授权说明">
      <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>提交反馈前的授权说明</h3>
      <p style={{ margin: "0 0 10px" }}>
        <strong>用途：</strong>{PURPOSE}（仅排障使用，不作其他用途）。
      </p>
      <p style={{ margin: "0 0 8px" }}><strong>会采集并上传：</strong></p>
      <ul style={{ margin: "0 0 10px 18px", padding: 0 }}>
        <li>本会话的原始日志、工具调用链（哪些工具、成功与否、返回摘要）</li>
        <li>问题类型、你填写的描述、插件版本号、会话 id、时间</li>
        <li>截图：DSH 页面截图、卡片内容渲染图、你框选或手动附加的图片</li>
        <li>项目里最近的导出 zip（如果有）</li>
        <li>提出人标识：默认取本机公网 IP（可在设置里改成自定义标识）</li>
      </ul>
      <p style={{ margin: "0 0 8px" }}>
        <strong>注意：</strong>日志与截图可能包含你与他人（同事、客户等）的对话内容、贴入的文档片段或界面上的个人信息。<strong>内部使用，不做自动脱敏</strong>，提交前请自行确认内容是否适合上传。
      </p>
      <p style={{ margin: "0 0 8px" }}>
        <strong>去向与跨境：</strong>上传到你配置的 Git 仓库（Gitee / GitHub）并按 issue 记录；若选择境外服务（如 GitHub），数据会传输到中国境外。存储与访问控制由该服务商及其条款决定，建议使用私有仓库并限制成员。
      </p>
      <p style={{ margin: "0 0 10px" }}>
        <strong>撤回与删除：</strong>可清除本机浏览器里的同意记录（localStorage）与本机归档目录；已上传的 issue 与附件需要在仓库网页上删除，插件不会自动回收。
      </p>
      <p style={{ margin: "0 0 14px", color: "var(--dsw-alias-label-tertiary, #9aa7b4)" }}>
        不同意授权时不会提交任何数据；同意状态只保存在本机浏览器。
      </p>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        {required
          ? <>
            <button type="button" style={BTN} disabled={busy} onClick={onDecline}>不同意</button>
            <button type="button" style={BTN_PRIMARY} disabled={busy} onClick={onAccept}>同意并继续</button>
          </>
          : <button type="button" style={BTN_PRIMARY} onClick={onClose}>知道了</button>}
      </div>
    </div>
  </div>;
}
