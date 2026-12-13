import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { explainFlatCommand, parseRuleMarkdown } from "../app/src/core/explain.mjs";

const rules = parseRuleMarkdown(await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8"), "built-in");
const cases = [
  ["$root=Join-Path $PWD 'dist'", /dist.*保存到 \$root/],
  ["$files=Get-ChildItem -File | Where-Object Length -gt 1024", /1024.*保存到 \$files/],
  ["$env:FOO='bar'", /环境变量.*FOO.*bar.*子进程/],
  ["$env:Path+=';C:\\Tools'", /追加.*Path.*Tools/],
  ["[int]$count=3", /int.*3.*\$count/],
  ["$global:count=3", /全局.*\$global:count/],
  ["${build-dir}='dist'", /dist.*\$\{build-dir\}/],
  ["$enabled=$true; $result=$null", /真.*\$enabled.*null.*\$result/],
  ["$items=@(1,2,3); $items+=4", /保存到 \$items.*追加.*4/],
  ["$count=1; $count+=2", /加上 2.*写回 \$count/],
  ["$count+=2", /相加或追加.*类型/],
  ["$count++", /\$count.*增加 1/],
  ["$old=$count++", /增加前.*\$old/],
  ["$new=++$count", /增加后.*\$new/],
  ["$value ??= 'default'", /null.*default.*PowerShell 7/],
  ["$a,$b=1,2", /1.*\$a.*2.*\$b/],
  ["$a,$b=1,2,3", /2.*3.*\$b/],
  ["$a,$b=1", /null.*\$b/],
  ["$a=$b=0", /0.*\$b.*\$a/],
  ["$config.port=8080", /port.*属性.*8080/],
  ["$items[0]=9", /第 1 个元素.*9/],
  ["$config['port']=8080", /键.*port.*8080/],
  ["$label=if($ok){'通过'}else{'失败'}", /\$ok.*通过.*失败.*\$label/],
  ["$saved=Invoke-Example", /Invoke-Example.*词典.*输出.*\$saved/],
  ["@'\nprint('a|b; c')\n'@ | python -", /多行文本.*Python.*标准输入.*脚本/],
  ['@"\nprint($value)\n"@ | py -3 -', /展开.*Python.*3.*脚本/],
  ["$code=@'\nprint(1)\n'@; $code | python -", /多行文本.*\$code.*Python.*脚本/],
  ["Get-Content -Raw script.py | python -", /script.py.*标准输入.*Python|script.py.*Python.*标准输入/],
  ["'console.log(1)' | node --input-type=module -", /标准输入.*ES module/],
  ["'const a =' | node --check -", /标准输入.*检查.*语法/],
  ["'Get-Date' | pwsh -NoProfile -Command -", /标准输入.*不加载 PowerShell 配置/],
  ["@'\n{\"a\":1}\n'@ | ConvertFrom-Json", /多行文本.*JSON.*对象/],
  ["python -c 'print(1)'", /执行内嵌 Python 代码/],
  ["node -p '1+1'", /计算并输出.*JavaScript/],
];
for (const [command, expected] of cases) test(`1.0.0 explains ${command}`, () => {
  assert.match(explainFlatCommand(command, "pwsh", rules).summaryLines.join("；"), expected);
});
test("1.0.0 script inputs respect modes, shell versions, and custom rules", () => {
  assert.match(explainFlatCommand("python - <<'PY'\nprint('a|b; c')\nPY", "bash", rules).summary, /Python.*脚本.*here-document/);
  assert.match(explainFlatCommand("python - <<< 'print(1)'", "bash", rules).summaryLines.join("；"), /临时 Python 脚本.*字符串/);
  assert.doesNotMatch(explainFlatCommand("python script.py", "pwsh", rules).summary, /标准输入/);
  assert.match(explainFlatCommand("$a ??= 1", "powershell-5.1", rules).summary, /不支持/);
  const custom = rules.map((r) => r.command === "python" ? { ...r, source: "user", summary: "用户 Python" } : r);
  assert.match(explainFlatCommand("'x' | python -", "pwsh", custom).summary, /用户 Python/);
  assert.ok(explainFlatCommand("$saved=Remove-Item file.txt", "pwsh", rules).effects.length);
});

test("multiline boundaries preserve script bodies and reject incomplete input", () => {
  for (const newline of ["\n", "\r\n"]) {
    const command = ["@'", "git status; rm x | python -", "'@near", "'@ | node --check -"].join(newline);
    const result = explainFlatCommand(command, "pwsh", rules);
    assert.match(result.summary, /多行文本.*检查语法/);
    assert.deepEqual(result.effects, []);
    assert.doesNotMatch(result.summary, /Git|删除/);
  }
  assert.match(explainFlatCommand("@'\nmissing end", "pwsh", rules).summary, /无法可靠识别/);
  assert.match(explainFlatCommand("python - <<'PY'\nmissing end", "bash", rules).summary, /无法可靠识别/);
  const bash = explainFlatCommand("node <<'JS' > result.txt\nconsole.log('rm file; git status');\nJS", "bash", rules);
  assert.match(bash.summary, /JavaScript.*脚本.*here-document.*result.txt/);
  assert.ok(bash.effects.some((effect) => effect.includes("result.txt")));
  assert.doesNotMatch(bash.summary, /删除|Git/);
});

test("compound operations preserve RHS effects and known types", () => {
  for (const [operator, verb] of [["-=", "减去"], ["*=", "乘以"], ["/=", "除以"], ["%=", "取余数"]]) {
    assert.match(explainFlatCommand(`$n=12; $n${operator}2`, "pwsh", rules).summary, new RegExp(`${verb}.*写回 \\$n`));
  }
  assert.match(explainFlatCommand("$s='a'; $s+='b'", "pwsh", rules).summary, /追加.*b/);
  assert.ok(explainFlatCommand("$x+=Remove-Item file.txt", "pwsh", rules).effects.length);
  assert.doesNotMatch(explainFlatCommand("$x | Where-Object Length -gt 4", "pwsh", rules).summary, /字节/);
  assert.doesNotMatch(explainFlatCommand("'a' | python file.py", "pwsh", rules).summary, /标准输入/);
  assert.match(explainFlatCommand("'data' | powershell -File -", "pwsh", rules).summaryLines.join("；"), /标准输入.*PowerShell.*-File/);
});
