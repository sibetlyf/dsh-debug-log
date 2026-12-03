window.__ModuleLoader__.load({
  id: "@cmjt/dsh-debug-log",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// client/index.jsx
var index_exports = {};
__export(index_exports, {
  IssueButton: () => IssueButton,
  apply: () => apply2,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);

// client/issue-form.jsx
var import_react2 = require("react");

// client/transport.mjs
function hostFetch(url, options) {
  const transport = globalThis.__DSH_TRANSPORT__;
  return transport?.fetch ? transport.fetch(url, options) : globalThis.fetch(url, options);
}
async function jsonOf(response) {
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error) throw new Error(data?.error || `\u8BF7\u6C42\u5931\u8D25\uFF08${response.status}\uFF09`);
  return data;
}
function loadConfig(signal) {
  return hostFetch("api/debug-log-config", { signal }).then(jsonOf);
}
function saveConfig(patch, signal) {
  return hostFetch("api/debug-log-config", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
    signal
  }).then(jsonOf);
}
function uploadSessionLog(sessionId, signal) {
  return hostFetch("api/ppt-debug-upload", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId }),
    signal
  }).then(jsonOf);
}
function submitIssue(body, signal) {
  return hostFetch("api/debug-log-issue", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal
  }).then(jsonOf);
}
function loadReport(sessionId, signal) {
  return hostFetch(`api/debug-log-report?${new URLSearchParams({ sessionId })}`, { signal }).then(jsonOf);
}
async function exportNativeLog(sessionId, { maxBytes = 64 * 1024 * 1024 } = {}) {
  if (!sessionId) return null;
  const response = await fetch(`api/session.export?${new URLSearchParams({ sessionId, includeDescendants: "true" })}`);
  if (!response.ok) throw new Error(`\u5BFC\u51FA\u4F1A\u8BDD\u65E5\u5FD7\u5931\u8D25\uFF08${response.status}\uFF09`);
  const blob = await response.blob();
  if (!blob.size || blob.size > maxBytes) return null;
  const buffer = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 32768;
  for (let index = 0; index < buffer.length; index += chunk) {
    binary += String.fromCharCode(...buffer.subarray(index, index + chunk));
  }
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/iu);
  return {
    name: match ? decodeURIComponent(match[1]) : `dsh-session-${sessionId}.zip`,
    data: btoa(binary)
  };
}
function loadHistory(limit = 20, signal) {
  return hostFetch(`api/debug-log-history?${new URLSearchParams({ limit: String(limit) })}`, { signal }).then(jsonOf);
}

// client/jobs.js
var listeners = /* @__PURE__ */ new Set();
var jobs = /* @__PURE__ */ new Map();
var seq = 0;
function emit() {
  for (const listener of listeners) {
    try {
      listener(list());
    } catch {
    }
  }
}
function subscribe(listener) {
  listeners.add(listener);
  listener(list());
  return () => listeners.delete(listener);
}
function list() {
  return [...jobs.values()].sort((a, b) => a.startedAt - b.startedAt);
}
function scheduleAdvance(id) {
  const timer = setInterval(() => {
    const job = jobs.get(id);
    if (!job || job.state !== "running") {
      clearInterval(timer);
      return;
    }
    const remaining = 90 - job.progress;
    if (remaining <= 0) return;
    job.progress = Math.min(90, job.progress + Math.max(1, Math.round(remaining * 0.12)));
    emit();
  }, 600);
  return timer;
}
function startJob({ label, run, successText }) {
  seq += 1;
  const id = `job-${Date.now()}-${seq}`;
  const job = {
    id,
    label,
    progress: 4,
    state: "running",
    startedAt: Date.now(),
    finishedAt: 0,
    result: null,
    error: "",
    text: ""
  };
  jobs.set(id, job);
  emit();
  const timer = scheduleAdvance(id);
  Promise.resolve().then(run).then((result) => {
    clearInterval(timer);
    job.progress = 100;
    job.state = "done";
    job.finishedAt = Date.now();
    job.result = result ?? null;
    job.text = successText ? successText(job.result) : "\u5DF2\u5B8C\u6210";
    emit();
    setTimeout(() => dismiss(id), 15e3);
  }).catch((error) => {
    clearInterval(timer);
    job.progress = 100;
    job.state = "failed";
    job.finishedAt = Date.now();
    job.error = String(error?.message ?? error);
    emit();
    setTimeout(() => dismiss(id), 3e4);
  });
  return id;
}
function dismiss(id) {
  jobs.delete(id);
  emit();
}

