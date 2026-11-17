import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { explainCommand, mergeRules, parseRuleMarkdown } from "../app/src/core/explain.mjs";
import { splitPowerShell, tokenizePowerShell } from "../app/src/core/powershell.mjs";

const builtInMarkdown = await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8");
const builtIns = parseRuleMarkdown(builtInMarkdown, "builtin.md");

test("built-in rules parse and custom IDs override locally", () => {
  assert.ok(builtIns.some(({ id }) => id === "ps-get-content"));
  const custom = parseRuleMarkdown('```json\n{"version":1,"rules":[{"id":"ps-get-content","shell":"powershell","command":"Get-Content","summary":"自定义读取说明"}]}\n```');
  const rules = mergeRules(builtIns, custom);
  assert.equal(rules.find((rule) => rule.id === "ps-get-content").summary, "自定义读取说明");
  assert.throws(() => parseRuleMarkdown("```json\n{invalid}\n```"), /JSON 格式错误/);
  assert.throws(() => parseRuleMarkdown("```json\n{\"version\":1,\"rules\":[]}\n```\n```json\n{\"version\":1,\"rules\":[]}\n```"), /只能有一个/);
});

test("shared dictionary has unique matching keys and every rule is reachable", () => {
  const order = ["id", "shell", "command", "subcommand", "summary", "parameters", "switches", "effects", "examples", "source"];
  const keys = new Set();
  const ids = new Set();
  for (const rule of builtIns) {
    assert.ok(!ids.has(rule.id.toLowerCase()), rule.id);
    ids.add(rule.id.toLowerCase());
    assert.deepEqual(Object.keys(rule), order.filter((key) => Object.hasOwn(rule, key)), rule.id);
    const shells = rule.shell === "any" ? ["pwsh", "bash"] : [rule.shell === "bash" ? "bash" : "pwsh"];
    for (const shell of shells) {
      const normalize = (value) => rule.shell === "powershell" ? value.toLowerCase() : value;
      const command = (shell === "pwsh" ? rule.command.toLowerCase() : rule.command).replace(/\.exe$/i, "");
      const key = [shell, command, rule.subcommand?.trim().replace(/\s+/g, " ") ?? ""].join(" ");
      assert.ok(!keys.has(key), key);
      keys.add(key);
      const parameters = new Set(Object.keys(rule.parameters ?? {}).map(normalize));
      const switches = new Set((rule.switches ?? []).map(normalize));
      assert.ok([...switches].every((name) => !parameters.has(name)), rule.id);
      const invocation = shell === "pwsh" && rule.command === "curl" ? "curl.exe" : rule.command;
      const sample = [invocation, rule.subcommand].filter(Boolean).join(" ");
      for (const example of [sample, ...(rule.examples ?? [])]) {
        assert.ok(explainCommand(example, shell, builtIns).ruleIds.includes(rule.id), `${rule.id}: ${example}`);
      }
    }
  }
  assert.match(builtInMarkdown, /\n {4}\{\n {6}"id": /);
});

test("aliases and version-sensitive parameters follow the recorded shell", () => {
  const explain = (source, shell) => explainCommand(source, shell, builtIns);
  assert.deepEqual(explain("ls; cat file.txt; sort; where Name -eq foo; ? { $_ }; % { $_ }", "pwsh").ruleIds, [
    "ps-get-child-item", "ps-get-content", "ps-sort-object", "ps-where-object", "ps-foreach-object",
  ]);
  assert.deepEqual(explain("ls; cat file.txt; sort", "bash").ruleIds, ["bash-ls", "bash-cat", "bash-sort"]);
  assert.deepEqual(explain("curl https://example.com", "powershell.exe").ruleIds, ["ps-invoke-webrequest"]);
  assert.deepEqual(explain("curl.exe https://example.com", "powershell.exe").ruleIds, ["curl"]);
  assert.deepEqual(explain("curl https://example.com", "pwsh").ruleIds, ["curl"]);
  assert.match(explain("curl https://example.com", "powershell").summary, /取决于 PowerShell 版本/);
  assert.match(explain("Get-Process -ComputerName test-host", "powershell.exe").summary, /远程计算机「test-host」/);
  assert.doesNotMatch(explain("Get-Process -ComputerName test-host", "pwsh").summary, /远程/);
  assert.doesNotMatch(explain("Get-Process -ComputerName test-host", "powershell").summary, /远程/);
  assert.match(explain("Test-Path -Include '*.txt' -Exclude '*.tmp'", "pwsh").summary, /包含模式「\*.txt」，排除模式「\*.tmp」/);
});

test("Git matches global options, nested commands and case-sensitive switches", () => {
  for (const shell of ["powershell.exe", "pwsh", "bash"]) {
    const result = explainCommand('git -C "示例仓库" status -sb; git diff --cached; git worktree list; git apply --check example.patch', shell, builtIns);
    assert.equal(result.summary, "读取 Git 工作区与暂存区状态，使用简短格式，包含分支信息；查看 Git 差异，查看已暂存的变更；列出 Git 工作树；检查 Git 补丁能否应用");
    assert.deepEqual(result.details, []);
    assert.doesNotMatch(explainCommand("git status -SB", shell, builtIns).summary, /简短/);
  }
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

test("explanation describes known PowerShell and keeps unknown shells untranslated", () => {
  const known = explainCommand("Get-Content -Path 'notes.txt' -Tail 4", "pwsh", builtIns);
  assert.equal(known.summary, "读取文件文本内容，路径「notes.txt」，读取末尾 4 行");
  assert.deepEqual(known.details, []);
  assert.equal(explainCommand("Get-Content notes.txt", null, builtIns).summary, "");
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
  assert.equal(explain("Invoke-Example 'sample'").summary, "Invoke-Example 词典未定义");
  assert.equal(explain("git imaginary; git imaginary").summary, "git imaginary 词典未定义；git imaginary 词典未定义");
  assert.deepEqual(explain("Invoke-Example").details, []);
  assert.equal(explain('& "$command"').summary, "动态调用，目标由变量决定");
  assert.equal(explain('& "$(Get-Command git)"').summary, "动态调用，目标由表达式决定");
  assert.equal(explain('Get-Content "$(Write-Output "a;b")"; git status').summary, "读取文件文本内容；读取 Git 工作区与暂存区状态");
  assert.match(explain("Get-Content a.txt | Select-String 'one two' && Remove-Item a.txt -WhatIf").summary,
    /读取文件文本内容.* → 在文本中查找匹配的行.*匹配「one two」；若成功，删除文件或目录.*仅预演/);
});

test("PowerShell treats complete top-level statements as units", () => {
  const script = `# comment
param([string]$value)
if ($value)
{ git status }
elseif ($other) { git diff }
else { git log }
try { git status }
catch { throw }
finally { git log }
do { git status }
until ($value)
foreach ($x in $items) { git status }
function example { return 1 }
exit 0`;
  const result = explainCommand(script, "pwsh", builtIns);
  assert.equal(result.summary, "声明脚本参数；按条件分支；捕获并处理异常；重复执行直到条件成立；遍历集合；定义函数；退出 PowerShell");
  assert.deepEqual(result.ruleIds, []);
  assert.match(explainCommand('("汉" * 3000); "末尾"', "pwsh", builtIns).summary, /无法可靠识别/);
});

test("Git Bash handles quoted words, expansions, redirection and conditional lists", () => {
  const rules = [
    { id: "git-status", shell: "any", command: "git", subcommand: "status", summary: "查看状态" },
    { id: "git-worktree-list", shell: "any", command: "git", subcommand: "worktree list", summary: "列出工作树" },
    { id: "cat", shell: "bash", command: "cat", summary: "读取文件" },
  ];
  const explain = (command) => explainCommand(command, "C:\\Program Files\\Git\\bin\\bash.exe", rules);
  assert.equal(explain('ROOT="$(printf "%s" a)"; git -C "$ROOT" status | cat > "a & b" &&\n# comment\ngit worktree list || git status').summary,
    "为 Bash 变量赋值；查看状态 → 读取文件，将输出写入「a & b」；若成功，列出工作树；若前面的条件链失败，查看状态");
  assert.equal(explain("if test -f a; then git status; else git worktree list; fi\nfor x in a b; do git status; done\nwhile test -f a; do git status; done").summary,
    "按条件分支；遍历列表；满足条件时循环");
  assert.equal(explain('cat <<EOF\ngit status\nEOF').ruleIds.length, 0);
});
