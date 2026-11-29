import { checkRelease, CURRENT_VERSION } from "../app/src/core/releases.mjs";
import { loadUserRules } from "./user-rules.mjs";
import { updateHost } from "./update.mjs";

let updating;
export async function control(host, action) {
  if (!["codex", "claude"].includes(host)) throw new Error("未知宿主。");
  if (action === "version") return { version: CURRENT_VERSION };
  if (action === "check") return checkRelease();
  if (action === "rules" || action === "update-defaults") {
    const { rules, ...result } = await loadUserRules(action === "update-defaults");
    return result;
  }
  if (action === "update") {
    if (updating) throw new Error("正在更新，请等待完成。");
    updating = updateHost(host);
    try { return await updating; } finally { updating = undefined; }
  }
  throw new Error("未知操作。");
}
