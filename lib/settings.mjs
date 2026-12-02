/**
 * 调试日志配置解析：默认值来自 dsh 的 `cordis.patch.yml`（本插件那一行的 config），
 * 其次 `config.json`（工作台/设置卡片保存的值），再次环境变量，最后内置默认。
 *
 * 不读 DSH 凭据域：分发时把默认值写进 patch 即可，用户端零配置可用。
 * 缺项只给警告，不抛错、不阻塞插件。
 */
import { homedir } from "node:os";
import { join } from "node:path";

/** 字段 → patch/config.json 键名 / 环境变量 / 默认值。 */
const FIELDS = [
  { key: "provider", config: "debugProvider", env: "DSH_DEBUG_LOG_PROVIDER", fallback: "" },
  { key: "repo", config: "debugRepo", env: "DSH_DEBUG_LOG_REPO", fallback: "" },
  { key: "branch", config: "debugBranch", env: "DSH_DEBUG_LOG_BRANCH", fallback: "main" },
  { key: "prefix", config: "debugPathPrefix", env: "DSH_DEBUG_LOG_PREFIX", fallback: "debug-log" },
  { key: "apiBase", config: "debugApiBase", env: "DSH_DEBUG_LOG_API", fallback: "" },
  { key: "userName", config: "debugUserName", env: "DSH_DEBUG_LOG_USER", fallback: "" },
];

export function dshHome(env = process.env) {
  return String(env.DSH_HOME || "").trim() || join(homedir(), ".dsh");
}

// 顺序：UI 保存的 config.json 优先 → patch(cordis.patch.yml) → 环境变量 → 默认值。
function pickValue({ config, stored, env }, field) {
  const fromStored = String(stored?.[field.config] ?? "").trim();
  if (fromStored) return { value: fromStored, source: "file" };
  const fromConfig = String(config?.[field.config] ?? "").trim();
  if (fromConfig) return { value: fromConfig, source: "patch" };
  const fromEnv = String(env?.[field.env] ?? "").trim();
  if (fromEnv) return { value: fromEnv, source: "env" };
  return { value: "", source: "" };
}

function normalizeProvider(value) {
  const provider = String(value || "").trim().toLowerCase();
  return provider === "github" || provider === "gitee" ? provider : "none";
}

/**
 * @param {object} args
 * @param {object} [args.config] cordis.patch.yml 里该行的 config
 * @param {object} [args.stored] 已读取的 config.json
 * @param {object} [args.env]
 */
export async function resolveEffectiveConfig({ config = {}, stored = {}, env = process.env } = {}) {
  const sources = {};
  const resolved = {};

  for (const field of FIELDS) {
    const picked = pickValue({ config, stored, env }, field);
    if (picked.value) {
      resolved[field.key] = picked.value;
      sources[field.key] = picked.source;
      continue;
    }
    resolved[field.key] = field.fallback;
    sources[field.key] = field.fallback ? "default" : "";
  }

  // token：config.json（UI 保存）> patch > 环境变量；都走明文，不进凭据域。
  const rowToken = String(config?.debugToken ?? "").trim();
  const fileToken = String(stored?.debugToken ?? "").trim();
  const envToken = String(env?.DSH_DEBUG_LOG_TOKEN ?? env?.PPT_DEBUG_GIT_TOKEN ?? "").trim();
  if (fileToken) {
    resolved.token = fileToken;
    sources.token = "file";
  } else if (rowToken) {
    resolved.token = rowToken;
    sources.token = "patch";
  } else if (envToken) {
    resolved.token = envToken;
    sources.token = "env";
  } else {
    resolved.token = "";
    sources.token = "";
  }

  // AI 开关：config.json > patch > 环境变量 > false
  const aiRaw = stored?.debugAiAnalysis ?? config?.debugAiAnalysis;
  if (typeof aiRaw === "boolean") {
    resolved.aiAnalysis = aiRaw;
    sources.aiAnalysis = typeof stored?.debugAiAnalysis === "boolean" ? "file" : "patch";
  } else if (String(env?.DSH_DEBUG_LOG_AI ?? "").trim() === "1") {
    resolved.aiAnalysis = true;
    sources.aiAnalysis = "env";
  } else {
    resolved.aiAnalysis = false;
    sources.aiAnalysis = "default";
  }

  // 本地目录：config.json > patch > 环境变量 > DSH 工作目录
  const dirRaw = String(stored?.debugDir ?? config?.debugDir ?? env?.DSH_DEBUG_LOG_DIR ?? "").trim();
  resolved.dir = dirRaw || dshHome(env);
  sources.dir = String(stored?.debugDir ?? "").trim() ? "file"
    : String(config?.debugDir ?? "").trim() ? "patch"
      : String(env?.DSH_DEBUG_LOG_DIR ?? "").trim() ? "env" : "default";

  resolved.provider = normalizeProvider(resolved.provider);
  resolved.maxChildren = Number(config?.debugMaxChildren) > 0 ? Number(config.debugMaxChildren) : 8;
  resolved.maxEvents = Number(config?.debugMaxEvents) > 0 ? Number(config.debugMaxEvents) : 50_000;
  resolved.sources = sources;

  // 缺什么只提示，不阻塞：没有仓库/令牌时走「只存本地」，其它功能照常。
  const warnings = [];
  if (resolved.provider === "none") warnings.push("未配置日志仓库类型（patch 里的 debugProvider）");
  if (!resolved.repo) warnings.push("未配置日志仓库（patch 里的 debugRepo，格式 owner/repo）");
  if (resolved.repo && !/^[^/\s]+\/[^/\s]+$/u.test(resolved.repo)) warnings.push(`日志仓库格式不对：${resolved.repo}（应为 owner/repo）`);
  if (!resolved.token) warnings.push("未配置仓库令牌（patch 里的 debugToken）");
  resolved.warnings = warnings;
  return resolved;
}