// client/consent.jsx
var import_react = require("react");
var import_jsx_runtime = require("react/jsx-runtime");
var CONSENT_KEY = "dsh-ppt-feedback-consent-v1";
var PURPOSE = "\u4EC5\u7528\u4E8E\u6536\u96C6 PPT \u5DE5\u4F5C\u6D41\u76F8\u5173\u95EE\u9898";
var OVERLAY = {
  position: "fixed",
  inset: 0,
  background: "rgba(0,0,0,.45)",
  zIndex: 2147483001,
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};
var CARD = {
  width: 480,
  maxWidth: "92vw",
  maxHeight: "86vh",
  overflow: "auto",
  boxSizing: "border-box",
  background: "var(--dsw-alias-bg-layer-3, #161b22)",
  color: "var(--dsw-alias-label-primary, #e6edf3)",
  border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
  borderRadius: 14,
  padding: 20,
  font: "inherit",
  lineHeight: 1.65,
  fontSize: 13
};
var BTN = {
  appearance: "none",
  cursor: "pointer",
  font: "inherit",
  fontSize: 13,
  padding: "6px 14px",
  borderRadius: 8,
  border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
  background: "transparent",
  color: "var(--dsw-alias-label-primary, #e6edf3)"
};
var BTN_PRIMARY = { ...BTN, border: 0, background: "#2563eb", color: "#fff" };
var memoryAccepted = false;
function hasConsent() {
  try {
    if (localStorage.getItem(CONSENT_KEY)) return true;
  } catch {
  }
  return memoryAccepted;
}
function grantConsent() {
  memoryAccepted = true;
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ at: (/* @__PURE__ */ new Date()).toISOString(), purpose: PURPOSE }));
  } catch {
  }
}
function ConsentDialog({ mode = "required", onAccept, onDecline, onClose }) {
  const [busy] = (0, import_react.useState)(false);
  const required = mode === "required";
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: OVERLAY, children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: CARD, role: "dialog", "aria-label": "\u6388\u6743\u8BF4\u660E", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", { style: { margin: "0 0 10px", fontSize: 15 }, children: "\u63D0\u4EA4\u53CD\u9988\u524D\u7684\u6388\u6743\u8BF4\u660E" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { style: { margin: "0 0 10px" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: "\u7528\u9014\uFF1A" }),
      PURPOSE,
      "\uFF08\u4EC5\u6392\u969C\u4F7F\u7528\uFF0C\u4E0D\u4F5C\u5176\u4ED6\u7528\u9014\uFF09\u3002"
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { style: { margin: "0 0 8px" }, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: "\u4F1A\u91C7\u96C6\u5E76\u4E0A\u4F20\uFF1A" }) }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("ul", { style: { margin: "0 0 10px 18px", padding: 0 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "\u672C\u4F1A\u8BDD\u7684\u539F\u59CB\u65E5\u5FD7\u3001\u5DE5\u5177\u8C03\u7528\u94FE\uFF08\u54EA\u4E9B\u5DE5\u5177\u3001\u6210\u529F\u4E0E\u5426\u3001\u8FD4\u56DE\u6458\u8981\uFF09" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "\u95EE\u9898\u7C7B\u578B\u3001\u4F60\u586B\u5199\u7684\u63CF\u8FF0\u3001\u63D2\u4EF6\u7248\u672C\u53F7\u3001\u4F1A\u8BDD id\u3001\u65F6\u95F4" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "\u622A\u56FE\uFF1ADSH \u9875\u9762\u622A\u56FE\u3001\u5361\u7247\u5185\u5BB9\u6E32\u67D3\u56FE\u3001\u4F60\u6846\u9009\u6216\u624B\u52A8\u9644\u52A0\u7684\u56FE\u7247" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "\u9879\u76EE\u91CC\u6700\u8FD1\u7684\u5BFC\u51FA zip\uFF08\u5982\u679C\u6709\uFF09" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "\u63D0\u51FA\u4EBA\u6807\u8BC6\uFF1A\u9ED8\u8BA4\u53D6\u672C\u673A\u516C\u7F51 IP\uFF08\u53EF\u5728\u8BBE\u7F6E\u91CC\u6539\u6210\u81EA\u5B9A\u4E49\u6807\u8BC6\uFF09" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { style: { margin: "0 0 8px" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: "\u6CE8\u610F\uFF1A" }),
      "\u65E5\u5FD7\u4E0E\u622A\u56FE\u53EF\u80FD\u5305\u542B\u4F60\u4E0E\u4ED6\u4EBA\uFF08\u540C\u4E8B\u3001\u5BA2\u6237\u7B49\uFF09\u7684\u5BF9\u8BDD\u5185\u5BB9\u3001\u8D34\u5165\u7684\u6587\u6863\u7247\u6BB5\u6216\u754C\u9762\u4E0A\u7684\u4E2A\u4EBA\u4FE1\u606F\u3002",
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: "\u5185\u90E8\u4F7F\u7528\uFF0C\u4E0D\u505A\u81EA\u52A8\u8131\u654F" }),
      "\uFF0C\u63D0\u4EA4\u524D\u8BF7\u81EA\u884C\u786E\u8BA4\u5185\u5BB9\u662F\u5426\u9002\u5408\u4E0A\u4F20\u3002"
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { style: { margin: "0 0 8px" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: "\u53BB\u5411\u4E0E\u8DE8\u5883\uFF1A" }),
      "\u4E0A\u4F20\u5230\u4F60\u914D\u7F6E\u7684 Git \u4ED3\u5E93\uFF08Gitee / GitHub\uFF09\u5E76\u6309 issue \u8BB0\u5F55\uFF1B\u82E5\u9009\u62E9\u5883\u5916\u670D\u52A1\uFF08\u5982 GitHub\uFF09\uFF0C\u6570\u636E\u4F1A\u4F20\u8F93\u5230\u4E2D\u56FD\u5883\u5916\u3002\u5B58\u50A8\u4E0E\u8BBF\u95EE\u63A7\u5236\u7531\u8BE5\u670D\u52A1\u5546\u53CA\u5176\u6761\u6B3E\u51B3\u5B9A\uFF0C\u5EFA\u8BAE\u4F7F\u7528\u79C1\u6709\u4ED3\u5E93\u5E76\u9650\u5236\u6210\u5458\u3002"
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { style: { margin: "0 0 10px" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: "\u64A4\u56DE\u4E0E\u5220\u9664\uFF1A" }),
      "\u53EF\u6E05\u9664\u672C\u673A\u6D4F\u89C8\u5668\u91CC\u7684\u540C\u610F\u8BB0\u5F55\uFF08localStorage\uFF09\u4E0E\u672C\u673A\u5F52\u6863\u76EE\u5F55\uFF1B\u5DF2\u4E0A\u4F20\u7684 issue \u4E0E\u9644\u4EF6\u9700\u8981\u5728\u4ED3\u5E93\u7F51\u9875\u4E0A\u5220\u9664\uFF0C\u63D2\u4EF6\u4E0D\u4F1A\u81EA\u52A8\u56DE\u6536\u3002"
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { style: { margin: "0 0 14px", color: "var(--dsw-alias-label-tertiary, #9aa7b4)" }, children: "\u4E0D\u540C\u610F\u6388\u6743\u65F6\u4E0D\u4F1A\u63D0\u4EA4\u4EFB\u4F55\u6570\u636E\uFF1B\u540C\u610F\u72B6\u6001\u53EA\u4FDD\u5B58\u5728\u672C\u673A\u6D4F\u89C8\u5668\u3002" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { display: "flex", gap: 8, justifyContent: "flex-end" }, children: required ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: BTN, disabled: busy, onClick: onDecline, children: "\u4E0D\u540C\u610F" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: BTN_PRIMARY, disabled: busy, onClick: onAccept, children: "\u540C\u610F\u5E76\u7EE7\u7EED" })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: BTN_PRIMARY, onClick: onClose, children: "\u77E5\u9053\u4E86" }) })
  ] }) });
}

