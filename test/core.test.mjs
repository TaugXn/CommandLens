import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { explainCommand, mergeRules, parseRuleMarkdown } from "../app/src/core/explain.mjs";
import { splitPowerShell, tokenizePowerShell } from "../app/src/core/powershell.mjs";

const builtInMarkdown = await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8");
const builtIns = parseRuleMarkdown(builtInMarkdown, "builtin.md");

test("built-in rules parse and custom IDs override locally", () => {
  assert.equal(builtIns.length, 33);
  const custom = parseRuleMarkdown('```json\n{"version":1,"rules":[{"id":"ps-get-content","shell":"powershell","command":"Get-Content","summary":"自定义读取说明"}]}\n```');
  const rules = mergeRules(builtIns, custom);
  assert.equal(rules.find((rule) => rule.id === "ps-get-content").summary, "自定义读取说明");
  assert.throws(() => parseRuleMarkdown("```json\n{invalid}\n```"), /JSON 格式错误/);
  assert.throws(() => parseRuleMarkdown("```json\n{\"version\":1,\"rules\":[]}\n```\n```json\n{\"version\":1,\"rules\":[]}\n```"), /只能有一个/);
});

test("PowerShell splitter keeps pipelines and here-string terminator suffix", () => {
  const groups = splitPowerShell("$body = @'\nline one\n'@; $code | Out-File script.js; node script.js");
  assert.equal(groups.length, 3);
  assert.deepEqual(groups.map((group) => group.stages.length), [1, 2, 1]);
  assert.deepEqual(splitPowerShell("Get-ChildItem |\n Select-String x")[0].stages, ["Get-ChildItem", "Select-String x"]);
});

test("PowerShell tokenization preserves literal hash paths and ignores comment text", () => {
  const tokens = tokenizePowerShell("Get-Content foo#bar.txt # comment\n-Tail 2");
  assert.deepEqual(tokens.map((token) => token.value), ["Get-Content", "foo#bar.txt", "-Tail", "2"]);
  const groups = splitPowerShell("Get-Content foo#bar.txt # comment\nGet-Content next.txt");
  assert.equal(groups.length, 2);
});

test("explanation describes known PowerShell and marks other shells unsupported", () => {
  const known = explainCommand("Get-Content -Path 'notes.txt' -Tail 4", "pwsh", builtIns);
  assert.equal(known.summary, "读取文件文本内容，路径「notes.txt」，读取末尾 4 行");
  assert.deepEqual(known.details, []);
  const unsupported = explainCommand("Get-Content notes.txt", "bash", builtIns);
  assert.match(unsupported.summary, /当前不解析/);
});

test("attached interpreter inline code is never copied into explanation details", () => {
  const explanation = explainCommand('node --eval="const attachedSecret = 42"', "pwsh", builtIns);
  assert.match(explanation.summary, /外层调用/);
  assert.doesNotMatch(JSON.stringify(explanation), /attachedSecret|42/);
});

test("quoted switch-shaped values remain positional text", () => {
  const explanation = explainCommand("Get-Content '-Raw'", "pwsh", builtIns);
  assert.match(explanation.summary, /路径「-Raw」/);
  assert.doesNotMatch(explanation.summary, /作为单个字符串读取/);
});

test("summaries distinguish unknown names, dynamic expressions, and known switches", () => {
  const explain = (command) => explainCommand(command, "powershell", builtIns);
  assert.equal(explain("Get-ChildItem -Force").summary, "列出目录内容，包含隐藏项");
  assert.equal(explain("Get-ChildItem -Force:$false").summary, "列出目录内容");
  assert.equal(explain("Get-Content -Path:'file name.txt' -Tail:2").summary, "读取文件文本内容，路径「file name.txt」，读取末尾 2 行");
  assert.doesNotMatch(explain('Get-Content -Path "$env:USERPROFILE/notes.txt"').summary, /USERPROFILE/);
  assert.equal(explain("Write-Host 'sample'").summary, "Write-Host 未定义");
  assert.equal(explain("ping -n 2 127.0.0.1; ping 127.0.0.1").summary, "ping 未定义");
  assert.deepEqual(explain("ping -n 2 127.0.0.1").details, []);
  assert.equal(explain('& "$command"').summary, "无法可靠识别命令名");
  assert.match(explain("Get-Content a.txt | Select-String 'one two' && Remove-Item a.txt -WhatIf").summary,
    /读取文件文本内容.* → 在文本中查找匹配的行.*匹配「one two」，成功后再删除文件或目录.*仅预演/);
});
