import assert from "node:assert/strict";
import test from "node:test";
import { commandRecords } from "../integrations/records.mjs";
import { readFileSync } from "node:fs";
import { explainCommand, explainFlatCommand, parseRuleMarkdown } from "../app/src/core/explain.mjs";
import { readableExplanation, titleParts } from "../app/ui/assets/explanation.mjs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const rules = parseRuleMarkdown(read("../app/rules/builtin.md"), "built-in");
const fixtures = JSON.parse(read("fixtures/rules-110.json"));
function view(command, shell = "pwsh") {
  const result = explainCommand(command, shell, rules);
  const panel = readableExplanation(result);
  assert.ok(panel.summaryLines.every(line => typeof line === "string" && line.trim()));
  return { ...panel, heading:titleParts(panel).join(""), lines:panel.summaryLines.join("；") };
}

test("批量解释隔离异常，保留旧解释，失败后可重试", () => {
  for (const index of [0,1,2]) {
    let fails = true;
    const local = [...rules, {id:"demo",shell:"any",command:"demo", get summary() {
      if (fails) throw Error("synthetic");
      return "重试成功";
    }}];
    const events = [0,1,2].map(i=>({schemaVersion:1, type:"command.exited", rootSessionId:"s", sessionId:"s",
      commandId:String(i), rawCommand:i === index ? "demo" : "git status", shell:"bash", exitCode:0, output:"result",
      explanation:{summary:"旧说明",details:[],ruleVersion:13}}));
    assert.throws(()=>explainCommand("demo","bash",local),/synthetic/);
    const records = commandRecords("s",events,local);
    assert.equal(records.length,3);
    for (const r of records) {
      assert.equal(r.output,"result");
      assert.equal(r.status,"succeeded");
      if (r.command === "demo") {
        assert.equal(r.explanation.summary,"旧说明");
        assert.equal(r.ruleVersion,13);
      } else assert.match(r.explanation.summary,/改动/);
    }
    fails = false;
    assert.equal(commandRecords("s",events,local).find(r=>r.command === "demo").explanation.summary,"重试成功");
  }
});

const combinations = [];
for (const {command,id,shell} of fixtures) {
  if (shell !== "pwsh") continue;
  const rule = rules.find(r=>r.id === id);
  for (const flag of ["-Confirm","-WhatIf","-WhatIf:$preview"]) {
    if (!rule.switches?.some(s=>s.toLowerCase() === flag.split(":")[0].toLowerCase())) continue;
    const input = command + " " + flag;
    combinations.push(input);
    test(input, () => {
      const r = view(input);
      assert.ok(r.ruleIds.includes(id));
      assert.match(r.lines, flag === "-Confirm" ? /确认/ : /预演/);
      if (flag.includes("$")) {
        assert.doesNotMatch(r.lines, /不会实际/);
        assert.ok(r.effects.every(e=>e.includes("预演")));
      } else if (flag === "-WhatIf") assert.deepEqual(r.effects, []);
    });
  }
}
test("声明的确认与预演组合", () => assert.equal(combinations.length,36));
test("动态与显式开关、管道写入", () => {
  for (const input of ["Get-Content a | Out-File b -Append", "Add-Content b value"]) {
    assert.match(view(input + " -WhatIf:$true").lines, /不会实际追加/);
    assert.doesNotMatch(view(input + " -WhatIf:$false").lines, /预演/);
    assert.match(view(input + " -WhatIf:$mode").lines, /未启用预演.*追加.*b/);
    if (input.startsWith("Add-Content")) assert.match(view(input + " -Confirm:$ask").lines, /是否.*确认/);
  }
});
test("查找命令的详情按完整说明分行", () => {
  for (const flags of ["-Module demo", "-CommandType Function", "-Module demo -CommandType Function"]) {
    const r = view("Get-Command " + flags);
    assert.match(r.summaryLines[0], /查找.*命令信息/);
    assert.equal(r.summaryLines.length, 1 + flags.split(" ").length / 2);
    if (flags.includes("demo")) assert.match(r.lines,/demo/);
    if (flags.includes("Function")) assert.match(r.lines,/Function/);
  }
});
test("修订提交在底层与展示层保持一致", () => {
  for (const shell of ["bash","pwsh"]) for (const prefix of ["","git status; "]) {
    const cmd = prefix + "git commit --amend --no-edit --allow-empty";
    const r = view(cmd,shell);
    assert.match(r.heading,/修改.*提交/);
    for (const text of [r.lines,explainFlatCommand(cmd,shell,rules).summary]) {
      assert.match(text,/修改最近一次.*提交.*沿用.*说明/);
      assert.doesNotMatch(text,/新建/);
    }
    assert.match(r.lines,/允许没有/);
    assert.match(view("git commit -m demo",shell).lines,/新建.*demo/);
  }
});