// client/issue-form.jsx
var import_jsx_runtime2 = require("react/jsx-runtime");
var KINDS = [
  { id: "flow", label: "\u6D41\u7A0B\u95EE\u9898" },
  { id: "task", label: "\u4EFB\u52A1\u7ED3\u679C" },
  { id: "follow", label: "\u6307\u4EE4\u7406\u89E3\u4E0E\u9075\u5FAA" },
  { id: "ui", label: "UI \u95EE\u9898" },
  { id: "perf", label: "\u7A33\u5B9A\u6027\u548C\u901F\u5EA6" },
  { id: "cost", label: "\u8D44\u6E90\u4F7F\u7528\u4E0E\u8D39\u7528" },
  { id: "security", label: "\u5B89\u5168\u9690\u79C1\u4E0E\u6743\u9650" },
  { id: "other", label: "\u5176\u4ED6" }
];
var MAX_IMAGES = 4;
var OVERLAY2 = {
  position: "fixed",
  inset: 0,
  zIndex: 2147483e3,
  background: "rgba(0,0,0,.45)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 16
};
var CARD2 = {
  width: "100%",
  maxWidth: 620,
  maxHeight: "88vh",
  overflow: "auto",
  background: "var(--dsw-alias-bg-layer-1, #0d1117)",
  color: "var(--dsw-alias-label-primary, #e6edf3)",
  border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
  borderRadius: 14,
  padding: 20,
  boxShadow: "0 12px 40px rgba(0,0,0,.35)"
};
var HINT = { margin: 0, fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)", lineHeight: 1.6 };
var CHIP = {
  appearance: "none",
  cursor: "pointer",
  font: "inherit",
  fontSize: 13,
  padding: "6px 12px",
  borderRadius: 999,
  border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
  background: "none",
  color: "var(--dsw-alias-label-secondary, #9aa7b4)"
};
var CHIP_ON = { ...CHIP, background: "var(--dsw-alias-label-primary, #e6edf3)", color: "var(--dsw-alias-bg-layer-3, #161b22)", borderColor: "transparent" };
var BOX = {
  boxSizing: "border-box",
  width: "100%",
  minHeight: 140,
  resize: "vertical",
  padding: "10px 12px",
  font: "inherit",
  fontSize: 13,
  lineHeight: 1.6,
  borderRadius: 10,
  border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
  background: "var(--dsw-alias-bg-layer-2, #161b22)",
  color: "var(--dsw-alias-label-primary, #e6edf3)"
};
var BTN2 = {
  appearance: "none",
  cursor: "pointer",
  font: "inherit",
  fontSize: 13,
  padding: "8px 14px",
  borderRadius: 10,
  border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
  background: "none",
  color: "var(--dsw-alias-label-secondary, #9aa7b4)"
};
var BTN_PRIMARY2 = { ...BTN2, background: "var(--dsw-alias-label-primary, #e6edf3)", color: "var(--dsw-alias-bg-layer-3, #161b22)", borderColor: "transparent" };
var THUMB = { width: 64, height: 64, objectFit: "cover", borderRadius: 8, border: "1px solid var(--dsw-alias-border-l2, #2a323d)" };
var readAsDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result ?? ""));
  reader.onerror = () => reject(reader.error ?? new Error("\u8BFB\u53D6\u56FE\u7247\u5931\u8D25"));
  reader.readAsDataURL(file);
});
function IssueForm({ sessionId, onClose }) {
  const [consented, setConsented] = (0, import_react2.useState)(() => hasConsent());
  const [showConsent, setShowConsent] = (0, import_react2.useState)(false);
  const [kind, setKind] = (0, import_react2.useState)("flow");
  const [description, setDescription] = (0, import_react2.useState)("");
  const [images, setImages] = (0, import_react2.useState)([]);
  const [busy, setBusy] = (0, import_react2.useState)(false);
  const [error, setError] = (0, import_react2.useState)("");
  const [done, setDone] = (0, import_react2.useState)(null);
  (0, import_react2.useEffect)(() => {
    if (!consented) setShowConsent(true);
  }, [consented]);
  async function addFiles(files) {
    const picked = [...files].filter((file) => /^image\//u.test(file.type)).slice(0, MAX_IMAGES - images.length);
    if (!picked.length) return;
    const encoded = [];
    for (const file of picked) {
      try {
        encoded.push({ name: file.name || "paste.png", dataUrl: await readAsDataUrl(file) });
      } catch {
      }
    }
    if (encoded.length) setImages((prev) => [...prev, ...encoded].slice(0, MAX_IMAGES));
  }
  async function submit() {
    if (!description.trim()) {
      setError("\u5148\u5199\u4E00\u53E5\u8BF4\u660E\u95EE\u9898\u662F\u4EC0\u4E48");
      return;
    }
    if (kind === "ui" && images.length === 0) {
      setError("UI \u95EE\u9898\u8BF7\u9644\u56FE\uFF1A\u76F4\u63A5\u7C98\u8D34\u5230\u8F93\u5165\u6846\u5373\u53EF");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const native = await exportNativeLog(sessionId).catch(() => null);
      const data = await submitIssue({
        sessionId,
        description: description.trim(),
        kind,
        screenshots: images.map((item) => item.dataUrl),
        ...native ? { nativeSessionLog: native } : {}
      });
      setDone(data);
    } catch (e) {
      setError(String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  }
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: OVERLAY2, onMouseDown: (event) => {
    if (event.target === event.currentTarget) onClose();
  }, children: [
    showConsent && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      ConsentDialog,
      {
        purpose: PURPOSE,
        onAccept: () => {
          grantConsent();
          setConsented(true);
          setShowConsent(false);
        },
        onDecline: onClose
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: CARD2, children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: { display: "flex", alignItems: "baseline", gap: 10, marginBottom: 14 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h3", { style: { margin: 0, fontSize: 16, fontWeight: 600 }, children: "\u63D0\u4EA4\u53CD\u9988" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { style: { flex: 1 } }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", style: { ...BTN2, border: "none", padding: 4 }, title: "\u5173\u95ED", onClick: onClose, children: "\u2715" })
      ] }),
      done ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { style: { ...HINT, marginBottom: 12 }, children: done.issue?.url ? "\u5DF2\u63D0\u4EA4\uFF0C\u53EF\u5728\u6253\u5F00\u7684 issue \u91CC\u7EE7\u7EED\u8BA8\u8BBA\u3002" : `\u5DF2\u8BB0\u5F55\u5230\u672C\u5730\uFF1A${done.message ?? "\u672A\u914D\u7F6E\u65E5\u5FD7\u4ED3\u5E93\u6216\u4E0A\u4F20\u5931\u8D25"}` }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: { display: "flex", gap: 8 }, children: [
          done.issue?.url && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("a", { style: { ...BTN_PRIMARY2, textDecoration: "none" }, href: done.issue.url, target: "_blank", rel: "noreferrer", children: "\u6253\u5F00 issue" }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", style: BTN2, onClick: onClose, children: "\u5B8C\u6210" })
        ] })
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { style: { display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }, children: KINDS.map((item) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "button",
          {
            type: "button",
            style: kind === item.id ? CHIP_ON : CHIP,
            onClick: () => setKind(item.id),
            children: item.label
          },
          item.id
        )) }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "textarea",
          {
            style: BOX,
            value: description,
            placeholder: "\u586B\u5199\u8BE6\u60C5\u4EE5\u5E2E\u52A9\u6539\u8FDB\u4F53\u9A8C\uFF0C\u63D0\u4EA4\u5185\u5BB9\u4F1A\u5305\u62EC\u5F53\u524D\u5BF9\u8BDD\u7684\u65E5\u5FD7\uFF08\u53EF\u76F4\u63A5\u7C98\u8D34\u622A\u56FE\uFF09",
            onChange: (event) => setDescription(event.target.value),
            onPaste: (event) => {
              const files = [...event.clipboardData?.files ?? []].filter((file) => /^image\//u.test(file.type));
              if (!files.length) return;
              event.preventDefault();
              void addFiles(files);
            }
          }
        ),
        images.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { style: { display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }, children: images.map((item, index) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: { position: "relative" }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("img", { src: item.dataUrl, alt: item.name, style: THUMB }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "button",
            {
              type: "button",
              title: "\u79FB\u9664",
              style: {
                position: "absolute",
                top: -6,
                right: -6,
                width: 20,
                height: 20,
                borderRadius: 10,
                border: "none",
                cursor: "pointer",
                background: "rgba(0,0,0,.7)",
                color: "#fff",
                fontSize: 11
              },
              onClick: () => setImages((prev) => prev.filter((_, i) => i !== index)),
              children: "\u2715"
            }
          )
        ] }, `${item.name}-${index}`)) }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("p", { style: { ...HINT, marginTop: 8 }, children: [
          "\u7C98\u8D34\u56FE\u7247\u53EF\u76F4\u63A5\u9644\u4E0A\uFF08\u6700\u591A ",
          MAX_IMAGES,
          " \u5F20\uFF09\u3002\u65E5\u5FD7\u3001\u8C03\u7528\u94FE\u548C\u672C\u4F1A\u8BDD ZIP \u4F1A\u81EA\u52A8\u5E26\u4E0A\u3002"
        ] }),
        error && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { style: { ...HINT, color: "var(--dsw-alias-label-error, #f85149)", marginTop: 8 }, children: error }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: { display: "flex", gap: 8, alignItems: "center", marginTop: 14 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("label", { style: { ...BTN2, display: "inline-flex", alignItems: "center" }, children: [
            "\u9009\u56FE",
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
              "input",
              {
                type: "file",
                accept: "image/*",
                multiple: true,
                style: { display: "none" },
                onChange: (event) => {
                  void addFiles(event.target.files ?? []);
                  event.target.value = "";
                }
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { style: { flex: 1 } }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", style: BTN2, onClick: onClose, children: "\u53D6\u6D88" }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", style: { ...BTN_PRIMARY2, opacity: busy ? 0.5 : 1 }, disabled: busy, onClick: submit, children: busy ? "\u63D0\u4EA4\u4E2D\u2026" : "\u63D0\u4EA4" })
        ] })
      ] })
    ] })
  ] });
}
function IssueButton({ sessionId }) {
  const [open, setOpen] = (0, import_react2.useState)(false);
  if (!sessionId) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      "button",
      {
        type: "button",
        className: "dsh-debug-log-issue",
        title: "\u53CD\u9988\u95EE\u9898\uFF1A\u63CF\u8FF0 + \u7C7B\u578B\uFF08UI \u7C7B\u9644\u622A\u56FE\uFF09\uFF0C\u65E5\u5FD7\u4F1A\u81EA\u52A8\u5E26\u4E0A",
        style: { ...BTN2, border: "none", padding: "4px 8px", color: "inherit" },
        onClick: () => setOpen(true),
        children: "\u53CD\u9988\u95EE\u9898"
      }
    ),
    open && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(IssueForm, { sessionId, onClose: () => setOpen(false) })
  ] });
}
function apply(ctx) {
  ctx.effect(() => ctx.slots.inject("conversation.session.header.utilities", () => ctx.slots.register({
    name: "conversation.session.header.utilities",
    id: "dsh-debug-log/issue",
    order: 12,
    inject: (sessionId) => ({ sessionId })
  }, IssueButton)));
}

