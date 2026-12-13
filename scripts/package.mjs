import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hanaToolEnv } from "./hana-toolchain.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverRoot = path.resolve(process.env.HANA_SERVER_ROOT || process.env.HANA_ROOT || "");
const portableNode = path.join(root, ".local", "validation-runtime", "node-v26.12.1.exe");
const nodeExe = process.env.NODE_EXE || (existsSync(portableNode) ? portableNode : process.execPath);
const scripts = path.join(serverRoot, "scripts");
const validation = path.join(scripts, "validate-app.mjs");
const pack = path.join(scripts, "extension-pack.mjs");
const appDir = path.join(root, "dist", "command-lens");
const archiveDir = path.join(root, "artifacts");

if (!process.env.HANA_SERVER_ROOT && !process.env.HANA_ROOT) throw new Error("请设置 HANA_SERVER_ROOT，指向与目标 Hana 版本配套的本地安装目录。");
const nodeVersion = spawnSync(nodeExe, ["--version"], { encoding: "utf8" });
if (nodeVersion.status !== 0) throw new Error(`无法运行 Node：${nodeVersion.error?.message ?? nodeVersion.stderr}`);
const major = Number((nodeVersion.stdout ?? "").trim().replace(/^v/, "").split(".")[0]);
if (major < 26) throw new Error(`验证和打包要求 Node 26 或更新版本，当前是 ${nodeVersion.stdout.trim()}。`);
async function run(script, args) {
  const result = spawnSync(nodeExe, [script, ...args], {
    cwd: root,
    stdio: "inherit",
    env: hanaToolEnv(serverRoot),
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${path.basename(script)} 失败（退出码 ${result.status}）。`);
}

await run(validation, ["--dir", appDir, "--json"]);
await run(pack, ["--kind", "app", "--dir", appDir, "--publisher", "TaugXn", "--out", archiveDir]);
const manifest = JSON.parse(await readFile(path.join(appDir, "manifest.json"), "utf8"));
const archive = path.join(archiveDir, `app-${manifest.id}-${manifest.version}.zip`);
if (!(await stat(archive).then(() => true, () => false))) throw new Error(`打包工具没有产生预期归档：${archive}`);
await run(validation, ["--archive", archive, "--json"]);
process.stdout.write(`安装包及归档校验完成：${archive}\n`);
