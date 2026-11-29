import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseRuleMarkdown } from "../app/src/core/explain.mjs";
import { createRuleFiles } from "../app/src/core/rule-files.mjs";

export function userDataRoot() { return process.env.COMMANDLENS_DATA_DIR || path.join(process.env.LOCALAPPDATA || homedir(), "CommandLens"); }
let queue = Promise.resolve();

export function loadUserRules(replace = false) {
  const pending = queue.then(async () => {
    const directory = path.join(userDataRoot(), "rules");
    await mkdir(directory, { recursive: true });
    const defaults = parseRuleMarkdown(await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8"), "built-in");
    const files = createRuleFiles(directory, defaults);
    const cache = path.join(directory, "last-valid.json");
    try {
      let result;
      try { result = await files.load(replace); }
      catch (error) { if (error.code !== "EEXIST") throw error; result = await files.load(replace); }
      const temporary = `${cache}.${randomUUID()}.tmp`;
      await writeFile(temporary, JSON.stringify(result.rules));
      await rename(temporary, cache);
      return { ...result, ok: true, path: files.path, count: result.rules.length };
    } catch (error) {
      let rules = defaults;
      try {
        const saved = JSON.parse(await readFile(cache, "utf8"));
        // Validate persisted rules with the same schema; preserve source/edited metadata.
        parseRuleMarkdown('```json\n' + JSON.stringify({ version: 1, rules: saved.map(({ source, edited, ...rule }) => rule) }) + '\n```');
        rules = saved;
      } catch { /* First load can only fall back to bundled defaults. */ }
      return { ok: false, error: error.message, rules, path: files.path, count: rules.length };
    }
  });
  queue = pending.catch(() => {});
  return pending;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const action = process.argv[2] ?? "reload";
  if (!["path", "reload", "update-defaults"].includes(action)) throw new Error("用法：node integrations/user-rules.mjs path|reload|update-defaults");
  const { rules, ...result } = await loadUserRules(action === "update-defaults");
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