// client/debug-config.jsx
var import_react3 = require("react");
var import_jsx_runtime3 = require("react/jsx-runtime");
var EMPTY = { provider: "none", repo: "", branch: "main", prefix: "debug-log", dir: "", apiBase: "", userName: "", aiAnalysis: false };
var S = {
  card: { listStyle: "none", border: "1px solid var(--dsw-alias-border-l2, #2a323d)", borderRadius: 12, padding: 16, margin: "8px 0" },
  title: { margin: 0, fontSize: 15, fontWeight: 600, color: "var(--dsw-alias-label-primary, #e6edf3)" },
  desc: { margin: "4px 0 12px", fontSize: 13, color: "var(--dsw-alias-label-tertiary, #9aa7b4)", lineHeight: 1.5 },
  field: { display: "grid", gap: 6, padding: "8px 0" },
  label: { fontSize: 13, color: "var(--dsw-alias-label-primary, #e6edf3)" },
  control: {
    boxSizing: "border-box",
    width: "100%",
    height: 34,
    padding: "0 12px",
    font: "inherit",
    fontSize: 13,
    border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
    borderRadius: 8,
    background: "var(--dsw-alias-bg-layer-3, #161b22)",
    color: "var(--dsw-alias-label-primary, #e6edf3)"
  },
  hint: { margin: 0, fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)", lineHeight: 1.5 },
  footer: { display: "flex", alignItems: "center", gap: 10, paddingTop: 12 },
  btn: { appearance: "none", cursor: "pointer", font: "inherit", fontSize: 13, padding: "5px 14px", borderRadius: 8, border: "1px solid var(--dsw-alias-border-l2, #2a323d)", background: "none", color: "var(--dsw-alias-label-secondary, #9aa7b4)" },
  btnPrimary: { background: "var(--dsw-alias-label-primary, #e6edf3)", color: "var(--dsw-alias-bg-layer-3, #161b22)", borderColor: "transparent" },
  ok: { fontSize: 12, color: "var(--dsw-alias-label-success, #3fb950)" },
  fail: { fontSize: 12, color: "var(--dsw-alias-label-error, #f85149)" }
};
async function call(method, body) {
  return method === "GET" ? loadConfig() : saveConfig(body);
}
function HistoryList() {
  const [items, setItems] = (0, import_react3.useState)(null);
  (0, import_react3.useEffect)(() => {
    let live = true;
    loadHistory(8).then((data) => {
      if (live) setItems(Array.isArray(data?.items) ? data.items : []);
    }).catch(() => {
      if (live) setItems([]);
    });
    return () => {
      live = false;
    };
  }, []);
  if (!items) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: { borderTop: "1px solid var(--dsw-alias-border-l2, #2a323d)", marginTop: 12, paddingTop: 10 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: S.label, children: "\u6700\u8FD1\u4E0A\u62A5" }),
    items.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { style: { ...S.hint, marginTop: 6 }, children: "\u8FD8\u6CA1\u6709\u4E0A\u62A5\u8BB0\u5F55\u3002\u63D0\u4EA4\u53CD\u9988\u6216\u4E0A\u4F20\u65E5\u5FD7\u540E\uFF0C\u8FD9\u91CC\u4F1A\u51FA\u73B0\u65F6\u95F4\u3001\u6807\u9898\u4E0E\u72B6\u6001\u3002" }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { style: { marginTop: 6 }, children: items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: {
      display: "flex",
      gap: 10,
      fontSize: 12,
      padding: "4px 0",
      color: "var(--dsw-alias-label-secondary, #9aa7b4)"
    }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: { opacity: 0.7 }, children: item.day }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: { color: "var(--dsw-alias-label-primary, #e6edf3)" }, children: item.title || item.folder }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: item.kind }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: { fontFamily: "Consolas, monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, children: item.issue?.url ?? item.state })
    ] }, `${item.day}-${item.folder}`)) })
  ] });
}
function DebugConfigCard() {
  const [form, setForm] = (0, import_react3.useState)(EMPTY);
  const [hasToken, setHasToken] = (0, import_react3.useState)(false);
  const [tokenSource, setTokenSource] = (0, import_react3.useState)("none");
  const [token, setToken] = (0, import_react3.useState)("");
  const [warnings, setWarnings] = (0, import_react3.useState)([]);
  const [fromPatch, setFromPatch] = (0, import_react3.useState)([]);
  const [msg, setMsg] = (0, import_react3.useState)("");
  const [okMsg, setOkMsg] = (0, import_react3.useState)(true);
  const [busy, setBusy] = (0, import_react3.useState)(false);
  (0, import_react3.useEffect)(() => {
    let live = true;
    call("GET").then((data) => {
      if (!live || !data) return;
      setForm({
        provider: data.provider || "none",
        repo: data.repo || "",
        branch: data.branch || "main",
        prefix: data.prefix || "debug-log",
        dir: data.dir || "",
        apiBase: data.apiBase || "",
        userName: data.userName || "",
        aiAnalysis: Boolean(data.aiAnalysis)
      });
      setHasToken(Boolean(data.hasToken));
      setTokenSource(data.tokenSource || "none");
      setWarnings(Array.isArray(data.warnings) ? data.warnings : []);
      setFromPatch(Array.isArray(data.fromPatch) ? data.fromPatch : []);
    }).catch((error) => {
      if (live) {
        setMsg(String(error?.message ?? error));
        setOkMsg(false);
      }
    });
    return () => {
      live = false;
    };
  }, []);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  async function save() {
    setBusy(true);
    setMsg("");
    try {
      const payload = {
        debugProvider: form.provider,
        debugRepo: form.repo,
        debugBranch: form.branch,
        debugPathPrefix: form.prefix,
        debugDir: form.dir,
        debugApiBase: form.apiBase,
        debugUserName: form.userName,
        debugAiAnalysis: Boolean(form.aiAnalysis)
      };
      if (token.trim()) payload.debugToken = token.trim();
      const data = await call("POST", payload);
      setHasToken(Boolean(data?.hasToken));
      setTokenSource(data?.tokenSource || "none");
      setWarnings(Array.isArray(data?.warnings) ? data.warnings : []);
      setFromPatch(Array.isArray(data?.fromPatch) ? data.fromPatch : []);
      setToken("");
      const savedTo = data?.tokenSavedTo === "config" ? "\uFF0C\u4EE4\u724C\u5DF2\u4FDD\u5B58\u5230\u672C\u673A config" : "";
      setMsg(form.provider === "none" ? `\u5DF2\u4FDD\u5B58\uFF1A\u53EA\u5B58\u672C\u5730${savedTo}` : `\u5DF2\u4FDD\u5B58\uFF1A${data.repo}@${data.branch}${savedTo}`);
      setOkMsg(true);
    } catch (error) {
      setMsg(String(error?.message ?? error));
      setOkMsg(false);
    } finally {
      setBusy(false);
    }
  }
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("li", { style: S.card, children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("h3", { style: S.title, children: "\u8C03\u8BD5\u65E5\u5FD7\u4E0E\u53CD\u9988" }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { style: S.desc, children: "\u4F1A\u8BDD\u5934\u300C\u53CD\u9988\u95EE\u9898\u300D\u6309\u94AE\u4E0E\u300C\u8C03\u8BD5\u5DE5\u4F5C\u53F0\u300D\u5171\u7528\u8FD9\u5957\u8BBE\u7F6E\uFF1A\u628A\u8BE5\u4F1A\u8BDD\u7684\u65E5\u5FD7\u3001\u8C03\u7528\u94FE\u3001\u622A\u56FE\u63A8\u5230\u8FD9\u91CC\u7684\u4ED3\u5E93\uFF1B\u4E0D\u586B\u4ED3\u5E93\u5C31\u53EA\u5B58\u672C\u5730\u3002" }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: S.field, children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: S.label, children: "\u4ED3\u5E93\u7C7B\u578B" }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("select", { style: S.control, value: form.provider, onChange: set("provider"), children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("option", { value: "none", children: "\u4EC5\u672C\u5730\uFF08\u4E0D\u4E0A\u4F20\uFF09" }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("option", { value: "github", children: "GitHub" }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("option", { value: "gitee", children: "Gitee" })
      ] })
    ] }),
    form.provider !== "none" && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_jsx_runtime3.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: S.field, children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: S.label, children: "\u4ED3\u5E93\uFF08owner/repo\uFF09" }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("input", { style: S.control, value: form.repo, placeholder: "your-org/debug-logs", onChange: set("repo") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: S.field, children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: S.label, children: "\u5206\u652F" }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("input", { style: S.control, value: form.branch, placeholder: "main", onChange: set("branch") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: S.field, children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: S.label, children: "\u76EE\u5F55\u524D\u7F00" }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("input", { style: S.control, value: form.prefix, placeholder: "debug-log", onChange: set("prefix") })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: S.field, children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: S.label, children: "\u8BBF\u95EE\u4EE4\u724C" }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
          "input",
          {
            style: S.control,
            type: "password",
            value: token,
            onChange: (event) => setToken(event.target.value),
            placeholder: hasToken ? "\u5DF2\u914D\u7F6E\uFF08\u7559\u7A7A\u4E0D\u6539\uFF09" : "\u4ED3\u5E93\u5199\u6743\u9650 token"
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { style: S.hint, children: tokenSource === "patch" ? "\u5F53\u524D\u6765\u81EA dsh \u7684 cordis.patch.yml\uFF08\u672C\u63D2\u4EF6\u90A3\u4E00\u884C\u7684 debugToken\uFF09\uFF1B\u5728\u8FD9\u91CC\u586B\u4E00\u6B21\u4F1A\u8986\u76D6\u5B83\u3002" : tokenSource === "env" ? "\u5F53\u524D\u7531\u73AF\u5883\u53D8\u91CF DSH_DEBUG_LOG_TOKEN \u63D0\u4F9B\uFF1B\u5728\u8FD9\u91CC\u586B\u4E00\u6B21\u4F1A\u8986\u76D6\u5B83\u3002" : tokenSource === "file" ? "\u5DF2\u4FDD\u5B58\u5728\u672C\u673A config.json\uFF080600\uFF09\uFF0C\u63A5\u53E3\u4E0D\u56DE\u663E\u660E\u6587\u3002" : "\u8FD8\u6CA1\u914D\u7F6E\u4EE4\u724C\uFF1B\u4FDD\u5B58\u540E\u5199\u5165\u672C\u673A config.json\uFF080600\uFF09\uFF0C\u4E0D\u4F1A\u8FDB DSH \u51ED\u636E\u57DF\u3002" })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: S.field, children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: S.label, children: "\u63D0\u4EA4\u4EBA\u6807\u8BC6" }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("input", { style: S.control, value: form.userName, placeholder: "\u7559\u7A7A\u81EA\u52A8\u7528\u672C\u673A\u516C\u7F51 IP", onChange: set("userName") }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { style: S.hint, children: "issue \u6B63\u6587\u91CC\u7684\u300C\u63D0\u51FA\u4EBA\u300D\u7528\u8FD9\u4E2A\u503C\uFF1B\u7559\u7A7A\u65F6\u81EA\u52A8\u53D6\u516C\u7F51 IP\uFF08\u62FF\u4E0D\u5230\u5C31\u7528\u5C40\u57DF\u7F51 IP\uFF09\uFF0C\u4FBF\u4E8E\u533A\u5206\u662F\u8C01\u63D0\u7684\u3002" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: S.field, children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: S.label, children: "\u672C\u5730\u76EE\u5F55" }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("input", { style: S.control, value: form.dir, placeholder: "$DSH_HOME", onChange: set("dir") }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { style: S.hint, children: "\u65E5\u5FD7\u6309 <\u65E5\u671F>/<\u4F1A\u8BDD\u540D\u79F0_session_id>/ \u5B58\u5230\u8FD9\u91CC\u3002" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: S.field, children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("label", { style: { display: "flex", gap: 8, alignItems: "center", fontSize: 13 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
          "input",
          {
            type: "checkbox",
            checked: Boolean(form.aiAnalysis),
            onChange: (event) => setForm((prev) => ({ ...prev, aiAnalysis: event.target.checked }))
          }
        ),
        "AI \u5206\u6790\uFF08\u9ED8\u8BA4\u5173\u95ED\uFF09"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { style: S.hint, children: "\u5F00\u542F\u540E\uFF0C\u63D0\u4EA4\u53CD\u9988\u4F1A\u5F02\u6B65\u8C03\u7528 DSH \u4F1A\u8BDD\u540C\u4E00\u9ED8\u8BA4\u6A21\u578B\uFF0C\u751F\u6210\u300C\u73B0\u8C61 / \u53EF\u80FD\u539F\u56E0 / \u8BC1\u636E / \u5EFA\u8BAE\u6392\u67E5\u300D\uFF0C\u4E0A\u4F20\u4E3A analysis.md \u5E76\u56DE\u5230 issue \u91CC\u8BC4\u8BBA\u3002\u4E5F\u53EF\u4EE5\u53EA\u4E0A\u8C03\u7528\u94FE tool-chain.md\uFF0C\u4E0D\u5F00 AI\u3002" })
    ] }),
    warnings.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: {
      margin: "10px 0 0",
      padding: "8px 10px",
      borderRadius: 8,
      fontSize: 12,
      lineHeight: 1.6,
      border: "1px solid rgba(210,153,34,.5)",
      background: "rgba(210,153,34,.12)",
      color: "var(--dsw-alias-label-primary, #e6edf3)"
    }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { children: "\u914D\u7F6E\u4E0D\u5B8C\u6574\uFF08\u4E0D\u5F71\u54CD\u63D2\u4EF6\u8FD0\u884C\uFF0C\u53EA\u5F71\u54CD\u4E0A\u4F20\uFF09\uFF1A" }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("ul", { style: { margin: "4px 0 0 18px", padding: 0 }, children: warnings.map((warning) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("li", { children: warning }, warning)) }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { style: { margin: "4px 0 0", opacity: 0.8 }, children: "\u5206\u53D1\u9ED8\u8BA4\u503C\u5199\u5728 dsh \u7684 cordis.patch.yml\uFF08\u672C\u63D2\u4EF6\u90A3\u4E00\u884C\u7684 config\uFF09\uFF1B\u8FD9\u91CC\u7684\u6539\u52A8\u53EA\u8986\u76D6\u672C\u673A\u3002" })
    ] }),
    fromPatch.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("p", { style: { ...S.hint, marginTop: 8 }, children: [
      "\u4EE5\u4E0B\u9879\u5F53\u524D\u6765\u81EA cordis.patch.yml\uFF08\u672C\u673A\u672A\u8986\u76D6\uFF09\uFF1A",
      fromPatch.join("\u3001")
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: S.footer, children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("button", { type: "button", style: { ...S.btn, ...S.btnPrimary, opacity: busy ? 0.5 : 1 }, disabled: busy, onClick: save, children: busy ? "\u4FDD\u5B58\u4E2D\u2026" : "\u4FDD\u5B58" }),
      msg && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { style: okMsg ? S.ok : S.fail, children: msg })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(HistoryList, {})
  ] });
}

