import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { explainCommand, parseRuleMarkdown } from "../app/src/core/explain.mjs";
import { filePresentation } from "../app/src/core/file-ops.mjs";
import { readableExplanation, titleParts } from "../app/ui/assets/explanation.mjs";
import { commandRecords } from "../integrations/records.mjs";

const rules = parseRuleMarkdown(await readFile(new URL("../app/rules/builtin.md",import.meta.url),"utf8"),"built-in");
const run = (cmd,shell = "pwsh") => explainCommand(cmd,shell,rules);
const text = r => [r.summary,...r.summaryLines,...r.effects].join("\n");

for (const shell of ["pwsh","powershell-5.1"]) {
  test(shell + " 读取、文本操作及静态调用的边界", () => {
    const explain = cmd=>text(run(cmd,shell));
    const read = "$data=Get-Content other.md -Raw; ";
    assert.match(explain(read + "$data.Replace('xx','yy')"),/other.md.*内存.*xx.*yy.*保持不变/);
    assert.match(explain(read + "$data.Replace('xx','yy') | Set-Content out.md"),/替换[\s\S]*写入.*out.md/);
    assert.match(explain(read + "$data -match 'hello'"),/是否.*hello/);
    assert.match(explain("$data='x:y'; $data.Split(':')"),/x:y.*「:」/);
    assert.match(explain("[int]$number"),/尝试.*整数/);
    assert.match(explain("(Get-Date).AddDays(12)"),/12 天后/);
    assert.match(explain("$s.Trim().ToLower()"),/首尾.*小写/);
    const resolve = "(Resolve-Path 'dir/a (1).md').Path";
    assert.match(explain(resolve),/完整路径/);
    assert.match(explain("[Console]::Write([System.IO.File]::ReadAllText(" + resolve + "))"),/读取 dir\/a \(1\).md 的全部内容并输出到终端/);
    assert.match(explain("[IO.File]::ReadAllText($missing)"),/目标文件未确定/);
    for (const cmd of ["[Console]::Write('log.txt')","[Unknown]::ReadAllText('a.txt')","[Console]::Write(" + resolve + ")"])
      assert.doesNotMatch(explain(cmd),/读取|写入/);
    assert.match(explain("if (-not (Test-Path input)) {throw 'missing'}; Set-Content result data"),/写入 result.*覆盖.*检查通过后/);
    assert.match(explain("throw 'bad'"),/停止/);
  });

  test(shell + " 文档检查追踪来源和失败分支", () => {
    const cmd = "$raw = Get-Content -Raw guide.md; $refs = [regex]::Matches($raw, '\\]\\(([^)#]+)(?:#[^)]+)?\\)'); " +
      "foreach ($item in $refs) {if (-not (Test-Path -LiteralPath $item.Groups[1].Value -PathType Leaf)) {throw $item.Value}}; " +
      '"checked: $($refs.Count)"; ' + "if ($raw -match 'TODO') {throw '未完成'}; 'passed'";
    const view = run(cmd,shell);
    assert.match(view.summary,/检查 guide.md.*链接/);
    assert.match(view.summaryLines.join(" "),/提取.*指向.*停止.*链接数量.*未完成.*停止.*通过后.*passed/);
    assert.doesNotMatch(text(view),/\$|旧方案|具体计算未知/);
    assert.doesNotMatch(text(run(cmd.replace('"checked:', '$refs=0; "checked:'),shell)),/链接数量/);
    assert.doesNotMatch(text(run(cmd.replace("throw $item.Value","'file missing'"),shell)),/报错并停止/);
    assert.match(run(cmd.replace("'passed'","Set-Content result ok"),shell).summary,/写入 result.*检查通过后/);
  });
}

test("Bash 的参数展开、逐项和分批调用", () => {
  const bash = cmd=>text(run(cmd,"bash"));
  assert.match(bash('echo "${name##*/}"'),/最后一个斜杠.*没有斜杠.*原文/);
  for (const prefix of ["","name=''; "]) assert.match(bash(prefix + 'printf "%s" "${name:-empty}"'),/空.*empty.*保留原值/);
  assert.match(bash("find src -name '*.log' -exec wc -l {} \\;"),/逐个.*wc.*行数/);
  assert.match(bash("find src -name '*.log' | xargs wc -l"),/分批.*wc.*行数/);
  assert.match(bash("cat <(grep keyword log)"),/log.*keyword[\s\S]*cat 输出/);
});

