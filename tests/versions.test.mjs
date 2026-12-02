import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectVersions, dshVersion, pluginVersions, profileDirOf } from "../lib/versions.mjs";

function fakeProfile({ deps, versions }) {
  const dir = mkdtempSync(join(tmpdir(), "dsh-profile-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "web", dependencies: deps }));
  for (const [name, version] of Object.entries(versions)) {
    const pkgDir = join(dir, "node_modules", name);
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(join(pkgDir, "package.json"), JSON.stringify({ name, version }));
  }
  return dir;
}

test("pluginVersions：读 profile 依赖的安装版本，并标出相关插件", async () => {
  const dir = fakeProfile({
    deps: { "@cmjt/dsh-ppt-workflow": "1.1.3", "dsh-univer-office": "0.3.7", "dsh-email": "^0.24.0" },
    versions: { "@cmjt/dsh-ppt-workflow": "1.1.3", "dsh-univer-office": "0.3.7", "dsh-email": "0.24.1" },
  });
  const plugins = await pluginVersions({ env: { DSH_PROFILE_DIR: dir } });
  const byName = Object.fromEntries(plugins.map((item) => [item.name, item]));
  assert.equal(byName["@cmjt/dsh-ppt-workflow"].version, "1.1.3");
  assert.equal(byName["dsh-univer-office"].version, "0.3.7");
  assert.equal(byName["dsh-email"].version, "0.24.1");
  assert.equal(byName["@cmjt/dsh-ppt-workflow"].highlight, true);
  assert.equal(byName["dsh-email"].highlight, false);
  assert.equal(plugins[0].highlight, true, "相关插件排前面");
});

test("profileDirOf：优先 DSH_PROFILE_DIR，其次 DSH_HOME/profiles/<profile>", () => {
  assert.equal(profileDirOf({ DSH_PROFILE_DIR: "C:/p/web" }), "C:/p/web");
  const fallback = profileDirOf({ DSH_HOME: "C:/home", DSH_PROFILE: "web" });
  assert.ok(fallback.replace(/\\/gu, "/").endsWith("C:/home/profiles/web"), fallback);
});

test("dshVersion：环境变量优先，读不到时给 unknown 而不是抛错", async () => {
  assert.equal(await dshVersion({ env: { DSH_VERSION: "9.9.9" } }), "9.9.9");
  const result = await dshVersion({ env: {}, timeoutMs: 1 });
  assert.equal(typeof result, "string");
});

test("collectVersions：同时给出 dsh 版本与插件清单", async () => {
  const dir = fakeProfile({ deps: { "dsh-univer-office": "0.3.7" }, versions: { "dsh-univer-office": "0.3.7" } });
  const all = await collectVersions({ env: { DSH_PROFILE_DIR: dir, DSH_PROFILE: "web", DSH_VERSION: "0.2.1-alpha.1" } });
  assert.equal(all.dsh, "0.2.1-alpha.1");
  assert.equal(all.profile, "web");
  assert.equal(all.plugins[0].name, "dsh-univer-office");
});