// client/config-entry.jsx
var import_jsx_runtime4 = require("react/jsx-runtime");
var HINT2 = { fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)", margin: 0 };
function DebugConfigEntry({ view } = {}) {
  if (view === "summary") {
    return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { style: HINT2, children: "\u4F1A\u8BDD\u8C03\u8BD5\u65E5\u5FD7\u4E0E\u95EE\u9898\u53CD\u9988\uFF1A\u4ED3\u5E93\u3001\u5206\u652F\u3001\u524D\u7F00\u3001\u4EE4\u724C\u4E0E AI \u5F00\u5173\uFF08\u9ED8\u8BA4\u503C\u6765\u81EA cordis.patch.yml\uFF09" });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("ul", { style: { listStyle: "none", padding: 0, margin: 0 }, children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(DebugConfigCard, {}) });
}

// client/jobs-indicator.jsx
var import_react4 = require("react");
var import_jsx_runtime5 = require("react/jsx-runtime");
var SIZE = 18;
var STROKE = 2.4;
var RADIUS = (SIZE - STROKE) / 2;
var CIRCUMFERENCE = 2 * Math.PI * RADIUS;
var HINT3 = { fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)", margin: 0, lineHeight: 1.5 };
function Ring({ progress, tone }) {
  const offset = CIRCUMFERENCE * (1 - Math.min(100, Math.max(0, progress)) / 100);
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
    "svg",
    {
      width: SIZE,
      height: SIZE,
      viewBox: `0 0 ${SIZE} ${SIZE}`,
      style: { transform: "rotate(-90deg)", display: "block" },
      "aria-hidden": "true",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "circle",
          {
            cx: SIZE / 2,
            cy: SIZE / 2,
            r: RADIUS,
            fill: "none",
            strokeWidth: STROKE,
            stroke: "var(--dsw-alias-border-l2, #2a323d)"
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "circle",
          {
            cx: SIZE / 2,
            cy: SIZE / 2,
            r: RADIUS,
            fill: "none",
            strokeWidth: STROKE,
            stroke: tone,
            strokeLinecap: "round",
            strokeDasharray: CIRCUMFERENCE,
            strokeDashoffset: offset,
            style: { transition: "stroke-dashoffset .45s ease" }
          }
        )
      ]
    }
  );
}
function JobsIndicator() {
  const [jobs2, setJobs] = (0, import_react4.useState)(() => list());
  const [open, setOpen] = (0, import_react4.useState)(false);
  (0, import_react4.useEffect)(() => subscribe(setJobs), []);
  if (!jobs2.length) return null;
  const active = jobs2.filter((job) => job.state === "running");
  const failed = jobs2.find((job) => job.state === "failed");
  const done = jobs2.find((job) => job.state === "done");
  const current = active[0] ?? failed ?? done;
  const tone = current.state === "failed" ? "var(--dsw-alias-label-error, #f85149)" : current.state === "done" ? "var(--dsw-alias-label-success, #3fb950)" : "var(--dsw-alias-label-primary, #e6edf3)";
  const label = active.length ? `${current.label} ${Math.round(current.progress)}%` : failed ? "\u63D0\u4EA4\u5931\u8D25" : "\u5DF2\u5B8C\u6210";
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { style: { position: "relative", display: "inline-flex" }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
      "button",
      {
        type: "button",
        title: label,
        onClick: () => setOpen((value) => !value),
        style: {
          appearance: "none",
          cursor: "pointer",
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: "3px 8px",
          borderRadius: 999,
          background: "none",
          border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
          color: "var(--dsw-alias-label-secondary, #9aa7b4)",
          font: "inherit",
          fontSize: 12
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Ring, { progress: current.progress, tone }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: label })
        ]
      }
    ),
    open && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style: {
      position: "absolute",
      right: 0,
      top: "calc(100% + 8px)",
      zIndex: 40,
      minWidth: 280,
      maxWidth: 420,
      padding: 12,
      borderRadius: 12,
      border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
      background: "var(--dsw-alias-bg-layer-1, #0d1117)",
      boxShadow: "0 10px 30px rgba(0,0,0,.35)",
      color: "var(--dsw-alias-label-primary, #e6edf3)",
      display: "grid",
      gap: 8
    }, children: jobs2.map((job) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { style: { display: "grid", gap: 4 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 8, fontSize: 12 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Ring, { progress: job.progress, tone: job.state === "failed" ? "var(--dsw-alias-label-error, #f85149)" : job.state === "done" ? "var(--dsw-alias-label-success, #3fb950)" : "var(--dsw-alias-label-primary, #e6edf3)" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("strong", { children: job.label }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { style: { flex: 1 } }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { style: HINT3, children: job.state === "running" ? `${Math.round(job.progress)}%` : job.state === "done" ? "\u5B8C\u6210" : "\u5931\u8D25" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "button",
          {
            type: "button",
            title: "\u79FB\u9664",
            onClick: () => dismiss(job.id),
            style: { appearance: "none", background: "none", border: "none", cursor: "pointer", color: "inherit", opacity: 0.6 },
            children: "\u2715"
          }
        )
      ] }),
      job.state === "done" && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { style: HINT3, children: job.text }),
      job.state === "done" && job.result?.issue?.url && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("a", { href: job.result.issue.url, target: "_blank", rel: "noreferrer", style: { fontSize: 12 }, children: "\u6253\u5F00 issue" }),
      job.state === "failed" && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { style: { ...HINT3, color: "var(--dsw-alias-label-error, #f85149)" }, children: job.error }),
      job.state === "running" && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { style: HINT3, children: "\u540E\u53F0\u5904\u7406\u4E2D\uFF0C\u53EF\u4EE5\u7EE7\u7EED\u7528\u4F1A\u8BDD\uFF0C\u5B8C\u6210\u540E\u8FD9\u91CC\u4F1A\u63D0\u793A\u3002" })
    ] }, job.id)) })
  ] });
}