for (const [shell, samples] of Object.entries({
  pwsh:[
    ["$count=5",/5.*count/], ["[int]$count=3",/int.*3.*count/],
    ["$items=@(1,2,3)",/3 项.*items/], ["$items[0]=9",/第 1 个元素.*9/],
    ["$config.port=8080",/port 属性.*8080/], ['$env:ROOT="$PWD/work"',/ROOT.*当前.*work/],
    ["$env:X=Get-Content a.txt",/读取.*a.txt.*环境变量 X/],
    ["$code=$LASTEXITCODE; exit $code",/外部程序.*退出码.*code.*code.*退出/],
    ["if ($count -gt 0) { Get-Content a.txt }",/count.*大于.*0.*读取.*a.txt/],
    ["foreach ($f in $files) { Get-Content $f }",/逐.*files.*读取/],
    ["some-tool --version *> out.log",/some-tool.*各.*流.*out.log.*覆盖/],
  ],
  bash:[
    ["MODE=fast npm test",/临时.*MODE.*fast.*测试/],
    ["if [ -f a.txt ]; then cat a.txt; fi",/a.txt.*普通文件.*读取/],
    ['for f in *.js; do cat "$f"; done',/匹配.*\*\.js.*读取/],
    ["grep -q error log || exit 1",/静默.*非零.*退出.*1/],
    ["pnpm exec eslint --fix src",/ESLint.*src.*修复/],
    ["npm run build -- --mode production",/build.*转发.*--mode production/],
    ["git config --global user.name Demo",/全局.*提交用户名.*Demo/],
    ["chmod 755 run.sh",/所有者.*读.*写.*执行.*组.*其他/],
    ["jq '.items | map(.id)' data.json",/items.*各.*id.*数组/],
    ["bash -c 'rm temp.txt'",/删除.*temp.txt/],
    ['python -c "print(1+2)"',/1 加 2.*输出/],
    ['node -e "console.log(process.cwd())"',/输出.*当前工作目录/],
  ],
})) for (const [command, facts] of samples) test(shell + " " + command, () => assert.match(view(command,shell).lines, facts));

test("DSH 安装、临时配置与日志按执行顺序说明", () => {
  const settings = [
    '$env:DSH_HOME="$PWD\\demo-profile"',
    "$env:DSH_TELEMETRY_MODE='DISABLED'",
    '$env:npm_config_store_dir="$env:DSH_HOME\\store"',
    "$env:GIT_TERMINAL_PROMPT='0'",
    "$env:GIT_CONFIG_COUNT=1",
    "$env:GIT_CONFIG_KEY_0='credential.helper'",
    "$env:GIT_CONFIG_VALUE_0=''",
  ];
  const install = "dsh plugin --profile headless add --ignore-scripts --package-import-method=copy https://github.com/TaugXn/CommandLens *> demo-install.log";
  const command = [...settings,install,"$code=$LASTEXITCODE","Get-Content demo-install.log -Tail 14","exit $code"].join("\n");
  const r = view(command);
  for (const word of ["GitHub","headless","DSH","命令透镜","安装"]) assert.ok(r.heading.includes(word));
  assert.match(r.lines,/当前目录.*demo-profile.*遥测.*缓存.*终端.*临时配置.*credential.helper.*空字符串.*添加插件.*跳过.*复制.*各输出流.*覆盖.*退出码.*末尾 14 行.*code.*退出/);
  assert.match(r.effects.join(" "),/当前进程.*子进程.*网络.*插件.*覆盖.*log/);
  assert.doesNotMatch(r.lines,/已安装|已隔离/);
  for (const partial of [settings.slice(0,-1),[...settings,settings[4]],settings.map(s=>s.replace("COUNT=1","COUNT=$n")),
    settings.map(s=>s.replace("KEY_0","KEY_1")),settings.map(s=>s.replace("VALUE_0=''","VALUE_0=$x"))]) {
    assert.doesNotMatch(view([...partial,install].join("; ")).lines,/临时配置/);
  }
  const pipe = view([...settings.slice().reverse(),install.split(" *>")[0] + " | Out-File demo.log -Append"].join("; "));
  assert.match(pipe.heading,/安装.*headless/);
  assert.match(pipe.lines,/临时配置.*添加插件.*追加.*demo.log/);
  assert.match(pipe.effects.join(" "),/追加.*demo.log/);
  const conditional = view([...settings.slice(0,-1),"if ($ok) {" + settings.at(-1) + "}",install].join("; "));
  assert.doesNotMatch(conditional.lines,/临时配置/);
  const other = view(install.replace("headless","sample").replace("TaugXn/CommandLens","Example/Demo").replace("*>","*>>"));
  assert.match(other.heading,/Demo.*sample/);
  assert.match(other.lines,/追加.*demo-install.log/);
  assert.doesNotMatch(other.lines,/命令透镜|覆盖/);
  const own = {id:"mine",shell:"any",command:"dsh",summary:"个人工具"};
  assert.match(explainCommand(install,"pwsh",[own,...rules]).summary,/个人工具/);
});

