import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cp, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkRelease, CURRENT_VERSION } from "../app/src/core/releases.mjs";

const installation = fileURLToPath(new URL("../", import.meta.url));
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", windowsHide: true, ...options });
  if (result.error || result.status !== 0) throw new Error(result.error?.message ?? result.stderr?.trim() ?? `退出码 ${result.status}`);
  return result.stdout;
}

export function verifyChecksum(bytes, name, sums) {
  const entries = sums.trim().split(/\r?\n/).map((line) => /^([a-f\d]{64})\s+\*?([^/\\]+)$/i.exec(line));
  if (entries.some((entry) => !entry)) throw new Error("SHA256SUMS.txt 格式无效。");
  const matches = entries.filter((entry) => entry[2] === name);
  if (matches.length !== 1 || createHash("sha256").update(bytes).digest("hex") !== matches[0][1].toLowerCase()) throw new Error(`SHA-256 校验失败：${name}`);
}

export async function downloadRelease(info, host, directory, fetcher = fetch) {
  const asset = host === "hana" ? info.hana : info.windows;
  const get = async (url) => {
    const response = await fetcher(url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`下载失败（HTTP ${response.status}）。`);
    return response;
  };
  const sums = await (await get(info.checksums.url)).text();
  const bytes = Buffer.from(await (await get(asset.url)).arrayBuffer());
  verifyChecksum(bytes, asset.name, sums);
  await mkdir(directory, { recursive: true });
  const file = path.resolve(directory, asset.name);
  await writeFile(file, bytes, { flag: "w" });
  return file;
}

export async function replaceInstallation(stage, destination, afterReplace = async () => {}) {
  const metadata = JSON.parse(await readFile(path.join(stage, "release.json"), "utf8"));
  if (!Array.isArray(metadata.files) || !metadata.files.length) throw new Error("安装包缺少程序文件清单。");
  const files = metadata.files;
  if (new Set(files).size !== files.length || files.some((file) => typeof file !== "string" || !file || file.includes("\\") || file.split("/").some((p) => !p || p === ".." || p === ".") || path.isAbsolute(file))) throw new Error("程序文件清单含非法路径。");
  const backup = await mkdtemp(path.join(path.dirname(destination), ".commandlens-backup-"));
  const applied = [];
  try {
    for (const file of files) {
      const target = path.join(destination, file), source = path.join(stage, file);
      if (!(await lstat(source)).isFile()) throw new Error(`安装包入口不是文件：${file}`);
      // Reject junctions/symlinks anywhere in the destination path before writing.
      let cursor = path.resolve(destination);
      for (const component of ["", ...file.split("/")]) {
        cursor = path.join(cursor, component);
        const stat = await lstat(cursor).catch((e) => { if (e.code !== "ENOENT") throw e; return null; });
        if (stat?.isSymbolicLink()) throw new Error(`安装目录含链接：${cursor}`);
      }
      const saved = path.join(backup, file);
      const previous = await lstat(target).catch((e) => { if (e.code !== "ENOENT") throw e; return null; });
      if (previous) { await mkdir(path.dirname(saved), { recursive: true }); await cp(target, saved); }
      applied.push({ target, saved, existed: !!previous });
      await mkdir(path.dirname(target), { recursive: true });
      await cp(source, target);
    }
    await afterReplace();
    return { status: "restart_required", message: "更新完成，请重开面板／MCP 或重启宿主。", backup };
  } catch (error) {
    const failures = [];
    for (const entry of applied.reverse()) {
      try { if (entry.existed) await cp(entry.saved, entry.target); else await rm(entry.target, { force: true }); }
      catch (failure) { failures.push(failure.message); }
    }
    throw new Error(`更新失败：${error.message}。${failures.length ? `恢复未完成：${failures.join("；")}` : "程序文件已恢复"}。备份：${backup}`);
  }
}