// client/upload-log.jsx
var import_react5 = require("react");
var import_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
var import_jsx_runtime6 = require("react/jsx-runtime");
function UploadLogButton({ sessionId }) {
  const [note, setNote] = (0, import_react5.useState)("");
  if (!sessionId) return null;
  function run() {
    setNote("\u540E\u53F0\u5904\u7406\u4E2D\u2026");
    startJob({
      label: "\u4E0A\u4F20\u65E5\u5FD7",
      run: () => uploadSessionLog(sessionId),
      successText: (data) => {
        const state = data?.cloud?.state;
        if (state === "uploaded") {
          const count = data?.artifacts?.count;
          return count ? `\u5DF2\u4E0A\u4F20\uFF08\u542B ${count} \u4E2A\u5236\u54C1\uFF09` : "\u5DF2\u4E0A\u4F20";
        }
        return `\u5DF2\u5B58\u672C\u5730\uFF1A${data?.cloud?.message ?? "\u672A\u914D\u7F6E\u4ED3\u5E93"}`;
      }
    });
    setTimeout(() => setNote(""), 2500);
  }
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
    import_dsh_client_ui_primitives.Button,
    {
      className: "dsh-debug-log-upload",
      type: "button",
      variant: "ghost",
      size: "sm",
      style: { fontSize: 12 },
      title: "\u628A\u672C\u4F1A\u8BDD\u65E5\u5FD7\u5B58\u5230\u672C\u5730\u5E76\u4E0A\u4F20\u5230\u914D\u7F6E\u7684 Git \u4ED3\u5E93",
      onClick: run,
      children: note || "\u4E0A\u4F20\u65E5\u5FD7"
    }
  );
}

