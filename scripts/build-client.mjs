import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const pkg = JSON.parse(await readFile(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"));
const entry = fileURLToPath(new URL("../client/index.jsx", import.meta.url));
const output = fileURLToPath(new URL("../lib/client.cjs", import.meta.url));
const result = await build({
  entryPoints: [entry],
  outfile: output,
  bundle: true,
  write: false,
  format: "cjs",
  platform: "browser",
  target: "es2022",
  packages: "external",
  alias: { diff: fileURLToPath(import.meta.resolve("diff")) },
  jsx: "automatic",
  define: { __DSH_DEBUG_LOG_VERSION__: JSON.stringify(pkg.version) },
  loader: { ".css": "text" },
  legalComments: "none",
});

const code = result.outputFiles[0].text.replace(/\\r\\n/gu, "\\n");

await writeFile(output, `window.__ModuleLoader__.load({
  id: ${JSON.stringify(pkg.name)},
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
${code}
    return module.exports;
  }
});
`);
