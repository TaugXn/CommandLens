import { spawnSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { link, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

const integration = path.dirname(path.resolve(process.argv[1]));
const quote = (value) => {
  if (/[\r\n']/.test(value)) throw new Error("请将 CommandLens 和配置放在路径中不含单引号的目录。");
  return `'${value.replaceAll("\\", "/")}'`;
};
const script = (name) => `node ${quote(path.join(integration, "hooks", name))}`;

async function readJson(file, fallback) {
  try {
    const json = JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/, ""));
    if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error(`需要 JSON 对象：${file}`);
    return json;
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

async function writeJson(file, json, expected) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, `${JSON.stringify(json, null, 2)}\n`, { flag: "wx" });
    if (expected != null && !isDeepStrictEqual(await readJson(file, null), expected)) {
      throw new Error("写入前发现配置已被其他程序修改，已保留更改，请重试。");
    }
    if (expected === null) await link(tmp, file);
    else await rename(tmp, file);
  } finally {
    await rm(tmp, { force: true });
  }
}

function claudeInterpreter() {
  if (process.platform !== "win32") return "bash";
  const gitPath = spawnSync("git", ["--exec-path"], { encoding: "utf8", windowsHide: true }).stdout?.trim();
  const candidates = [
    process.env.CLAUDE_CODE_GIT_BASH_PATH,
    gitPath && path.resolve(gitPath, "../../../bin/bash.exe"),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Git/bin/bash.exe"),
  ];
  return candidates.find((candidate) => candidate && existsSync(candidate)) || "powershell.exe";
}

async function withConfigLock(file, update) {
  const lock = file + ".commandlens.lock";
  await mkdir(path.dirname(file), {recursive:true});
  for (let attempt = 0; ; attempt++) {
    try {
      await writeJson(lock, {pid:process.pid}, null);
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const owner = await readJson(lock, null);
      if (attempt >= 40) throw new Error("另一个安装任务正在处理配置，请稍后重试。");
      if (Number.isSafeInteger(owner?.pid) && owner.pid > 0) {
        try { process.kill(owner.pid, 0); }
        catch (failure) {
          if (failure.code === "ESRCH" && (await readJson(lock, null))?.pid === owner.pid) {
            await rm(lock, {force:true});
          }
        }
      }
      await delay(25);
    }
  }
  try { await update(); }
  finally { await rm(lock, {force:true}); }
}

async function updateAntigravity(file, action) {
  const sidecar = file + ".commandlens.json";
  const original = await readJson(file, null);
  const settings = structuredClone(original ?? {});
  const saved = await readJson(sidecar,null);
  const entry = {command:process.execPath,args:[path.join(integration,"codex-mcp.mjs"),"--antigravity"]};
  const key = "command-lens";
  if (!Object.hasOwn(settings,"mcpServers")) settings.mcpServers = {};
  const servers = settings.mcpServers;
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) throw new Error("mcpServers 必须是对象。");
  if (action === "uninstall" && !saved) return;
  if (saved && !isDeepStrictEqual(saved.entry,entry) ||
      Object.hasOwn(servers,key) && (!saved || !isDeepStrictEqual(servers[key],saved.entry))) {
    throw new Error("同名 MCP 来自其他安装或已被修改，保留现有配置。");
  }
  if (action === "uninstall") {
    delete servers[key];
    if (!saved.hadServers && !Object.keys(servers).length) delete settings.mcpServers;
    await writeJson(file,settings,original);
    await rm(sidecar,{force:true});
  } else {
    if (saved && servers[key]) return;
    const ownership = {entry,hadServers:Object.hasOwn(original ?? {},"mcpServers")};
    if (!saved) await writeJson(sidecar,ownership,null);
    servers[key] = entry;
    try { await writeJson(file,settings,original); }
    catch (error) {
      if (!saved && isDeepStrictEqual(await readJson(sidecar,null),ownership)) await rm(sidecar,{force:true});
      throw error;
    }
    console.log("请重启 Antigravity。在终端运行 node integrations/panel.mjs antigravity 获取本地面板链接。");
  }
}

async function configure(host, action, override) {
  if (host === "antigravity") {
    const file = path.resolve(override ?? path.join(homedir(), ".gemini", "config", "mcp_config.json"));
    return withConfigLock(file, () => updateAntigravity(file, action));
  }
  const claude = host === "claude";
  const file = path.resolve(override ?? (claude
    ? path.join(process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), ".claude"), "settings.json")
    : path.join(process.env.CODEX_HOME || path.join(homedir(), ".codex"), "hooks.json")));
  return withConfigLock(file, () => updateHooks(file, host, action));
}

