/**
 * 仓库 token 的存放：优先 DSH 凭据域（.credentials.yaml 的 refs），config.json 只留引用名。
 *
 * 优先级：行配置/config.json（由 settings.mjs 处理） > 环境变量 DSH_DEBUG_LOG_TOKEN > 凭据域 ref。
 * 兼容旧名：PPT_DEBUG_GIT_TOKEN（只读，写一律写新名）。
 */
export const TOKEN_REF = "DSH_DEBUG_LOG_TOKEN";
export const LEGACY_TOKEN_REF = "PPT_DEBUG_GIT_TOKEN";
export const TOKEN_ENV = "DSH_DEBUG_LOG_TOKEN";
export const LEGACY_TOKEN_ENV = "PPT_DEBUG_GIT_TOKEN";

/**
 * 凭据引用名的品牌化：`credentialRef` 只是给字符串打标，provider 实际按名字查。
 * 宿主没提供 @deepseek-ai/dsh-credentials 时退化为原字符串，避免整个模块加载失败。
 */
let refFactory = null;
async function toRef(name) {
  if (!refFactory) {
    try {
      const mod = await import("@deepseek-ai/dsh-credentials");
      refFactory = typeof mod.credentialRef === "function" ? mod.credentialRef : (value) => value;
    } catch {
      refFactory = (value) => value;
    }
  }
  return refFactory(name);
}

function store(ctx) {
  const service = ctx?.get?.("credentials");
  return service && typeof service.resolve === "function" && typeof service.set === "function" ? service : null;
}

export function credentialsAvailable(ctx) {
  return Boolean(store(ctx));
}

/** 读凭据域里的值（新名优先，回退旧名 PPT_DEBUG_GIT_TOKEN）；没有就返回空串。 */
export async function readGitToken({ ctx, ref = TOKEN_REF } = {}) {
  const service = store(ctx);
  if (!service) return "";
  for (const name of [ref, LEGACY_TOKEN_REF]) {
    try {
      const resolved = await service.resolve(await toRef(name));
      if (typeof resolved?.value === "string" && resolved.value.trim()) return resolved.value;
    } catch { /* 试下一个名字 */ }
  }
  return "";
}

/** 写入凭据域；失败返回 false。 */
export async function saveGitToken({ ctx, token, ref = TOKEN_REF }) {
  const service = store(ctx);
  const value = String(token ?? "").trim();
  if (!service || !value) return false;
  try {
    await service.set(await toRef(ref), value);
    return true;
  } catch {
    return false;
  }
}

/** 清掉凭据域里的 token。 */
export async function clearGitToken({ ctx, ref = TOKEN_REF }) {
  const service = store(ctx);
  if (!service || typeof service.unset !== "function") return false;
  try {
    await service.unset(await toRef(ref));
    return true;
  } catch {
    return false;
  }
}

/**
 * 解析最终生效的 token。
 * @param {object} args
 * @param {object} [args.stored] 已读取的 config.json 内容（旧明文在 debugToken 字段）
 * @returns {Promise<{token:string, source:'credentials'|'env'|'config'|'none', legacy:string}>}
 */
export async function resolveGitToken({ ctx, stored = {}, env = process.env, ref = TOKEN_REF }) {
  const legacy = String(stored.debugToken ?? "").trim();
  const fromCredentials = await readGitToken({ ctx, ref });
  // 凭据域有值就以它为准；legacy 仍回传，让调用方清掉 config.json 里的残留明文。
  if (fromCredentials) return { token: fromCredentials, source: "credentials", legacy };

  const fromEnv = String(env.DSH_DEBUG_LOG_TOKEN ?? env.PPT_DEBUG_GIT_TOKEN ?? "").trim();
  if (fromEnv) return { token: fromEnv, source: "env", legacy: "" };

  if (legacy) {
    const saved = await saveGitToken({ ctx, token: legacy, ref });
    return { token: legacy, source: saved ? "credentials" : "config", legacy };
  }

  return { token: "", source: "none", legacy: "" };
}

/** 给设置界面看的形态：只说有没有、从哪来，绝不返回值。 */
export async function describeGitToken({ ctx, stored = {}, env = process.env, ref = TOKEN_REF }) {
  const fromCredentials = await readGitToken({ ctx, ref });
  const fromEnv = String(env.DSH_DEBUG_LOG_TOKEN ?? env.PPT_DEBUG_GIT_TOKEN ?? "").trim();
  const legacy = String(stored.debugToken ?? "").trim();
  return {
    ref,
    credentialsAvailable: credentialsAvailable(ctx),
    hasToken: Boolean(fromCredentials || fromEnv || legacy),
    tokenSource: fromCredentials ? "credentials" : fromEnv ? "env" : legacy ? "config" : "none",
    tokenFromEnv: !fromCredentials && Boolean(fromEnv),
    tokenFromConfig: !fromCredentials && !fromEnv && Boolean(legacy),
  };
}
