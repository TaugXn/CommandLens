import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, rm, statfs, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import pkg from "../package.json" with { type: "json" };
import { launchers } from "../app/src/core/archive.mjs";
import { autoCheckDue, createUpdater, localDay, readJson, running, safeDir, saveJson } from "../app/src/core/updates.mjs";
import { compareVersions } from "../app/src/core/releases.mjs";

const program = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const root = path.basename(path.dirname(program)) === ".commandlens" ? path.resolve(program, "../..") : program;
const { selection, slots, pointer } = await import(pathToFileURL(path.join(root, "integrations/boot.mjs")));
const current = pkg.version;
const packaged = existsSync(path.join(root, "release.json")) && !existsSync(path.join(root, ".git"));
const dir = packaged ? slots : path.join(root, ".local", "update-preview");
const settings = {
  codex: path.join(process.env.CODEX_HOME || path.join(homedir(), ".codex"), "hooks.json"),
  claude: path.join(process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), ".claude"), "settings.json"),
};

async function enabledHosts(host) {
  const enabled = new Set([host]);
  for (const [key, file] of Object.entries(settings)) {
    const sidecar = await readJson(file + ".commandlens.json", null).catch(() => null);
    const capture = "node '" + path.join(root, "integrations/hooks/capture.mjs").replaceAll("\\", "/") + "' " + key;
    if (sidecar?.capture !== capture) continue;
    const config = await readJson(file, {}).catch(() => ({}));
    if (config.hooks?.PreToolUse?.some(group => group.hooks?.some(hook => hook.command === capture))) enabled.add(key);
  }
  return [...enabled];
}

function restart(version, hosts) {
  const steps = [];
  if (hosts.includes("codex")) steps.push("请重新连接 MCP，使用备用面板时重新登录 Windows");
  if (hosts.includes("antigravity")) steps.push("请重启 Antigravity");
  if (hosts.includes("claude")) steps.push("请重开 Claude Code 浏览器面板");
  return "已安装 v" + version + "，本进程仍在运行 v" + current + "。" + steps.join("。") + "。";
}

async function installed() {
  const active = selection();
  return active.version ?? (await readJson(path.join(root, "package.json"))).version;
}

function probe(folder) {
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [path.join(folder, "integrations/codex-mcp.mjs")],
      { windowsHide: true, timeout: 10000 }, (error, stdout) => {
        try {
          if (error) throw error;
          const [init,resource] = stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line).result);
          if (!resource?.contents?.[0]?.text?.includes("<script>")) throw new Error();
          resolve(init.serverInfo.version);
        } catch { reject(new Error("新版 MCP 启动检查失败，旧版未切换。")); }
      });
    child.stdin.on("error", () => {});
    child.stdin.end('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n{"jsonrpc":"2.0","id":2,"method":"resources/read","params":{"uri":"ui://command-lens/codex"}}\n');
  });
}

async function activate(host, { files, version }) {
  if (!packaged || existsSync(path.join(root, "scripts/package-windows.mjs")) || !existsSync(path.join(program, "integrations/panel.main.mjs")))
    throw new Error("只允许更新解压后的正式安装目录，请手动安装发布包。");
  const previous = selection();
  if (path.resolve(previous.root) !== program || compareVersions(version, await installed()) <= 0)
    throw new Error("其他窗口已更新，请重开面板。");
  const hosts = await enabledHosts(host);
  const metadata = await readJson(path.join(program, "release.json"));
  if (metadata.version !== current || !Array.isArray(metadata.files)) throw new Error("当前安装清单不匹配。");
  for (const name of ["integrations/boot.mjs", ...launchers.map(entry => "integrations/" + entry + ".mjs")]) {
    if (!metadata.files.includes(name) || !(await lstat(path.join(root, name))).isFile()
        || !(await readFile(path.join(root, name))).equals(files.get(name)))
      throw new Error("启动入口有变动，请手动安装新版。");
  }
  await safeDir(slots);
  const space = await statfs(slots);
  if (space.bavail * space.bsize < [...files.values()].reduce((sum, bytes) => sum + bytes.length + 4096, 1048576))
    throw new Error("安装目录剩余空间不足。");
  const folder = await mkdtemp(path.join(slots, "program-"));
  try {
    for (const [name, bytes] of files) {
      const target = path.join(folder, name);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, bytes, { flag: "wx" });
      if (!(await readFile(target)).equals(bytes)) throw new Error("新版写入校验失败。");
    }
    if (await probe(folder) !== version) throw new Error("MCP 实际运行版本不匹配。");
    // Retain the whole old tree. Only the pointer changes, never user settings.
    const backup = previous.slot ? { slot: previous.slot, version: previous.version } : null;
    await saveJson(pointer, { slot: path.basename(folder), version, previous: backup });
  } catch (error) {
    await rm(folder, { recursive: true, force: true }).catch(() => {});
    throw new Error(error.message + " 旧版保留在 " + program + "。如文件被占用，请重启后重试。");
  }
  return { message: restart(version, hosts) };
}

export function windowsUpdater(host) {
  return createUpdater({ dir, current, kind: "windows", installed,
    restart: version => restart(version, [host]), install: data => activate(host, data) });
}

// Leave network work to a detached process only when the shared check is due.
export async function terminalNotice() {
  if (!packaged) return "";
  const data = await readJson(path.join(dir, "state.json"), {});
  const now = new Date();
  if (autoCheckDue(data.day, now)) {
    if (await running(dir)) return "";
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "claude-check"], {
      detached: true, windowsHide: true, stdio: "ignore",
    });
    child.on("error", () => {});
    child.unref();
    return "";
  }
  const version = data.offer?.version;
  return !data.error && version && compareVersions(version, current) > 0 && data.later !== localDay(now) + "/" + version
    ? "命令透镜 v" + version + " 可用，打开浏览器面板更新" : "";
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url && process.argv[2] === "claude-check")
  await windowsUpdater("claude")("auto");