async function updateHooks(file, host, action) {
  const claude = host === "claude";
  const previous = await readJson(file, null);
  const settings = structuredClone(previous ?? {});
  let ownership;
  const sidecar = `${file}.commandlens.json`;
  const saved = await readJson(sidecar, null);
  if (action === "uninstall" && !saved) return;
  const capture = `${script("capture.mjs")} ${host}`;
  const status = `${script("statusline.mjs")} ${quote(sidecar)}`;
  if (saved && saved.capture !== capture) {
    throw new Error(`请先从旧目录卸载，旧安装记录在 ${sidecar}`);
  }
  const hooks = settings.hooks ?? {};
  if (!hooks || typeof hooks !== "object" || Array.isArray(hooks)) throw new Error("hooks 配置需要是 JSON 对象。");
  const matcher = claude ? "^(Bash|PowerShell|Write|Edit)$" : "^(Bash|exec_command|apply_patch)$";
  const events = claude ? ["PreToolUse", "PostToolUse", "PostToolUseFailure"] : ["PreToolUse", "PostToolUse"];
  for (const phase of events) {
    if (hooks[phase] === undefined && action === "uninstall") continue;
    const groups = hooks[phase] ?? [];
    if (!Array.isArray(groups)) throw new Error(`${phase} 需要是数组。`);
    if (action === "install") {
      // Split our handler out of mixed groups so other handlers keep their matcher.
      hooks[phase] = groups.flatMap((group) => {
        if (!group.hooks?.some((hook) => hook.command === capture)) return [group];
        const remaining = group.hooks.filter((hook) => hook.command !== capture);
        return remaining.length ? [{ ...group, hooks: remaining }] : [];
      });
      hooks[phase].push({ matcher, hooks: [{ type: "command", command: capture, timeout: 5, async: true }] });
    } else {
      hooks[phase] = groups.flatMap((group) => {
        if (!group.hooks?.some((hook) => hook.command === saved.capture)) return [group];
        const remaining = group.hooks.filter((hook) => hook.command !== saved.capture);
        return remaining.length ? [{ ...group, hooks: remaining }] : [];
      });
      if (!hooks[phase].length) delete hooks[phase];
    }
  }
  if (Object.keys(hooks).length) settings.hooks = hooks;
  else delete settings.hooks;

  if (action === "install") {
    const original = saved ? saved.original : settings.statusLine;
    if (claude && saved && settings.statusLine?.command !== saved.status
      && JSON.stringify(settings.statusLine) !== JSON.stringify(saved.original)) {
      throw new Error("Claude Code 的状态栏配置已修改，请先卸载旧配置再安装。");
    }
    if (claude && original !== undefined && (original?.type !== "command" || typeof original.command !== "string")) {
      throw new Error("已有状态栏配置的类型不受支持，请保留其配置并手动合并。");
    }
    if (claude) settings.statusLine = { type: "command", refreshInterval: 2, ...original, ...(settings.statusLine?.command === status ? settings.statusLine : {}), command: status };
    if (!saved) {
      ownership = { capture, ...(claude ? { status } : {}),
        ...(claude && original ? { original, interpreter: claudeInterpreter() } : {}) };
      await writeJson(sidecar, ownership, null);
    }
  } else if (claude && settings.statusLine?.command === saved.status) {
    if (saved.original === undefined) delete settings.statusLine;
    else settings.statusLine = saved.original;
  }
  try {
    await writeJson(file, settings, previous);
  } catch (error) {
    if (ownership && isDeepStrictEqual(await readJson(sidecar, null), ownership)) await rm(sidecar, { force: true });
    throw error;
  }
  if (action === "uninstall") await rm(sidecar, { force: true });
  console.log(file);
}

const [action, host, option, sessionId, ...extra] = process.argv.slice(2);
if (action === "clear" && ["claude", "codex", "antigravity"].includes(host)
  && !extra.length && ((option === "--all" && !sessionId) || (option === "--session" && sessionId?.trim()))) {
  try {
    const { clearRecords } = await import("./hooks/store.mjs");
    await clearRecords(host, sessionId);
    console.log(sessionId ? "已清空指定会话的命令透镜记录。" : "已清空此宿主的全部命令透镜记录。");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else if (["install", "uninstall"].includes(action) && ["claude", "codex", "antigravity"].includes(host)) {
  try {
    if (action === "uninstall" && host === "codex" && process.platform === "win32" && !option) {
      const { dataRoot } = await import("./hooks/store.mjs");
      const panelConfig = path.resolve(dataRoot, "codex-panel.json");
      if (existsSync(panelConfig)) {
        const { uninstallPanelService } = await import("./panel-service.mjs");
        await uninstallPanelService(panelConfig);
      }
    }
    await configure(host, action, option);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else {
  console.error("用法：node integrations/install.mjs install|uninstall claude|codex|antigravity [配置文件路径]");
  console.error("清理：node integrations/install.mjs clear claude|codex|antigravity --all | --session <会话 ID>");
  process.exitCode = 1;
}