// client/workbench.jsx
var import_react6 = require("react");
var import_jsx_runtime7 = require("react/jsx-runtime");
var CARD3 = {
  border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
  borderRadius: 12,
  padding: 16,
  margin: "8px 0",
  color: "var(--dsw-alias-label-primary, #e6edf3)",
  fontSize: 13,
  lineHeight: 1.6
};
var HINT4 = { fontSize: 12, color: "var(--dsw-alias-label-tertiary, #9aa7b4)", margin: 0 };
var BTN3 = {
  appearance: "none",
  cursor: "pointer",
  font: "inherit",
  fontSize: 12,
  padding: "4px 12px",
  borderRadius: 8,
  border: "1px solid var(--dsw-alias-border-l2, #2a323d)",
  background: "none",
  color: "var(--dsw-alias-label-primary, #e6edf3)"
};
var BTN_ON = { ...BTN3, background: "var(--dsw-alias-label-primary, #e6edf3)", color: "var(--dsw-alias-bg-layer-3, #161b22)" };
function Stat({ label, value, tone }) {
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { style: { minWidth: 96 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { style: { fontSize: 22, fontWeight: 600, color: tone || "inherit" }, children: value }),
    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { style: HINT4, children: label })
  ] });
}
function Report({ sessionId }) {
  const [data, setData] = (0, import_react6.useState)(null);
  const [error, setError] = (0, import_react6.useState)("");
  const [busy, setBusy] = (0, import_react6.useState)(false);
  const [copied, setCopied] = (0, import_react6.useState)(false);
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
  (0, import_react6.useEffect)(() => {
    void load();
  }, [sessionId]);
  if (!sessionId) return /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { style: HINT4, children: "\u6CA1\u6709\u4F1A\u8BDD id\uFF0C\u65E0\u6CD5\u751F\u6210\u62A5\u544A\u3002" });
  const stats = data?.chain?.stats;
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { style: { display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", style: BTN_ON, disabled: busy, onClick: load, children: busy ? "\u751F\u6210\u4E2D\u2026" : "\u751F\u6210 / \u5237\u65B0\u62A5\u544A" }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", style: BTN3, disabled: !data, onClick: async () => {
        await navigator.clipboard?.writeText(data?.chain?.markdown ?? "");
        setCopied(true);
        setTimeout(() => setCopied(false), 2e3);
      }, children: copied ? "\u5DF2\u590D\u5236" : "\u590D\u5236\u8C03\u7528\u94FE markdown" }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { style: { flex: 1 } }),
      data?.extras?.ppt ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { style: HINT4, children: "\u5DF2\u7ED3\u5408 PPT \u63D2\u4EF6" }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { style: HINT4, children: "\u672A\u68C0\u6D4B\u5230 PPT \u63D2\u4EF6" })
    ] }),
    error && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { style: { ...HINT4, color: "var(--dsw-alias-label-error, #f85149)" }, children: error }),
    stats && /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { style: { display: "flex", gap: 20, flexWrap: "wrap", marginBottom: 10 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Stat, { label: "\u5DE5\u5177\u8C03\u7528", value: stats.total }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Stat, { label: "\u6210\u529F", value: stats.ok }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Stat, { label: "\u5931\u8D25", value: stats.fail, tone: stats.fail ? "var(--dsw-alias-label-error, #f85149)" : void 0 }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Stat, { label: "\u6D89\u53CA\u5DE5\u5177", value: stats.tools }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Stat, { label: "\u4E8B\u4EF6", value: data.events })
      ] }),
      stats.byTool?.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { style: { ...HINT4, margin: "8px 0 4px" }, children: "\u6309\u5DE5\u5177" }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" }, children: stats.byTool.slice(0, 12).map((tool) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { style: {
          ...BTN3,
          cursor: "default",
          display: "inline-block",
          color: tool.fail ? "var(--dsw-alias-label-error, #f85149)" : "var(--dsw-alias-label-primary, #e6edf3)"
        }, children: [
          tool.name,
          " \xD7",
          tool.count,
          tool.fail ? ` \xB7 \u5931\u8D25 ${tool.fail}` : ""
        ] }, tool.name)) })
      ] }),
      data.failures?.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { style: { ...HINT4, margin: "12px 0 4px" }, children: [
          "\u5931\u8D25\u8C03\u7528\uFF08\u6700\u8FD1 ",
          data.failures.length,
          " \u6761\uFF09"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { style: { maxHeight: 180, overflow: "auto", fontFamily: "Consolas, monospace", fontSize: 12 }, children: data.failures.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { style: { padding: "2px 0" }, children: [
          row.time ? new Date(row.time).toLocaleTimeString("zh-CN", { hour12: false }) : "--:--:--",
          " \xB7 ",
          row.tool,
          " \u2192 ",
          row.result || "\uFF08\u65E0\u8FD4\u56DE\uFF09"
        ] }, index)) })
      ] }),
      data.timeline && /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { style: { ...HINT4, margin: "12px 0 4px" }, children: "\u6539\u7A3F\u65F6\u95F4\u7EBF\uFF08\u6765\u81EA PPT \u63D2\u4EF6\uFF09" }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("pre", { style: {
          margin: 0,
          padding: 10,
          borderRadius: 8,
          background: "var(--dsw-alias-bg-layer-2, #0d1117)",
          maxHeight: 220,
          overflow: "auto",
          fontSize: 12,
          whiteSpace: "pre-wrap"
        }, children: data.timeline })
      ] }),
      data.deliveries?.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { style: { ...HINT4, margin: "12px 0 4px" }, children: "\u6700\u8FD1\u4EA4\u4ED8\uFF08\u6765\u81EA PPT \u63D2\u4EF6\uFF09" }),
        data.deliveries.slice(0, 6).map((item) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { style: { ...HINT4, padding: "2px 0" }, children: [
          new Date(item.at).toLocaleString("zh-CN", { hour12: false }),
          " \xB7 ",
          item.project,
          " \xB7 ",
          item.deck,
          "\uFF08",
          item.pageCount,
          " \u9875\uFF09"
        ] }, `${item.at}-${item.deck}`))
      ] })
    ] })
  ] });
}
function History() {
  const [items, setItems] = (0, import_react6.useState)(null);
  const [error, setError] = (0, import_react6.useState)("");
  (0, import_react6.useEffect)(() => {
    loadHistory(20).then((data) => setItems(Array.isArray(data?.items) ? data.items : [])).catch((e) => setError(String(e?.message ?? e)));
  }, []);
  if (error) return /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { style: { ...HINT4, color: "var(--dsw-alias-label-error, #f85149)" }, children: error });
  if (!items) return /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { style: HINT4, children: "\u8BFB\u53D6\u4E2D\u2026" });
  if (!items.length) return /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { style: HINT4, children: "\u8FD8\u6CA1\u6709\u4E0A\u62A5\u8BB0\u5F55\u3002\u63D0\u4EA4\u4E00\u6B21\u53CD\u9988\u6216\u4E0A\u4F20\u4E00\u6B21\u65E5\u5FD7\u540E\uFF0C\u8FD9\u91CC\u4F1A\u51FA\u73B0\u8BB0\u5F55\u4E0E\u672C\u5730\u76EE\u5F55\u3002" });
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { style: { display: "grid", gap: 6 }, children: items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { style: { borderTop: "1px solid var(--dsw-alias-border-l2, #2a323d)", paddingTop: 6 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { style: { display: "flex", gap: 10, alignItems: "baseline" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { style: HINT4, children: item.day }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { style: { fontWeight: 600 }, children: item.title || item.folder }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { style: HINT4, children: item.kind }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { style: { flex: 1 } }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { style: HINT4, children: item.issue?.url ? "issue" : item.state })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { style: HINT4, children: item.description }),
    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { style: { ...HINT4, fontFamily: "Consolas, monospace", wordBreak: "break-all" }, children: item.issue?.url || item.dir })
  ] }, `${item.day}-${item.folder}`)) });
}
function DebugWorkbench({ sessionId }) {
  const [tab, setTab] = (0, import_react6.useState)("report");
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { style: CARD3, children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { style: { display: "flex", gap: 8, marginBottom: 10 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", style: tab === "report" ? BTN_ON : BTN3, onClick: () => setTab("report"), children: "\u62A5\u544A" }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", style: tab === "config" ? BTN_ON : BTN3, onClick: () => setTab("config"), children: "\u914D\u7F6E" }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", style: tab === "history" ? BTN_ON : BTN3, onClick: () => setTab("history"), children: "\u5386\u53F2" })
    ] }),
    tab === "report" && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Report, { sessionId }),
    tab === "config" && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("ul", { style: { listStyle: "none", padding: 0, margin: 0 }, children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(DebugConfigCard, {}) }),
    tab === "history" && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(History, {})
  ] });
}

