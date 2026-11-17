import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { parseRuleMarkdown } from "../app/src/core/explain.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { version } = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const name = `command-lens-windows-${version}`;
const stage = path.join(root, "dist", name);
const artifacts = path.join(root, "artifacts");
const files = [
  "LICENSE", "README.md", "CHANGELOG.md", "app/src/core/explain.mjs",
  "app/src/core/powershell.mjs", "app/src/core/bash.mjs", "app/src/core/lifecycle.mjs", "app/rules/builtin.md",
  "integrations/install.mjs", "integrations/codex-mcp.mjs", "integrations/panel.mjs", "integrations/panel-service.mjs",
  "integrations/panel/codex.html", "integrations/panel/codex.js", "integrations/panel/panel.html",
  "integrations/panel/panel.js", "integrations/panel/panel.css", "integrations/panel/command-box.mjs",
  "integrations/panel/record-list.mjs",
  "integrations/hooks/capture.mjs",
  "integrations/hooks/events.mjs", "integrations/hooks/statusline.mjs", "integrations/hooks/store.mjs",
  "integrations/hooks/codex-transcript.mjs",
  "integrations/records.mjs", "integrations/dsh/package.json",
  "integrations/dsh/cordis.patch.yml", "integrations/dsh/index.mjs",
];
for (const file of files) {
  const destination = path.join(stage, file);
  await mkdir(path.dirname(destination), { recursive: true });
  await cp(path.join(root, file), destination);
}

// DSH's module loader evaluates a synchronous factory with the host's React.
const clientModules = [
  "app/src/core/powershell.mjs", "app/src/core/bash.mjs", "app/src/core/explain.mjs", "app/src/core/lifecycle.mjs",
  "integrations/records.mjs", "integrations/panel/command-box.mjs", "integrations/dsh/events.mjs", "integrations/dsh/client.mjs",
];
const sources = await Promise.all(clientModules.map(async (file) => {
  const source = await readFile(path.join(root, file), "utf8");
  return source.replace(/^import .*;\r?\n/gm, "").replace(/^export (?=const |function )/gm, "");
}));
const rules = parseRuleMarkdown(await readFile(path.join(root, "app/rules/builtin.md"), "utf8"), "built-in");
const client = `window.__ModuleLoader__.load({
  id: "command-lens-dsh",
  factory(require) {
    ${sources.join("\n")}
    return sidebarPlugin(require("react"), ${JSON.stringify(rules)});
  },
});\n`;
new Script(client);
await writeFile(path.join(stage, "integrations/dsh/client.js"), client);
await cp(path.join(root, "LICENSE"), path.join(stage, "integrations/dsh/LICENSE"));

await mkdir(artifacts, { recursive: true });
const archive = path.join(artifacts, `${name}.zip`);
const entries = [...files, "integrations/dsh/client.js", "integrations/dsh/LICENSE"].map((file) => `${name}/${file}`);
const packed = spawnSync("tar", ["-a", "-cf", archive, "-C", path.dirname(stage), ...entries], { stdio: "inherit" });
if (packed.error) throw packed.error;
if (packed.status !== 0) throw new Error(`打包失败（退出码 ${packed.status}）。`);
console.log(archive);
