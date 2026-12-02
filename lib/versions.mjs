/**
 * 环境信息：DSH 版本 + 当前 profile 里各插件的版本。
 * issue 里报「出问题的插件」比只报反馈插件自己的版本有用得多。
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const HIGHLIGHT = /ppt|univer|debug-log|work-?desk|knowledge/iu;

function dshHome(env) {
  return String(env.DSH_HOME || "").trim() || join(homedir(), ".dsh");
}

export function profileDirOf(env = process.env) {
  const direct = String(env.DSH_PROFILE_DIR || "").trim();
  if (direct) return direct;
  return join(dshHome(env), "profiles", String(env.DSH_PROFILE || "web").trim() || "web");
}

async function readJson(file) {
  try { return JSON.parse(await readFile(file, "utf8")); } catch { return null; }
}

/** `dsh --version`；失败再读运行入口的 package.json，最后 unknown。 */
export async function dshVersion({ env = process.env, timeoutMs = 2000 } = {}) {
  const fromEnv = String(env.DSH_VERSION || "").trim();
  if (fromEnv) return fromEnv;

  const commands = process.platform === "win32"
    ? [[process.env.ComSpec || "cmd.exe", ["/c", "dsh --version"]], ["dsh.cmd", ["--version"]]]
    : [["dsh", ["--version"]]];
  for (const [command, args] of commands) {
    try {
      const { stdout } = await run(command, args, { timeout: timeoutMs, windowsHide: true });
      const match = String(stdout).match(/\d+\.\d+\.\d+(?:[-+][\w.-]+)?/u);
      if (match) return match[0];
    } catch { /* 换下一种方式 */ }
  }

  // 运行入口可能是 <dsh>/lib/bin.js：向上找 @deepseek-ai/dsh 的 package.json
  try {
    let dir = process.argv[1] ? join(process.argv[1], "..") : "";
    for (let depth = 0; depth < 6 && dir; depth += 1) {
      const pkg = await readJson(join(dir, "package.json"));
      if (pkg?.name === "@deepseek-ai/dsh" && pkg.version) return pkg.version;
      dir = join(dir, "..");
    }
  } catch { /* 忽略 */ }
  return "unknown";
}

/** profile 的 package.json 里列出的直接依赖 → 逐个读版本。 */
export async function pluginVersions({ env = process.env } = {}) {
  const dir = profileDirOf(env);
  const pkg = await readJson(join(dir, "package.json"));
  const deps = pkg?.dependencies ?? {};
  const out = [];
  for (const [name, spec] of Object.entries(deps)) {
    const installed = await readJson(join(dir, "node_modules", name, "package.json"));
    let version = installed?.version ?? "";
    if (!version) {
      const local = String(spec).replace(/^(file:|link:)/u, "");
      if (local && local !== spec) {
        const candidate = await readJson(join(dir, local, "package.json")) ?? await readJson(join(local, "package.json"));
        version = candidate?.version ?? "";
      }
    }
    // file:/link: 的包名和真实包名可能不同，以装的包为准
    const realName = installed?.name ?? name;
    out.push({
      name: realName,
      spec,
      version: version || "unknown",
      highlight: HIGHLIGHT.test(realName),
    });
  }
  return out.sort((a, b) => Number(b.highlight) - Number(a.highlight) || a.name.localeCompare(b.name));
}

/**
 * @returns {Promise<{dsh:string, profile:string, profileDir:string, plugins:Array}>}
 */
export async function collectVersions({ env = process.env } = {}) {
  const [dsh, plugins] = await Promise.all([dshVersion({ env }), pluginVersions({ env })]);
  return {
    dsh,
    profile: String(env.DSH_PROFILE || "web").trim() || "web",
    profileDir: profileDirOf(env),
    plugins,
  };
}
