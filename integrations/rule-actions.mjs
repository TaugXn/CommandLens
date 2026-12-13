import { spawn } from "node:child_process";
import { join } from "node:path";
import { once } from "node:events";

export const ruleActions = ["builtin", "custom", "reload", "replace"];

export function ruleInfo({ ok, error, paths, updateAvailable, rules, backup, conflicts }) {
  return { ok, error, paths, updateAvailable, count: rules.length, backup, conflicts };
}

async function editFile(file) {
  if (process.platform !== "win32") throw new Error("当前系统不支持直接启动 Windows 记事本。");
  const child = spawn(join(process.env.SystemRoot, "System32", "notepad.exe"), [file],
    { detached: true, stdio: "ignore" });
  await once(child, "spawn");
  child.unref();
}

export async function ruleAction(files, action, open = editFile) {
  if (!ruleActions.includes(action)) throw new Error("未知的词典操作。");
  if (action === "reload" || action === "replace") return ruleInfo(await files.load(action === "replace"));
  const path = files.paths[action];
  try {
    await open(await files.openPath(action));
    return { ok: true, path };
  } catch (error) {
    return { ok: false, error: error.message, path };
  }
}
