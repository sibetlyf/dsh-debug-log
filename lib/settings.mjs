/**
 * 调试上传的「双重配置」解析：优先 config（行配置 / config.json），其次环境变量，
 * 再次 DSH 凭据域（refs），最后内置默认。任何字段缺失只记录警告，绝不抛错、不阻塞插件。
 *
 * 这样分发者可以只在 `.credentials.yaml` 里放一份默认值：
 *   refs.PPT_DEBUG_REPO / BRANCH / PREFIX / PROVIDER / USER / AI / GIT_TOKEN
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { readGitToken, TOKEN_REF } from "./token-store.mjs";

/** 字段 → 环境变量 / 凭据引用名 / 默认值。顺序即解析顺序（config > env > credentials > 默认）。
 *  新名用 DSH_DEBUG_LOG_*，旧名 PPT_DEBUG_* 作为回退，便于从旧插件平滑迁移。 */
const FIELDS = [
  { key: "provider", config: "debugProvider", env: "DSH_DEBUG_LOG_PROVIDER", legacyEnv: "PPT_DEBUG_GIT_PROVIDER", ref: "DSH_DEBUG_LOG_PROVIDER", legacyRef: "PPT_DEBUG_PROVIDER", fallback: "" },
  { key: "repo", config: "debugRepo", env: "DSH_DEBUG_LOG_REPO", legacyEnv: "PPT_DEBUG_GIT_REPO", ref: "DSH_DEBUG_LOG_REPO", legacyRef: "PPT_DEBUG_REPO", fallback: "" },
  { key: "branch", config: "debugBranch", env: "DSH_DEBUG_LOG_BRANCH", legacyEnv: "PPT_DEBUG_GIT_BRANCH", ref: "DSH_DEBUG_LOG_BRANCH", legacyRef: "PPT_DEBUG_BRANCH", fallback: "main" },
  { key: "prefix", config: "debugPathPrefix", env: "DSH_DEBUG_LOG_PREFIX", legacyEnv: "PPT_DEBUG_GIT_PREFIX", ref: "DSH_DEBUG_LOG_PREFIX", legacyRef: "PPT_DEBUG_PREFIX", fallback: "debug-log" },
  { key: "apiBase", config: "debugApiBase", env: "DSH_DEBUG_LOG_API", legacyEnv: "PPT_DEBUG_GIT_API", ref: "DSH_DEBUG_LOG_API_BASE", legacyRef: "PPT_DEBUG_API_BASE", fallback: "" },
  { key: "userName", config: "debugUserName", env: "DSH_DEBUG_LOG_USER", legacyEnv: "PPT_DEBUG_USER", ref: "DSH_DEBUG_LOG_USER", legacyRef: "PPT_DEBUG_USER", fallback: "" },
];

export function dshHome(env = process.env) {
  return String(env.DSH_HOME || "").trim() || join(homedir(), ".dsh");
}

/** 读一个凭据引用；没有服务/没有值都返回空串。 */
async function readRef(ctx, ref) {
  const credentials = ctx?.get?.("credentials");
  if (!credentials?.resolve) return "";
  try {
    const resolved = await credentials.resolve(ref);
    const value = resolved?.value;
    return typeof value === "string" ? value.trim() : "";
  } catch {
    return "";
  }
}

function pickValue({ config, stored, env }, field) {
  const fromConfig = String(config?.[field.config] ?? "").trim();
  if (fromConfig) return { value: fromConfig, source: "config" };
  const fromStored = String(stored?.[field.config] ?? "").trim();
  if (fromStored) return { value: fromStored, source: "file" };
  const fromEnv = String(env?.[field.env] ?? "").trim() || String(env?.[field.legacyEnv] ?? "").trim();
  if (fromEnv) return { value: fromEnv, source: "env" };
  return { value: "", source: "" };
}

function normalizeProvider(value) {
  const provider = String(value || "").trim().toLowerCase();
  return provider === "github" || provider === "gitee" ? provider : "none";
}

/**
 * @param {object} args
 * @param {object} args.ctx 宿主上下文（用来读凭据域）
 * @param {object} [args.config] 行配置（cordis.patch.yml 里这一行的 config）
 * @param {object} [args.stored] 已读取的 config.json
 * @param {object} [args.env]
 * @returns {Promise<{provider,repo,branch,prefix,token,apiBase,userName,dir,aiAnalysis,sources,warnings}>}
 */