test("敏感值及重复引用不进入解释，普通文件名保留", () => {
  for (const [shell, command] of [
    ["pwsh","$x='sample-478'; $y=$X; $env:API_TOKEN=$y; Get-Content notes.txt; Write-Output sample-478"],
    ["pwsh",'if ($password -eq "sample-478") { Set-Content notes.txt sample-478 }'],
    ["bash","export SECRET='sample-478'; echo sample-478 > notes.txt"],
    ["bash","npm run build -- --token sample-478; cat notes.txt"],
  ]) {
    const r = view(command,shell);
    assert.doesNotMatch(JSON.stringify([r,explainFlatCommand(command,shell,rules)]),/sample-478/);
    assert.match(r.lines,/已隐藏/);
    assert.match(r.lines,/notes.txt/);
  }
});

test("类型、来源、条件和变量失效", () => {
  assert.match(view("$a=1; $A+=2").lines,/加上 2/);
  assert.match(view("$a=@(2,3); $A+=4").lines,/追加元素 4/);
  assert.match(view("if (-not (Test-Path -LiteralPath $obj.Paths[2].Value -PathType Leaf)) {throw 'missing'}").lines,/Paths\[2\].Value.*不存在或不是文件.*停止/);
  assert.match(view("$n=3; $copy=$N; $copy+=7").lines,/加上 7/);
  assert.match(view("$x=1..20").lines,/1 到 20.*整数序列/);
  assert.match(view("$env:PATH+=';C:\\Tools'").lines,/搜索路径.*追加.*Tools/);
  assert.match(view("$env:OUT=Get-Content input | Select-Object -First 2").lines,/input.*前 2.*管道最终.*环境变量 OUT/);
  assert.match(view("A=one B=$A npm test","bash").lines,/A.*one.*B.*\$A.*展开/);
  assert.match(view('a=old; export a=new; cat "$a"',"bash").lines,/读取 new/);
  assert.match(view("for ($i=0;$i -lt 3;$i++){ Get-Content a }").lines,/小于 3.*加一/);
  assert.match(view("if ($a -cne 'X' -and $b -gt 0) { Get-Content a }").lines,/不等于.*区分大小写.*且.*大于/);
  assert.match(view("git -c color.ui=auto status").lines,/本次.*color.ui=auto/);
  assert.doesNotMatch(view("Remove-Item -Unknown maybe -WhatIf:$p").heading,/maybe/);
});

test("嵌套调用保留用户规则和命令边界", () => {
  const own = {id:"mine",shell:"bash",command:"rm",summary:"自定义清理",effects:["自定义影响"]};
  for (const input of ["bash -c 'rm old'", "xargs rm", "find src -exec rm {} \\;"]) {
    const r = explainCommand(input,"bash",[own,...rules]);
    assert.match(r.summaryLines.join(" "),/自定义清理/);
    assert.ok(r.effects.includes("自定义影响"));
    assert.match(view(input,"bash").lines,/删除/);
  }
  assert.doesNotMatch(view('bash -c "rm $path"',"bash").lines,/删除/);
  assert.match(view("pwsh -Command 'Get-Content example'").lines,/读取 example/);
  assert.match(view('cmd /c "del temp.txt"').lines,/删除 temp.txt/);
  assert.match(view("'Get-Date' | pwsh -NoProfile -Command -").lines,/标准输入.*日期/);
  assert.match(view("Get-Content code.ps1 | pwsh -Command -").lines,/code.ps1.*标准输入.*未确定/);
  assert.match(view("if [[ $path == *.js ]]; then cat file; fi","bash").lines,/匹配模式.*\.js/);
  assert.match(view("node -p '17+4'","bash").lines,/17 加 4.*输出/);
});
