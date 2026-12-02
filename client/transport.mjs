export function hostFetch(url, options) {
  const transport = globalThis.__DSH_TRANSPORT__;
  return transport?.fetch ? transport.fetch(url, options) : globalThis.fetch(url, options);
}

async function jsonOf(response) {
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error) throw new Error(data?.error || `请求失败（${response.status}）`);
  return data;
}

export function loadConfig(signal) {
  return hostFetch("api/debug-log-config", { signal }).then(jsonOf);
}

export function saveConfig(patch, signal) {
  return hostFetch("api/debug-log-config", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
    signal,
  }).then(jsonOf);
}

export function uploadSessionLog(sessionId, signal) {
  // 兼容旧路由名（宿主里由 registerDebugUpload 提供）
  return hostFetch("api/ppt-debug-upload", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId }),
    signal,
  }).then(jsonOf);
}

export function takeScreen(sessionId, options = {}, signal) {  return hostFetch("api/debug-log-shot", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId, ...options }),
    signal,
  }).then(jsonOf);
}

export function submitIssue(body, signal) {
  return hostFetch("api/debug-log-issue", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  }).then(jsonOf);
}

export function loadReport(sessionId, signal) {
  return hostFetch(`api/debug-log-report?${new URLSearchParams({ sessionId })}`, { signal }).then(jsonOf);
}

/**
 * 直接用浏览器这条链路导出会话日志 ZIP（和三点菜单「下载 session 日志」同一接口，
 * 带登录态），供反馈提交时附上原生包。太大或失败就返回 null，交给宿主兜底。
 */
export async function exportNativeLog(sessionId, { maxBytes = 64 * 1024 * 1024 } = {}) {
  if (!sessionId) return null;
  const response = await fetch(`api/session.export?${new URLSearchParams({ sessionId, includeDescendants: "true" })}`);
  if (!response.ok) throw new Error(`导出会话日志失败（${response.status}）`);
  const blob = await response.blob();
  if (!blob.size || blob.size > maxBytes) return null;
  const buffer = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < buffer.length; index += chunk) {
    binary += String.fromCharCode(...buffer.subarray(index, index + chunk));
  }
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/iu);
  return {
    name: match ? decodeURIComponent(match[1]) : `dsh-session-${sessionId}.zip`,
    data: btoa(binary),
  };
}

export function loadHistory(limit = 20, signal) {
  return hostFetch(`api/debug-log-history?${new URLSearchParams({ limit: String(limit) })}`, { signal }).then(jsonOf);
}
