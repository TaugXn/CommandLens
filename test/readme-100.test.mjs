import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { explainCommand, mergeRules, parseRuleMarkdown } from "../app/src/core/explain.mjs";

test("custom dictionary examples validate and produce the documented translations", async () => {
  const text = await readFile(new URL("../docs/DICTIONARY.md", import.meta.url), "utf8");
  const example = JSON.parse(text.match(/```json\s*([\s\S]*?)```/)[1]);
  const custom = parseRuleMarkdown('```json\n' + JSON.stringify({ version: 1, rules: example }) + '\n```', "readme");
  const defaults = parseRuleMarkdown(await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8"), "built-in");
  const rules = mergeRules(defaults, custom);
  assert.equal(explainCommand("project-check", "pwsh", rules).summary, "运行项目自定义检查");
  assert.equal(explainCommand("git status", "bash", rules).summary, "查看项目当前改动");
  assert.equal(explainCommand("Get-Content -Path notes.txt -Tail 5", "pwsh", rules).summary, "读取项目文本，路径「notes.txt」，读取末尾 5 行");
});
