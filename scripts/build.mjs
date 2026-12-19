import { spawnSync } from "node:child_process";
import { cp, lstat, mkdir, readFile, realpath, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hanaToolEnv } from "./hana-toolchain.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const scaffoldRoot = path.join(dist, "scaffold");
const scaffoldApp = path.join(scaffoldRoot, "command-lens");
const output = path.join(dist, "command-lens");
const serverRoot = path.resolve(process.env.HANA_SERVER_ROOT || process.env.HANA_ROOT || "");
const creator = path.join(serverRoot, "skills2set", "hana-app-creator", "scripts", "create_hana_app.py");
const portableNode = path.join(root, ".local", "validation-runtime", "node-v26.12.1.exe");
const nodeExe = process.env.NODE_EXE || (existsSync(portableNode) ? portableNode : process.execPath);

if (!process.env.HANA_SERVER_ROOT && !process.env.HANA_ROOT) {
  throw new Error("请设置 HANA_SERVER_ROOT，指向与目标 Hana 版本配套的本地安装目录。未修改任何安装目录。");
}
const nodeVersion = spawnSync(nodeExe, ["--version"], { encoding: "utf8" });
if (nodeVersion.status !== 0) throw new Error(`无法运行 Node：${nodeVersion.error?.message ?? nodeVersion.stderr}`);
const major = Number((nodeVersion.stdout ?? "").trim().replace(/^v/, "").split(".")[0]);
if (major < 26) throw new Error(`构建要求 Node 26 或更新版本，当前是 ${nodeVersion.stdout.trim()}。`);
const creatorExists = await readFile(creator).then(() => true, () => false);
if (!creatorExists) throw new Error(`找不到 Hana App Creator：${creator}`);

async function assertSafeRemoval(target) {
  const resolved = path.resolve(target);
  const relative = path.relative(root, resolved);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error(`拒绝清理工作区以外的构建路径：${resolved}`);
  const volumeRoot = path.parse(resolved).root;
  const components = path.relative(volumeRoot, resolved).split(path.sep).filter(Boolean);
  let cursor = volumeRoot;
  for (const component of components) {
    cursor = path.join(cursor, component);
    try {
      const info = await lstat(cursor);
      if (info.isSymbolicLink()) throw new Error(`拒绝经过重解析点清理构建路径：${cursor}`);
    } catch (error) {
      if (error.code === "ENOENT") break;
      throw error;
    }
  }
  const workspaceReal = await realpath(root);
  try {
    const targetReal = await realpath(resolved);
    const withinWorkspace = path.relative(workspaceReal, targetReal);
    if (!withinWorkspace || withinWorkspace.startsWith("..") || path.isAbsolute(withinWorkspace)) {
      throw new Error(`拒绝清理解析到工作区外的路径：${targetReal}`);
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

await assertSafeRemoval(scaffoldRoot);
await assertSafeRemoval(output);
await rm(scaffoldRoot, { recursive: true, force: true });
await rm(output, { recursive: true, force: true });
await mkdir(scaffoldRoot, { recursive: true });
const env = {
  ...hanaToolEnv(serverRoot),
  PATH: `${path.dirname(nodeExe)}${path.delimiter}${process.env.PATH ?? ""}`,
};
const result = spawnSync(process.env.PYTHON || "python", [
  creator,
  "命令透镜",
  "--kind", "ui",
  "--app-id", "command-lens",
  "--icon", path.join(root, "app", "assets", "icon.webp"),
  "--cover", path.join(root, "app", "ui", "assets", "cover.svg"),
  "--path", scaffoldRoot,
  "--force",
], { cwd: root, env, stdio: "inherit" });
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`Hana App Creator 失败（退出码 ${result.status}）。`);

// server-client.js imports only these four sibling modules; the UI uses its
// standalone ui/assets/sdk.js bundle and does not use sdk/components or app-ui.
const runtimeSdk = new Set([
  "sdk/app-contract/server-client.js", "sdk/app-contract/bus-requests.js",
  "sdk/app-contract/model-stream.js", "sdk/app-contract/sdk-error.js", "sdk/app-contract/rpc-error.js",
]);
// Creator supplies the same notices for both SDKs. Keep the UI copy in full.
const notices = await readFile(path.join(scaffoldApp, "ui/assets/THIRD_PARTY_NOTICES.txt"));
if (!notices.length || !notices.equals(await readFile(path.join(scaffoldApp, "sdk/THIRD_PARTY_NOTICES.txt")))) {
  throw new Error("Hana 两份 SDK 的第三方声明不再相同，请复核后再打包。");
}
await cp(scaffoldApp, output, { recursive: true, force: true, filter(source) {
  const relative = path.relative(scaffoldApp, source).split(path.sep).join("/");
  if (relative === "ui/assets/app-ui.js") return false;
  if (/\.(?:map|d\.ts)$/.test(relative)) return false;
  return !relative.startsWith("sdk/") || relative === "sdk/app-contract" || runtimeSdk.has(relative);
} });
await cp(path.join(root, "app"), output, { recursive: true, force: true });
await cp(path.join(root, "LICENSE"), path.join(output, "LICENSE"));
await cp(path.join(root, "licenses", "HANA-SDK-APACHE-2.0.txt"), path.join(output, "sdk", "LICENSE-APACHE-2.0.txt"));
await rm(scaffoldRoot, { recursive: true, force: true });
const entries = await readdir(output);
const { version } = JSON.parse(await readFile(path.join(output, "manifest.json"), "utf8"));
await cp(path.join(root, "README.md"), path.join(output, "README.md"));
const files = (await readdir(output, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile())
  .map(entry => path.relative(output, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"));
await writeFile(path.join(output, "release.json"), JSON.stringify({ version, files: [...files.sort(), "release.json"] }));
if (!entries.includes("sdk") || !entries.includes("index.js") || !entries.includes("manifest.json")) {
  throw new Error("构建产物缺少 Creator SDK 或 App 入口文件。");
}
process.stdout.write(`构建完成：${output}\n`);
