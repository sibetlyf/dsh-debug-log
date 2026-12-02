/**
 * 复用 DSH 自己的「下载 session 日志」（三点菜单里那个）：
 * 宿主已经注册了 `/api/session.export` 路由，这里通过 connection 的共享 Fetch 处理器
 * 在进程内直接取回同一个 ZIP——内容、命名（dsh-session-<id>.zip）都与手动下载一致。
 */
export function sessionLogZipName(sessionId) {
  return `dsh-session-${String(sessionId ?? "").replace(/[^A-Za-z0-9_-]/gu, "_")}.zip`;
}

function nameFromHeaders(response, sessionId) {
  const disposition = response?.headers?.get?.("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/iu.exec(disposition);
  return match?.[1] || sessionLogZipName(sessionId);
}

/**
 * @param {object} args
 * @param {object} args.ctx host 上下文（用其中 connection 的共享 Fetch 处理器）
 * @param {string} args.sessionId
 * @param {Function} [args.fetchHandler] 可注入：{ fetch(request) => Promise<Response> }
 * @param {number} [args.maxBytes] 上限，超过视为异常（默认 512MB）
 * @returns {Promise<{name:string, bytes:Buffer, sessionId:string}|null>}
 */
export async function exportSessionLogZip({ ctx, sessionId, fetchHandler = null, maxBytes = 512 * 1024 * 1024, signal } = {}) {
  if (!sessionId) return null;
  const handler = fetchHandler
    ?? (typeof ctx?.connection?.createSharedFetchHandler === "function"
      ? ctx.connection.createSharedFetchHandler("/api")
      : null);
  if (!handler?.fetch) return null;

  const url = `http://localhost/api/session.export?sessionId=${encodeURIComponent(sessionId)}&includeDescendants=true`;
  let response;
  try {
    response = await handler.fetch(new Request(url, { method: "GET", ...(signal ? { signal } : {}) }));
  } catch {
    return null;
  }
  if (!response?.ok) return null;

  let bytes;
  try {
    bytes = Buffer.from(await response.arrayBuffer());
  } catch {
    return null;
  }
  // 只接受真正的 ZIP（PK\x03\x04），避免把错误页当附件传上去。
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return null;
  if (bytes.length > maxBytes) return null;

  return { name: nameFromHeaders(response, sessionId), bytes, sessionId };
}
