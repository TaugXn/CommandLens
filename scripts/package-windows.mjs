import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dshClient } from "./build-dsh.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { version } = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const name = `command-lens-windows-${version}`;
const stage = path.join(root, "dist", name);
const artifacts = path.join(root, "artifacts");
const files = [
  "LICENSE", "README.md", "CHANGELOG.md", "RELEASE-1.0.0.md", "docs/DEVELOPMENT.md", "docs/images/codex-panel.png", "package.json", "app/src/core/rule-files.mjs", "app/src/core/releases.mjs", "app/src/core/script-input.mjs", "integrations/user-rules.mjs", "integrations/update.mjs", "integrations/control.mjs", "integrations/panel/controls.mjs", "app/src/core/explain.mjs",
  "app/src/core/powershell.mjs", "app/src/core/bash.mjs", "app/src/core/command-specific.mjs", "app/src/core/file-ops.mjs", "app/src/core/lifecycle.mjs", "app/rules/builtin.md",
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

await writeFile(path.join(stage, "integrations/dsh/client.js"), await dshClient());
await cp(path.join(root, "LICENSE"), path.join(stage, "integrations/dsh/LICENSE"));

await mkdir(artifacts, { recursive: true });
const archive = path.join(artifacts, `${name}.zip`);
const managed = [...files, "integrations/dsh/client.js", "integrations/dsh/LICENSE", "release.json"];
await writeFile(path.join(stage, "release.json"), JSON.stringify({ version, files: managed }, null, 2) + "\n");
const entries = managed.map((file) => `${name}/${file}`);
const packed = spawnSync("tar", ["-a", "-cf", archive, "-C", path.dirname(stage), ...entries], { stdio: "inherit" });
if (packed.error) throw packed.error;
if (packed.status !== 0) throw new Error(`打包失败（退出码 ${packed.status}）。`);
console.log(archive);
