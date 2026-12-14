import { access, constants, realpath, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { once } from "node:events";

export const ruleActions = ["builtin", "custom", "reload"];

export function ruleInfo({ ok, error, paths, rules }) {
  return { ok, error, paths, count: rules.length };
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
  if (action === "reload") return ruleInfo(await files.load());
  let path = files.paths[action];
  try {
    path = await files.openPath(action);
    if (process.platform === "win32") {
      path = await realpath(path);
      if (!(await stat(path)).isFile()) throw new Error("规则路径必须是普通文件。");
      await access(path, constants.R_OK);
    }
    await open(path);
    return { ok: true, path };
  } catch (error) {
    return { ok: false, error: error.message, path };
  }
}