for (const shell of ["pwsh","bash"]) test(shell + " 脚本调用和未执行代码", () => {
  const py = s=>text(run('python -c "' + s + '"',shell));
  const js = s=>text(run('node -e "let io=require(\'fs\'); ' + s + '"',shell));
  assert.match(py("open('demo','r+').write('ok')"),/覆盖开头.*读写.*不清空.*ok/);
  assert.doesNotMatch(py("open('demo','r+')"),/写入|覆盖/);
  for (const [mod,name] of [["import pathlib","pathlib.Path"],["from pathlib import Path as T","T"]]) {
    assert.doesNotMatch(py(mod),/读取/);
    assert.match(py(mod + "; " + name + "('demo').read_text()"),/读取 demo/);
  }
  assert.doesNotMatch(py("from pathlib import Path as T; T=other; T('demo').read_text()"),/读取/);
  const path = "from pathlib import Path; ";
  assert.match(py(path + "rows=Path('demo').read_text().splitlines(); print(len(rows))"),/按行拆分.*输出行数/);
  assert.match(py(path + "list(Path('dir').glob('*.js'))"),/收集.*dir.*当前层.*\.js.*路径/);
  assert.match(py(path + "[p.name for p in Path('dir').iterdir() if p.is_file()]"),/文件名.*保留文件/);
  assert.match(py(path.trim().slice(0,-1) + "\nfor v in Path('dir').glob('*.js'):\n    print(v.name)"),/逐个输出名称/);
  assert.match(py(path + "Path('demo').stat().st_size"),/大小.*字节/);
  assert.match(py("import os; os.rename('a','b')"),/重命名 a 为 b/);
  assert.match(js("io.existsSync('demo')"),/是否存在/);
  assert.match(js("io.statSync('demo').size"),/大小.*字节/);
  assert.match(js("if(ready) io.unlinkSync('demo')"),/删除 demo.*仅当/);
  assert.match(js("io.copyFileSync('a','b')"),/复制 a 到 b.*覆盖/);
  assert.match(js("io.copyFileSync('a','b',io.constants.COPYFILE_EXCL)"),/复制 a 到 b.*同名时失败/);
  assert.match(js("io.renameSync('a','b')"),/重命名 a 为 b/);
  const fn = "(async()=>{await io.promises.readFile('demo')})";
  assert.match(js(fn+"()"),/读取 demo/);
  assert.doesNotMatch(js(fn),/读取 demo/);
  assert.doesNotMatch(js("io=other; io.unlinkSync('demo')"),/删除/);
  assert.doesNotMatch(js("console.log('io.unlinkSync(1)')"),/删除/);
});

test("归档输出与搜索、重定向", () => {
  for (const shell of ["pwsh","bash"]) {
    for (const cmd of ["tar -xOf data.tar","tar -x -O -f data.tar"]) {
      const r = run(cmd + (shell === "bash" ? " | grep TODO" : " | Select-String TODO"),shell);
      assert.match(r.summary,/搜索 data.tar 压缩包内.*TODO/);
      assert.deepEqual(r.effects,[]);
      assert.match(run(cmd + " > out",shell).summary,/写入 out.*覆盖/);
      assert.match(run(cmd + " >> out",shell).summary,/追加 out/);
    }
    assert.match(run("tar -tf data.tar",shell).summary,/查看/);
    assert.match(text(run("tar -xf data.tar -C dest",shell)),/解压.*dest[\s\S]*写入/);
  }
});

test("搜索词和范围分离，旧记录保留原文和状态", () => {
  assert.match(run("Select-String -Path x -Pattern '^## ','^\\d\\. '").summary,/二级标题或以一位数字/);
  assert.match(run("rg -F 'a|b' x").summary,/“a\|b”/);
  assert.match(text(run("rg -F 'c.js' c.js -g '!c.js'")),/在 c.js 中查找“c.js”，排除名为 c.js/);
  const cmd = "rg -n 'one|two|three|four' sample.md";
  const ranges = "; Get-Content sample.md | Select-Object -Skip 2 -First 5";
  assert.match(run(cmd+ranges.repeat(3)).summary,/三段/);
  const explanation = {ruleVersion:12,label:"搜索",summary:"搜索 y",display:{name:"y",pattern:"a|b",lines:[]},summaryLines:["在 y 中查找上方条件"]};
  const event = {schemaVersion:1,sessionId:"x",rootSessionId:"x",commandId:"c",startedAt:Date.now(),type:"command.exited",exitCode:2,output:"out",shell:"pwsh",rawCommand:cmd,explanation};
  for (const variant of [{},{commandTruncated:true},{shell:"auto"}]) {
    const [row] = commandRecords("x",[{...event,...variant}],rules);
    assert.equal(row.fullCommand,cmd);
    assert.equal(row.exitCode,2);
    assert.equal(row.output,"out");
    const view = readableExplanation(row.explanation);
    assert.doesNotMatch(text({...view,effects:[]}),/上方条件|a\|b|one\|two/);
    assert.match(view.summary,variant.shell || variant.commandTruncated ? /y/ : /sample.md/);
  }
  assert.ok(readableExplanation({...explanation,summaryLines:[]}).summaryLines[0]);
});

test("去重文件数，保留每次操作和备注", () => {
  const view = (...actions)=>filePresentation(actions.map(([path,action,note])=>({path,action,note})));
  const row = view(["a","modify"],["a","delete"]);
  assert.equal(row.count,1);
  assert.deepEqual(row.items.map(i=>i.action),["modify","delete"]);
  assert.equal(titleParts(row).join(""),"修改后删除 1 个文件");
  assert.equal(view(["a","modify"],["b","modify"]).summary,"修改 2 个文件");
  assert.equal(view(["a","create"],["b","modify"]).summary,"新建 1 个、修改 1 个文件");
  assert.equal(view(["a","modify","备注"]).summary,"修改 a");
});
