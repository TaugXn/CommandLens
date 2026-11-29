import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { builtinRules, mergeRules, parseRuleMarkdown } from "./dictionary.mjs";

const initialFile = '# DSH 用户规则\n\n在 rules 数组中添加规则；相同 id 覆盖随包规则。保存后在命令透镜中点击“重新加载”。\n\n```json\n{\n  "version": 1,\n  "rules": []\n}\n```\n';

export function createDshRuleLoader(profileDir) {
  const file = path.join(profileDir, "command-lens", "rules.md");
  let active = builtinRules, customCount = 0;
  return async () => {
    try {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, initialFile, { flag: "wx" }).catch((error) => {
        if (error.code !== "EEXIST") throw error;
      });
      if ((await stat(file)).size > 256 * 1024) throw new Error(`${file}: 规则文件不能超过 256 KiB。`);
      const custom = parseRuleMarkdown(await readFile(file, "utf8"), file);
      active = mergeRules(builtinRules, custom);
      customCount = custom.length;
      return { ok: true, path: file, rules: active, customCount };
    } catch (error) {
      return { ok: false, path: file, rules: active, customCount, error: error.message };
    }
  };
}
