import { existsSync, lstatSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Only the packaged entry stubs import this module. Resolve one immutable
// installation per process, including all later dynamic imports and assets.
const root = fileURLToPath(new URL("../", import.meta.url));
export const slots = path.join(root, ".commandlens");
export const pointer = path.join(slots, "active.json");

export function selection() {
  if (!existsSync(pointer)) return { root };
  if (!lstatSync(slots).isDirectory() || !lstatSync(pointer).isFile()) throw new Error("更新目录或版本记录不是普通文件。");
  let active;
  try { active = JSON.parse(readFileSync(pointer, "utf8")); }
  catch { return { root }; }
  if (!active) return { root };
  for (const entry of [active, active.previous]) {
    if (!entry || !/^program-[a-zA-Z0-9]{6}$/.test(entry.slot)) continue;
    const dir = path.join(slots, entry.slot);
    try {
      if (lstatSync(dir).isDirectory() && JSON.parse(readFileSync(path.join(dir, "release.json"), "utf8")).version === entry.version &&
          ["install", "panel", "codex-mcp", "hooks/capture", "hooks/statusline"].every(name =>
            lstatSync(path.join(dir, "integrations", name + ".main.mjs")).isFile()))
        return { root: dir, slot: entry.slot, version: entry.version };
    } catch { /* A missing committed tree must not break the original installation. */ }
  }
  return { root };
}

export async function start(name) {
  const current = selection();
  await import(pathToFileURL(path.join(current.root, "integrations", name + ".main.mjs")));
}