export async function resolveEffectiveConfig({ ctx, config = {}, stored = {}, env = process.env } = {}) {
  const sources = {};
  const resolved = {};

  for (const field of FIELDS) {
    const picked = pickValue({ config, stored, env }, field);
    if (picked.value) {
      resolved[field.key] = picked.value;
      sources[field.key] = picked.source;
      continue;
    }
    const fromRef = await readRef(ctx, field.ref)
      || (field.legacyRef ? await readRef(ctx, field.legacyRef) : "");
    if (fromRef) {
      resolved[field.key] = fromRef;
      sources[field.key] = "credentials";
      continue;
    }
    resolved[field.key] = field.fallback;
    sources[field.key] = field.fallback ? "default" : "";
  }

  // token：行配置 > config.json > 环境变量 > 凭据域（与上面字段顺序一致）；旧明文会被 token-store 迁移。
  const rowToken = String(config?.debugToken ?? "").trim();
  const fileToken = String(stored?.debugToken ?? "").trim();
  const envToken = String(env?.DSH_DEBUG_LOG_TOKEN ?? env?.PPT_DEBUG_GIT_TOKEN ?? "").trim();
  const refToken = await readGitToken({ ctx });
  if (rowToken) {
    resolved.token = rowToken;
    sources.token = "config";
  } else if (fileToken) {
    resolved.token = fileToken;
    sources.token = "file";
  } else if (envToken) {
    resolved.token = envToken;
    sources.token = "env";
  } else if (refToken) {
    resolved.token = refToken;
    sources.token = "credentials";
  } else {
    resolved.token = "";
    sources.token = "";
  }

  // AI 开关：config/文件 > env > 凭据 ref（"1"/"true"）> false
  const aiRaw = config?.debugAiAnalysis ?? stored?.debugAiAnalysis;
  if (typeof aiRaw === "boolean") {
    resolved.aiAnalysis = aiRaw;
    sources.aiAnalysis = "config";
  } else if (String(env?.PPT_DEBUG_AI ?? "").trim() === "1") {
    resolved.aiAnalysis = true;
    sources.aiAnalysis = "env";
  } else {
    const refAi = await readRef(ctx, "PPT_DEBUG_AI");
    resolved.aiAnalysis = /^(1|true|yes|on)$/iu.test(refAi);
    sources.aiAnalysis = resolved.aiAnalysis ? "credentials" : "default";
  }

  // 本地目录：只认 config/文件/环境变量；默认就是 DSH 工作目录。
  const dirRaw = String(config?.debugDir ?? stored?.debugDir ?? env?.PPT_DEBUG_DIR ?? "").trim();
  resolved.dir = dirRaw || dshHome(env);
  sources.dir = dirRaw ? (String(config?.debugDir ?? "").trim() ? "config" : String(stored?.debugDir ?? "").trim() ? "file" : "env") : "default";

  resolved.provider = normalizeProvider(resolved.provider);
  resolved.maxChildren = Number(config?.debugMaxChildren) > 0 ? Number(config.debugMaxChildren) : 8;
  resolved.maxEvents = Number(config?.debugMaxEvents) > 0 ? Number(config.debugMaxEvents) : 50_000;
  resolved.sources = sources;

  // 缺什么只提示，不阻塞：没有仓库/令牌时走「只存本地」，其它功能照常。
  const warnings = [];
  if (resolved.provider === "none") warnings.push("未配置日志仓库类型（debugProvider / PPT_DEBUG_PROVIDER）");
  if (!resolved.repo) warnings.push("未配置日志仓库（debugRepo / PPT_DEBUG_REPO，格式 owner/repo）");
  if (resolved.repo && !/^[^/\s]+\/[^/\s]+$/u.test(resolved.repo)) warnings.push(`日志仓库格式不对：${resolved.repo}（应为 owner/repo）`);
  if (!resolved.token) warnings.push("未配置仓库令牌（debugToken / PPT_DEBUG_GIT_TOKEN）");
  resolved.warnings = warnings;
  return resolved;
}
