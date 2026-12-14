import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dshClient, dshDictionary } from "./build-dsh.mjs";
import { launchers } from "../app/src/core/archive.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { version } = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const name = `command-lens-windows-${version}`;
const stage = path.join(root, "dist", name);
const artifacts = path.join(root, "artifacts");
const files = [
  "LICENSE", "README.md", "CHANGELOG.md", `RELEASE-${version}.md`, "docs/DEVELOPMENT.md", "package.json", "app/ui/assets/polling.mjs", "app/src/core/script-input.mjs", "app/src/core/operations.mjs", "app/src/core/explain.mjs", "app/src/core/rule-files.mjs",
  "app/ui/assets/explanation.mjs", "app/ui/assets/updates.mjs", "app/src/core/updates.mjs", "app/src/core/archive.mjs", "app/src/core/releases.mjs",
  "integrations/boot.mjs", "integrations/update.mjs", "integrations/dsh/update.mjs",
  "app/src/core/powershell.mjs", "app/src/core/bash.mjs", "app/src/core/command-specific.mjs", "app/src/core/file-ops.mjs", "app/src/core/lifecycle.mjs", "app/rules/builtin.md",
  "integrations/install.mjs", "integrations/codex-mcp.mjs", "integrations/panel.mjs", "integrations/panel-service.mjs",
  "integrations/panel/codex.html", "integrations/panel/codex.js", "integrations/panel/panel.html",
  "integrations/panel/panel.js", "integrations/panel/panel.css", "integrations/panel/command-box.mjs",
  "integrations/panel/record-list.mjs", "integrations/panel/rule-controls.mjs", "integrations/rule-actions.mjs",
  "integrations/hooks/capture.mjs",
  "integrations/hooks/events.mjs", "integrations/hooks/statusline.mjs", "integrations/hooks/store.mjs",
  "integrations/hooks/codex-transcript.mjs",
  "integrations/records.mjs", "integrations/dsh/package.json",
  "integrations/dsh/cordis.patch.yml", "integrations/dsh/index.mjs",
  "integrations/dsh/rules.mjs", "integrations/dsh/rules-service.mjs", "integrations/dsh/README.md",
];
for (const file of files) {
  const destination = path.join(stage, file);
  await mkdir(path.dirname(destination), { recursive: true });
  // The 1.3.0 updater compares the bootstrap byte for byte with its Windows ZIP.
  if (file === "integrations/boot.mjs") {
    const boot = await readFile(path.join(root, file), "utf8");
    await writeFile(destination, boot.replace(/\r?\n/g, "\r\n"));
  } else await cp(path.join(root, file), destination);
}

await writeFile(path.join(stage, "integrations/dsh/client.js"), await dshClient());
await writeFile(path.join(stage, "integrations/dsh/dictionary.mjs"), await dshDictionary());
await cp(path.join(root, "LICENSE"), path.join(stage, "integrations/dsh/LICENSE"));

await mkdir(artifacts, { recursive: true });
const archive = path.join(artifacts, `${name}.zip`);
const managed = [...files, "integrations/dsh/client.js", "integrations/dsh/dictionary.mjs", "integrations/dsh/LICENSE", "release.json"];
for (const entry of launchers) {
  const main = "integrations/" + entry + ".main.mjs";
  const stub = path.join(stage, "integrations", entry + ".mjs");
  await cp(stub, path.join(stage, main));
  const boot = entry.startsWith("hooks/") ? "../boot.mjs" : "./boot.mjs";
  await writeFile(stub, `import { start } from "${boot}";\nawait start("${entry}");\n`);
  managed.push(main);
}
for (const file of ["releases.mjs", "updates.mjs", "archive.mjs"]) {
  const target = "integrations/dsh/" + file;
  await cp(path.join(root, "app/src/core", file), path.join(stage, target));
  managed.push(target);
}
await writeFile(path.join(stage, "release.json"), JSON.stringify({ version, files: managed }, null, 2) + "\n");
const entries = managed.map((file) => `${name}/${file}`);
const packed = spawnSync("tar", ["-a", "-cf", archive, "-C", path.dirname(stage), ...entries], { stdio: "inherit" });
if (packed.error) throw packed.error;
if (packed.status !== 0) throw new Error(`打包失败（退出码 ${packed.status}）。`);
console.log(archive);