export async function updateHost(host, { version, destination = installation, fetcher = fetch } = {}) {
  if (!["codex", "claude", "dsh", "hana"].includes(host)) throw new Error("宿主必须是 codex、claude、dsh 或 hana。");
  const current = ["codex", "claude"].includes(host) ? JSON.parse(await readFile(path.join(destination, "package.json"), "utf8")).version : CURRENT_VERSION;
  const info = await checkRelease({ version, current, fetcher });
  if (["codex", "claude"].includes(host) && !info.available) return { status: "up_to_date", ...info };
  const work = await mkdtemp(path.join(tmpdir(), "commandlens-update-"));
  const archive = await downloadRelease(info, host, work, fetcher);
  if (host === "hana") return { status: "awaiting_host_confirmation", archive, instruction: '通过 extension_manager：kind="app", action="install", source={type:"local",path:archive}；用户确认后用原 stagedId 查询 status。' };
  if (host === "dsh") {
    const output = run("dsh", ["plugin", "--profile", "desktop", "add", `github:TaugXn/CommandLens#v${info.version}`], { shell: process.platform === "win32" });
    return { status: "restart_required", message: "DSH 已接受安装请求，请重启后核对插件版本。", output };
  }
  const entries = run("tar", ["-tf", archive]).trim().split(/\r?\n/);
  const prefix = `command-lens-windows-${info.version}/`;
  if (entries.some((entry) => !entry.startsWith(prefix) || entry.includes("\\") || entry.split("/").includes("..") || entry.includes(":"))) throw new Error("安装包包含非法路径。");
  if (run("tar", ["-tvf", archive]).split(/\r?\n/).some((line) => /^[lh]/.test(line))) throw new Error("安装包含符号链接。");
  run("tar", ["-xf", archive, "-C", work]);
  const stage = path.join(work, prefix);
  const metadata = JSON.parse(await readFile(path.join(stage, "release.json"), "utf8"));
  const pkg = JSON.parse(await readFile(path.join(stage, "package.json"), "utf8"));
  if (metadata.version !== info.version || pkg.version !== info.version) throw new Error("包内版本不匹配。");
  const settings = host === "claude" ? path.join(process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), ".claude"), "settings.json")
    : path.join(process.env.CODEX_HOME || path.join(homedir(), ".codex"), "hooks.json");
  const { userDataRoot } = await import("./user-rules.mjs");
  const panelConfig = path.join(userDataRoot(), "codex-panel.json");
  const snapshots = await Promise.all([settings, `${settings}.commandlens.json`, panelConfig].map(async (file) => ({ file,
    content: await readFile(file).catch((e) => { if (e.code !== "ENOENT") throw e; return null; }) })));
  return replaceInstallation(stage, destination, async () => {
    try {
      run(process.execPath, [path.join(destination, "integrations/install.mjs"), "install", host]);
      if (host === "codex" && snapshots[2].content !== null) run(process.execPath, [path.join(destination, "integrations/panel.mjs"), "codex", "--install"]);
    } catch (error) {
      const failed = [];
      for (const { file, content } of snapshots) {
        try { if (content === null) await rm(file, { force: true }); else await writeFile(file, content); }
        catch (restoreError) { failed.push(restoreError.message); }
      }
      throw new Error(`${error.message}${failed.length ? `；配置恢复失败：${failed.join("；")}` : "；宿主配置已恢复"}`);
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [action, host, ...args] = process.argv.slice(2);
    const option = (name) => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1]; };
    const version = action === "check" ? host : option("--version");
    let result;
    if (action === "check") result = await checkRelease({ version });
    else if (action === "download" && ["windows", "hana"].includes(host)) {
      const info = await checkRelease({ version });
      result = { version: info.version, archive: await downloadRelease(info, host, path.resolve(option("--out") ?? ".")), status: "downloaded" };
    } else if (action === "update") result = await updateHost(host, { version });
    else throw new Error("用法：update.mjs check [版本] | download windows|hana [--version 版本] [--out 目录] | update codex|claude|dsh|hana [--version 版本]");
    console.log(JSON.stringify(result, null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
