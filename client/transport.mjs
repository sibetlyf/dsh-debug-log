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

export function takeScreen(sessionId, options = {}, signal) {
  return hostFetch("api/debug-log-shot", {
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

export function loadHistory(limit = 20, signal) {
  return hostFetch(`api/debug-log-history?${new URLSearchParams({ limit: String(limit) })}`, { signal }).then(jsonOf);
}