// client/index.jsx
var inject = ["slots"];
function apply2(ctx) {
  const safe = (label, run) => {
    try {
      run();
    } catch (error) {
      console.warn(`[dsh-debug-log] ${label} \u521D\u59CB\u5316\u5931\u8D25\uFF1A`, error);
    }
  };
  safe("\u53CD\u9988\u6309\u94AE", () => apply(ctx));
  safe("\u4E0A\u4F20\u65E5\u5FD7\u6309\u94AE", () => {
    ctx.effect(() => ctx.slots.inject("conversation.session.header.utilities", () => ctx.slots.register({
      name: "conversation.session.header.utilities",
      id: "dsh-debug-log/upload",
      order: 11,
      inject: (sessionId) => ({ sessionId })
    }, UploadLogButton)), "debug-log: upload button");
  });
  safe("\u540E\u53F0\u4EFB\u52A1\u8FDB\u5EA6\u73AF", () => {
    ctx.effect(() => ctx.slots.inject("conversation.session.header.utilities", () => ctx.slots.register({
      name: "conversation.session.header.utilities",
      id: "dsh-debug-log/jobs",
      order: 13
    }, JobsIndicator)), "debug-log: jobs indicator");
  });
  safe("\u8C03\u8BD5\u5DE5\u4F5C\u53F0", () => {
    ctx.effect(() => ctx.slots.inject("conversation.view", () => ctx.slots.register({
      name: "conversation.view",
      id: "dsh-debug-log/workbench",
      order: 40,
      label: () => "\u8C03\u8BD5\u5DE5\u4F5C\u53F0",
      inject: (sessionId) => ({ sessionId })
    }, DebugWorkbench)), "debug-log: workbench view");
  });
  safe("\u63D2\u4EF6\u9875\u914D\u7F6E", () => {
    ctx.effect(() => ctx.slots.inject("plugins.row.config", () => ctx.slots.register({
      name: "plugins.row.config",
      key: "@cmjt/dsh-debug-log#debug-log"
    }, DebugConfigEntry)), "debug-log: row config");
    ctx.effect(() => ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
      name: "plugins.bundle.config",
      key: "@cmjt/dsh-debug-log"
    }, DebugConfigEntry)), "debug-log: bundle config");
  });
}

    return module.exports;
  }
});
