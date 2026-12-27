import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { explainCommand, parseRuleMarkdown } from "../app/src/core/explain.mjs";

const read = file => readFile(new URL(file, import.meta.url), "utf8");
const rules = parseRuleMarkdown(await read("../app/rules/builtin.md"), "built-in");
const cases = JSON.parse(await read("fixtures/rules-110.json"));
const samples = JSON.parse(await read("fixtures/scenarios-110.json"));
const explain = (command, shell = "pwsh") => explainCommand(command, shell, rules);
const full = r => [...r.summaryLines, ...r.effects].join("；");

test("1.1.0 全量清单与随包规则一一对应", () => {
  assert.equal(new Set(cases.map(c=>c.id)).size, 223);
  assert.deepEqual(cases.map(c=>c.id).sort(), rules.map(r=>r.id).sort());
  assert.deepEqual(["powershell","any","bash"].map(s=>rules.filter(r=>r.shell === s).length), [75,102,46]);
});

for (const c of cases) test(`1.1.0 逐条翻译 ${c.id}`, () => {
  const rule = rules.find(r=>r.id === c.id);
  const shells = rule.shell === "any" ? ["bash","pwsh"] : rule.shell === "powershell" ? ["powershell.exe","pwsh"] : [c.shell];
  for (const shell of shells) {
    const r = explain(c.command, shell);
    assert.ok(r.ruleIds.includes(c.id), c.command);
    assert.equal(r.summary, c.summary, shell);
    assert.equal(r.label + " " + r.title, c.summary);
    assert.deepEqual(r.summaryLines, c.lines, shell);
    assert.deepEqual(r.effects, c.effects);
    assert.deepEqual(r.details, c.effects);
    const bash = shell === "bash";
    const wrapper = bash ? `if test -f ready; then ${c.command}; fi` : `if ($ready) { ${c.command} }`;
    const condition = bash ? "仅当 ready 存在且是普通文件时" : "仅当 $ready 成立";
    const scoped = explain(wrapper, shell);
    assert.equal(scoped.summary, `${c.summary}（${condition}）`);
    assert.deepEqual(scoped.summaryLines, c.lines.length > 1 ? [condition,...c.lines] : c.lines.map(l => condition + "，" + l));
    assert.deepEqual(scoped.effects, c.effects.map(l => condition + "，" + l));
    assert.doesNotMatch(r.summary, /[\r\n]|undefined|字面路径|标准输入|词典未定义/);
  }
});

for (const c of cases) for (const v of c.variants ?? []) {
  test(`1.1.0 规则变体 ${c.id} ${v.command}`, () => {
    const rule = rules.find(r => r.id === c.id);
    const shells = rule.shell === "any" ? ["bash","pwsh"] : rule.shell === "powershell" ? ["powershell.exe","pwsh"] : [c.shell];
    for (const shell of shells) {
      const r = explain(v.command, shell);
      assert.ok(r.ruleIds.includes(c.id), v.command);
      assert.equal(r.summary, v.summary, shell);
      assert.deepEqual(r.summaryLines, v.lines, shell);
      assert.deepEqual(r.effects, v.effects, shell);
    }
  });
}

for (const c of cases.filter(c => c.id.startsWith("git-"))) {
  test(`1.1.0 指定仓库范围 ${c.id}`, () => {
    const command = c.command.replace(/^git /, "git -C repo/subdir ");
    for (const shell of ["pwsh","bash"]) {
      const r = explain(command, shell);
      assert.ok(r.ruleIds.includes(c.id));
      if (c.id === "git-version") assert.equal(r.summary, "查看 Git 版本");
      else assert.match(full(r), /repo\/subdir/);
      assert.equal(r.label, c.summary.split(" ")[0]);
      assert.deepEqual(r.effects, c.effects);
    }
  });
}

const scenarios = [
  [/查找 FluentRead/, /main.*subtitle\|caption\|transcri/, /字幕|ErrorAction/],
  [/^运行 script.py$/, /Python.*script.py/, /标准输入/],
  [/模拟删除 a.txt.*成功时/, /a.txt.*one two.*预演.*不要求找到/, /已找到/],
  [/读取 当前文件夹内各文件的最后一行/, /逐个读取.*最后一行/, /FullName/],
  [/写入 result.csv.*同名时覆盖/, /\$rows.*CSV.*result.csv.*覆盖/],
  [/运行 内嵌 Python 脚本/, /Python/, /写入|读取/],
  [/运行 临时 Python 脚本/, /临时 Python/, /\$code/],
  [/读取 配置.json.*文件存在时/, /存在时.*配置.json.*否则.*不存在/],
  [/移动 a.txt 到 b.txt/, /a.txt.*移动.*b.txt/, /覆盖/],
  [/模拟删除 dist 及全部内容.*\$clean/, /\$clean.*预演.*dist.*全部内容.*不会实际删除/],
  [/Git 改动和工作目录，检查补丁/, /分支.*示例仓库.*准备提交.*工作树.*检查.*example.patch.*不修改/],
  [/检查 临时 JavaScript 脚本语法/, /只检查.*不执行/, /写入|运行脚本/],
  [/检查 Pandoc 和 Python 是否可用/, /Pandoc.*位置.*版本.*未找到.*Python.*位置.*内嵌 Python/, /docx|通过/],
  [/显示 一张 1 行 20 列/, /列1.*列20.*值1.*值20/, /写入|保存/],
  [/写入 项目说明.txt.*覆盖/, /C:\\Users\\Demo\\Desktop.*项目说明.txt.*覆盖.*路径.*大小.*字节/, /修改记录|操作示例/],
  [/校验.*0.7.0.*备份/, /校验不符.*已存在时停止.*\.local.*逐个.*hooks.json.*hooks.json.commandlens.json.*config.toml.*已存在/],
  [/出错时可能覆盖或删除配置/, /安装或后续检查出错.*各自有备份.*覆盖恢复.*仅当 hooks.json.commandlens.json 没有备份且仍存在时才删除.*报告原错误并终止/],
  [/安装 command-lens/, /校验.*备份.*解压.*uninstall codex.*install codex.*注册 MCP.*核对已有 MCP.*PreToolUse.*PostToolUse.*数量.*显示安装信息.*覆盖恢复/, /全部回滚|通过验收/],
];
for (const [i, [headline, detail, forbid]] of scenarios.entries()) test(`1.1.0 组合场景 ${i+1}`, () => {
  assert.equal(samples.length, 18);
  if (i===15 || i===16) assert.ok(samples[17].includes(samples[i]));
  const input = i===16 ? samples[17] : samples[i];
  const r = explain(input);
  assert.match(r.summary, headline);
  assert.match(full(r), detail);
  if (forbid) assert.doesNotMatch(full(r), forbid);
  assert.deepEqual(explain(input.replaceAll("\n", "\r\n")), r);
  if ([2,5,7,9,11,13].includes(i)) assert.deepEqual(r.effects, []);
});

test("1.1.0 组合场景替换变量、路径、分支、数量和版本", () => {
  const query = samples[0].replaceAll("$t","$tree").replaceAll("FluentRead","NewRepo").replace("main","develop").replace("caption","title");
  assert.match(full(explain(query)), /NewRepo.*develop.*subtitle.*title/);
  const table = samples[13].replaceAll("$cols","$range").replaceAll("$obj","$record").replace("1..20","3..8");
  assert.match(explain(table).summary, /1 行 6 列/);
  assert.match(full(explain(table)), /列3.*列8.*值3.*值8/);
  const install = samples[17].replaceAll("0.7.0","2.8.3").replaceAll("command-lens","other-app").replaceAll("install.mjs","setup.cjs").replaceAll("hooks.json","events.json").replaceAll("$archivePath","$zip").replaceAll("$file","$entry");
  const changed = explain(install);
  assert.match(changed.summary, /安装 other-app/);
  assert.match(full(changed), /2\.8\.3.*events.json.*setup.cjs.*MCP.*events.json.commandlens.json/);
  assert.doesNotMatch(full(changed), /0\.7\.0|command-lens|install\.mjs/);
  assert.doesNotMatch(full(explain("node 'install.mjs'")), /安装包|恢复|MCP/);
});

test("1.1.0 截图、文件名消歧、未知命令和重复读取", () => {
  const readRange = "Get-Content -LiteralPath 'app/src/core/powershell.mjs' | Select-Object -First 95";
  assert.equal(explain(readRange).summary, "读取 powershell.mjs 前 95 行");
  assert.match(full(explain(readRange)), /app\/src\/core\/powershell.mjs 前 95 行/);
  assert.equal(explain(readRange.replace("First 95","Last 5")).summary, "读取 powershell.mjs 末尾 5 行");
  const batch = ["rg -n 'foreach|if|try' app/src/core/powershell.mjs",readRange,...["explain.mjs","TODO.md","core.test.mjs"].map((p,i)=>`Get-Content ${p} | Select-Object -First ${[65,25,50][i]}`)].join("; ");
  const r = explain(batch);
  assert.equal(r.summary, "搜索 代码并读取 4 个文件的部分内容");
  assert.match(full(r), /foreach”或“if”或“try.*powershell.mjs 前 95.*explain.mjs 前 65.*TODO.md 前 25.*core.test.mjs 前 50/);
  assert.doesNotMatch(full(r), /循环|异常处理|选取对象/);
  assert.equal(explain("node '38张照片验收.cjs'").summary, "运行 38张照片验收.cjs");
  assert.equal(explain("Get-Content a/src/t.js; Get-Content b/src/t.js").summary, "读取 a/src/t.js、b/src/t.js");
  assert.equal(explain("unknown-tool x").summary, "调用 unknown-tool");
});

const fs = "const fs = require('node:fs'); ";
const node = code => `node -e "${code}"`;
const py = code => `python -c "${code}"`;
const file = "from pathlib import Path; ";
for (const [c, label, target, forbid] of [
  [py(file+"p=Path(r'D:\\work\\a.txt');p.write_text(text)"),"写入","a.txt（同名时覆盖）"],
  [py(file+"p=Path('dir');o=p/'child';(o/'new.txt').write_text(text)"),"写入","new.txt（同名时覆盖）"],
  [py(file+"Path('a.tmp').unlink()"),"删除","a.tmp"],
  [py(file+"Path('config.json').read_text()"),"读取","config.json"],
  [py(file+"Path('dir/a').write_bytes(data)"),"写入","a（同名时覆盖）"],
  [py("open('a.log','a').write(data)"),"追加","a.log",/覆盖/],
  [py("import os; os.listdir('src')"),"查看","src 文件夹中的内容"],
  [py(file+"p=Path('dir'); s=(p/'a.txt').read_text()"),"读取","a.txt"],
  [node(fs+"fs.readFileSync('config.json')"),"读取","config.json"],
  [node(fs+"fs.writeFileSync('out.txt','ok')"),"写入","out.txt（同名时覆盖）"],
  [node(fs+"fs.writeFileSync('out.txt','ok',{flag:'a'})"),"追加","out.txt",/覆盖/],
  [node(fs+"fs.appendFileSync('events.log',data)"),"追加","events.log",/覆盖/],
  [node(fs+"fs.readdirSync('src')"),"查看","src 文件夹中的内容"],
  [node(fs+"fs.writeFileSync('data',txt,{flag:'wx'})"),"新建","data",/覆盖/],
  [node(fs+"fs.writeFileSync('data',txt);other()"),"运行","含写入 data"],
  [samples[6].replace("print(1)",file+"Path('a.json').read_bytes()"),"读取","a.json"],
  ["@'\nfrom pathlib import Path\nfrom PIL import Image\nfor f in Path('images').glob('*.png'):\n    print(Image.open(f).size)\n'@ | python -","查看","images 文件夹中的图片尺寸"],
  [node("const {chromium}=require('playwright'); const b=await chromium.launch();const p=await b.newPage();await p.goto('https://example.org');await p.click('button');await p.screenshot({path:'a.png'})"),"打开","网页并点击、截图"],
]) test(`1.1.0 静态脚本 ${c}`,()=>{
  const r=explain(c);
  assert.equal(r.label,label);
  assert.ok(r.title.includes(target),r.title);
  if(forbid) assert.doesNotMatch(full(r),forbid);
  if(label==="打开") assert.match(full(r),/example.org.*button.*a.png.*覆盖/);
  if(target.includes("图片")) assert.match(full(r),/\*\.png/);
});

for(const c of [
  py(file+"p=Path('old');p=other;p.unlink()"), py("class Path: pass;Path('a').unlink()"),
  py("print('Path.read_text')"),py("Path('a').read_text()"),py("from pathlib import Path"),py("# open('x','w')"),
  py("def f(): open('x','w')"),node("function save(){require('node:fs').writeFileSync('out','x')}"),
  node(fs+"// fs.writeFileSync('x','v')"),node("fs.writeFileSync('x',data)"),node(fs+"fs.writeFileSync(target,data)"),
  node("const fs=require('fake'); fs.writeFileSync('x',data)"),node(fs+"const save=()=>fs.writeFileSync('x',data)"),
  node("p.goto('x');p.screenshot({path:'out'})"),node(fs+"fs=other;fs.writeFileSync('x',data)"),
  "'const fs=require(''fs''); fs.writeFileSync(''out'',data)' | node --check -",
  "python --version", "node --version", "@'\nfrom pathlib import Path\nx=\"\"\"\nPath('a').write_text(s)\n\"\"\"\n'@ | python -",
]) test(`1.1.0 脚本反例 ${c}`,()=>{
  const r=explain(c);
  assert.doesNotMatch(r.summary + full(r), /写入|追加|读取|截图|覆盖|打开网页|删除/);
  assert.deepEqual(r.effects,[]);
});

test("1.1.0 只追踪静态来源，赋值、条件、循环和未执行文本分开",()=>{
  assert.match(explain("$x='first.txt';$x='second.txt';Remove-Item $x").summary,/删除 second.txt/);
  assert.match(explain("$x=Set-Content a.txt text").summary,/写入 a.txt.*覆盖/);
  assert.match(explain("$x=Get-Content -Raw src.py;$x | python -").summary,/运行 src.py/);
  assert.match(explain("foreach ($f in $files) { Remove-Item $f -WhatIf }").summary,/模拟删除.*逐项.*files/);
  assert.match(explain("git status || Remove-Item tmp").summary,/删除.*失败/);
  assert.doesNotMatch(explain("git status; Remove-Item tmp").summary,/失败|成功/);
  assert.doesNotMatch(explain("throw 'stop'; Remove-Item x").summary,/删除/);
  assert.doesNotMatch(full(explain("function f { Remove-Item x }")),/删除/);
  assert.match(explain(samples[2],"powershell.exe").summary,/无法可靠/);
  assert.match(explain("python - <<'PY'\nfrom pathlib import Path\nPath('x').read_text()\nPY","bash").summary,/读取 x/);
  assert.match(explain("if test -f x; then rm x; fi","bash").summary,/删除.*x 存在且是普通文件/);
  assert.match(explain("echo hi >> log.txt","bash").summary,/追加 log.txt/);
  assert.match(explain("git status > log.txt").summary,/写入 log.txt.*覆盖/);
  assert.match(explain("rg -C 2 -F 'test' app").summary,/app.*test/);
  assert.match(full(explain("rg -C 2 -F 'test' app")),/前后 2 行/);
});

for (const rule of rules) {
  const flag = rule.switches?.find(s => ["-WhatIf","--dry-run"].includes(s));
  if (!flag) continue;
  test(`1.1.0 预演和执行分开 ${rule.id}`, () => {
    const c = cases.find(c => c.id === rule.id);
    const command = c.command.replace(" --dry-run","").replace("git clean -nd","git clean -fd");
    for (const shell of rule.shell === "any" ? ["pwsh","bash"] : [c.shell]) {
      const real = explain(command, shell);
      const preview = explain(command + " " + flag, shell);
      assert.equal(preview.label, "模拟" + real.label);
      assert.equal(preview.title, real.title);
      assert.match(full(preview), /仅预演.*不会实际/);
      assert.ok(preview.effects.every(e => /访问|联系|发送依赖/.test(e)));
      if (flag === "-WhatIf") assert.equal(explain(command + " -WhatIf:$false", shell).summary, real.summary);
    }
  });
}

for (const [command, headline, detail, forbid] of [
  ["Get-ChildItem src -Directory -Recurse -Depth 2 -Force", /src.*子文件夹.*文件夹/, /包含子目录.*隐藏项.*2 层/],
  ["Get-Location -Stack", /查看.*保存的文件夹/, /保存的文件夹列表/],
  ["Get-Content -Path x -Tail 12 -Wait -Encoding utf8", /x 末尾 12 行/, /等待新增内容.*utf8/],
  ["Set-Content -Path demo -Value data -Encoding utf8 -NoNewline", /写入 demo.*覆盖/, /data.*覆盖.*utf8.*不加换行/],
  ["Add-Content -Path demo -Value data -NoNewline", /追加 demo/, /data.*末尾.*不加换行/, /覆盖/],
  ["Copy-Item src dst -Recurse -Force", /复制 src 到 dst.*子文件夹.*覆盖/, /src.*dst.*子目录.*覆盖/],
  ["Test-Path -IsValid x", /检查 x.*有效/, /格式是否有效/, /是否存在/],
  ["Get-Command -Module sample -CommandType Function", /查找.*命令/, /sample.*Function/],
  ["Get-Process -Id 123", /查看 ID 为 123 的进程/, /ID 为 123 的进程/],
  ["Stop-Process -Name app -Confirm", /结束 app 进程.*确认/, /经确认后.*结束进程.*app/],
  ["New-Item a -ItemType File -Force", /新建 a.*覆盖/, /新建文件.*可能被覆盖/],
  ["Get-ItemProperty -LiteralPath conf -Name Size", /conf.*属性 Size/, /conf.*属性 Size/],
  ["Resolve-Path -Relative src", /src 的相对路径/, /src.*相对路径/],
  ["Push-Location src -StackName sites", /进入 src/, /保存.*src.*sites/],
  ["Pop-Location -StackName sites", /返回.*位置/, /返回.*sites/],
  ["Write-Output -InputObject message", /显示 文本/, /输出.*message/],
  ["Write-Warning -Message Warning", /显示 警告/, /警告.*Warning/],
  ["Get-FileHash a -Algorithm SHA1", /计算 a 的 SHA1/, /a 的 SHA1/],
  ["Measure-Object -Line -Word", /统计.*行数、词数/, /行数、词数/],
  ["Tee-Object -Variable v", /保存.*变量 v/, /保存到变量.*v/, /覆盖/],
  ["Tee-Object -FilePath t -Append", /追加 t/, /追加.*末尾/, /覆盖/],
  ["Set-Clipboard -Append -Value z", /追加 剪贴板/, /z.*追加到剪贴板/, /替换/],
  ["Get-Date -Format yyyy", /查看 当前日期/, /格式 yyyy/],
  ["Get-Alias -Definition dir", /dir 的别名/, /dir 的别名/],
  ["Get-Variable -Name x -Scope Global", /查看 变量 x/, /x.*Global/],
  ["Set-Variable -Name x -Value y -Scope Global", /设置 变量 x/, /x.*y.*Global/],
  ["Get-ExecutionPolicy -Scope CurrentUser", /查看.*脚本执行限制/, /CurrentUser.*执行策略/],
  ["Start-Process app -WorkingDirectory dir -Wait -Verb RunAs", /启动 app.*管理员/, /等待退出.*dir.*管理员/],
  ["Start-Sleep -Milliseconds 30", /等待 30 毫秒/, /30 毫秒/],
  ["Get-Service -DisplayName Printer", /查看.*Printer.*服务/, /Printer.*服务/],
  ["Get-NetTCPConnection -RemotePort 80", /远程端口 80.*TCP/, /远程端口.*80/],
  ["Invoke-WebRequest -Uri https://example.org", /访问 https/, /获取网页响应/, /写入/],
  ["Invoke-RestMethod -Uri https://example.org -Method Post -OutFile resp", /发送 POST.*写入 resp.*覆盖/, /POST.*resp/],
  ["cat -b x", /读取 x.*行号/, /非空行编号/],
  ["printf -v dst hi", /保存.*变量 dst/, /保存到变量 dst.*hi/],
  ["ls -a src", /查看 src/, /包含隐藏项/],
  ["head -c 20 file", /前 20 字节/, /file.*20 字节/, /10 行/],
  ["tail -f a", /末尾 10 行.*持续/, /持续显示新增/],
  ["sort -o sorted input", /写入 sorted.*覆盖/, /input.*sorted.*覆盖/],
  ["sha256sum -c HASH", /核对 HASH/, /校验 HASH/],
  ["gzip -dc file", /解压 file/, /输出处理结果.*保留原文件/],
  ["gunzip -t f.gz", /检查 f.gz 的完整性/, /不解压到文件/],
  ["git -C repo --git-dir=meta --work-tree=tree status", /repo.*改动/, /目录 repo.*数据目录 meta.*工作目录 tree/],
  ["git config --system --list", /查看 系统 Git 配置/, /查看系统 Git 配置/, /更改/],
  ["git checkout -B topic", /topic.*重置/, /重置分支 topic/],
  ["git branch -D old", /删除.*分支 old/, /强制删除本地 Git 分支.*old/],
  ["git push --tags", /推送 全部标签/, /推送所有标签/, /当前分支/],
  ["git clean -fdx", /删除.*文件夹.*含忽略项/, /包含目录.*包含忽略/],
  ["git stash push --all", /临时保存/, /未跟踪和已忽略/],
  ["git cherry-pick --continue", /继续.*应用提交/, /继续.*应用提交/],
  ["git rebase --abort", /中止.*变基/, /中止.*变基/],
  ["git checkout --detach HEAD", /提交 HEAD.*脱离分支/, /HEAD.*脱离当前分支/],
  ["git add --all", /暂存.*当前项目/, /全部文件.*暂存区/],
  ["git commit --allow-empty", /提交 本地改动/, /允许没有文件改动/],
  ["git ls-tree -r --name-only HEAD", /列出 HEAD/, /包括子目录.*只显示路径/],
  ["git diff --stat --cached", /查看 准备提交/, /已暂存.*统计/],
  ["rg --files -g '*.js' src", /列出 src.*\.js/, /src.*可搜索的文件.*\.js/],
  ["rg --files-with-matches foo src", /搜索 src.*foo/, /只显示匹配的文件名/],
  ["pip install -U example", /安装 example/, /升级已有包/],
  ["npm install --offline --ignore-scripts", /安装 项目依赖/, /跳过生命周期脚本.*使用离线缓存/, /可能访问|可能执行/],
  ["npm install --no-save abc", /安装 abc/, /保留依赖声明和锁文件/, /更改项目依赖和锁文件/],
  ["curl -I https://example.org", /查看.*响应头/, /只获取响应头/],
  ["unzip -n a.zip", /解压.*保留已有文件/, /只创建不存在的文件/, /覆盖/],
  ["unzip -o a.zip", /解压.*同名时覆盖/, /覆盖已有文件/],
  ["unzip -t a.zip", /检查.*完整性/, /不解压到文件/, /创建|覆盖/],
  ["git -C repo status --branch", /repo.*分支.*改动/, /分支.*仓库目录 repo/],
  ["git diff --no-index a b", /比较 a、b/, /路径 a、b 的内容差异/],
  ["git log --graph --all -n 4", /最近 4 次提交/, /4 次提交.*所有分支.*关系图/],
  ["git add -u src", /暂存 src 已跟踪/, /src.*已跟踪文件/],
  ["git commit --no-verify --amend -m msg", /修改上次提交 msg/, /修改最近一次提交.*msg.*跳过提交钩子/],
  ["git push --force-with-lease origin main", /推送 main 到 origin.*覆盖/, /远端引用符合预期时强制推送/],
  ["git push origin --delete abc", /删除 origin.*abc/, /删除 origin.*引用 abc/, /abc 分支/],
  ["git pull --rebase origin main", /拉取.*变基/, /origin.*main.*变基整合/],
  ["git pull --no-commit", /拉取.*整合/, /合并提交时先停下/],
  ["git checkout -f dev", /切换 到 dev.*丢弃/, /dev.*强制覆盖冲突/],
  ["git ls-files --others", /列出.*未跟踪/, /未跟踪的文件/],
  ["git ls-files --modified", /列出.*已修改/, /已修改的文件/],
  ["git grep --cached word", /搜索.*word/, /word.*仅搜索准备提交/],
  ["git show --stat HEAD", /查看 HEAD.*统计/, /HEAD.*变更统计/],
  ["git show --name-only HEAD", /查看 HEAD.*文件名/, /HEAD.*改动文件名/],
  ["git reflog delete 'HEAD@{1}'", /清理.*HEAD/, /清理 Git 引用记录/],
  ["git init --bare repo", /初始化 repo/, /repo.*无工作区仓库/],
  ["git clone --bare repo out", /下载.*repo 到 out/, /repo 到 out.*不创建工作区/],
  ["git clone --recursive repo out", /下载.*repo 到 out/, /同时获取子模块/],
  ["git fetch --all --prune --tags", /所有远程仓库.*清理/, /所有远端.*清理.*所有标签/],
  ["git config --global a.b value", /设置 全局 Git 配置 a.b/, /全局.*a.b.*value/],
  ["git config --unset a.b", /删除 Git 配置 a.b/, /删除.*配置.*a.b/],
  ["git branch --list topic", /查看.*分支 topic/, /查看本地 Git 分支.*topic/, /更改/],
  ["git branch -m old new", /重命名.*old.*new/, /重命名.*old.*new/],
  ["git switch --discard-changes next", /切换.*next.*丢弃/, /next.*丢弃本地改动/],
  ["git merge --ff-only topic", /合并 topic/, /仅在可以快进时合并/],
  ["git merge --no-commit topic", /合并 topic.*暂不提交/, /暂不创建提交/],
  ["git rebase --continue", /继续.*变基/, /继续.*变基/],
  ["git cherry-pick -n abc", /应用 abc.*暂不提交/, /应用提交 abc.*暂不创建提交/],
  ["git cherry-pick --abort", /中止.*应用提交/, /中止.*应用提交/],
  ["git revert --continue", /继续.*撤销提交/, /继续.*撤销提交/],
  ["git tag --list", /查看 Git 标签/, /查看 Git 标签/, /更改标签/],
  ["git restore --source HEAD -- x", /恢复 x.*覆盖/, /工作区.*来源「HEAD」/],
  ["git reset --mixed HEAD", /重置 到 HEAD/, /重置暂存区，保留工作区/],
  ["git clean -fX", /删除.*仅忽略项/, /仅清理忽略/],
  ["git rm -r dir", /删除 dir 及其跟踪的文件/, /dir 及其跟踪的文件.*删除工作区/],
  ["git mv -f old new", /移动 old 到 new.*覆盖/, /old.*new.*允许覆盖/],
  ["git stash show --stat", /临时保存的改动统计/, /临时保存的改动统计/],
  ["git stash push -u --keep-index", /临时保存/, /未跟踪.*保留已暂存/],
  ["git stash pop --index", /恢复.*临时保存/, /成功后移除.*恢复暂存状态/],
  ["git worktree add --detach ../branch HEAD", /新建.*branch/, /branch.*HEAD.*不关联分支/],
  ["git worktree remove -f folder", /移除.*folder.*删除未提交/, /强制移除.*folder/],
  ["git ls-remote --tags origin", /查看 origin 的标签/, /origin.*标签引用/, /分支/],
  ["git show-ref", /查看 Git 分支和标签/, /查看本地 Git 引用/],
  ["git ls-tree -r HEAD", /列出 HEAD/, /HEAD.*包括子目录/],
  ["git submodule status --cached", /查看 Git 子模块/, /按暂存区记录/],
  ["git apply -R patch", /反向应用 补丁 patch/, /反向应用 Git 补丁.*patch/],
  ["git submodule update --remote --merge", /更新 Git 子模块/, /远程跟踪分支.*合并到子模块/],
  ["tee target", /写入 target.*覆盖/, /写入文件 target.*覆盖.*同时输出/],
  ["gzip -t demo.gz", /检查 demo.gz 的完整性/, /不解压到文件/],
  ["git clone --mirror from to", /下载.*from 到 to/, /镜像克隆.*不创建工作区/],
  ["git config --global --get user.name", /查看 全局.*user.name/, /查看全局.*user.name/, /更改/],
  ["git rm -n old", /模拟删除 old/, /不会实际删除/],
  ["git push -n origin branch", /模拟推送 branch 到 origin/, /不会实际推送/],
  ["git stash show -p", /改动详情/, /保存的改动详情/],
  ["git switch --force-create feat", /feat.*重置/, /重置分支 feat/],
  ["git revert --abort", /中止.*撤销提交/, /中止.*撤销提交/],
  ["git diff --name-only --cached", /准备提交/, /已暂存.*只列出文件名/],
  ["git branch -a", /查看 Git 本地和远程跟踪分支/, /本地和远程跟踪/, /更改/],
  ["git branch -r", /查看 Git 远程跟踪分支/, /远端跟踪/, /更改/],
  ["git branch -M old new", /重命名.*old.*new.*覆盖/, /重命名.*允许覆盖/],
  ["git apply --index f.patch", /应用 补丁 f.patch.*更新暂存区/, /处理暂存区与工作区/],
  ["git submodule update --no-fetch", /更新 Git 子模块/, /跳过获取提交/],
  ["git add -N a", /标记 a 为待添加/, /不暂存文件内容/],
  ["git diff HEAD -- foo", /foo 与 HEAD 的差异/, /相对 HEAD.*路径 foo/, /尚未暂存|2 个文件/],
  ["git switch -C old", /old.*重置/, /重置分支 old/],
  ["git tag --force v1", /覆盖同名标签/, /覆盖同名标签/],
  ["git restore --patch --staged x", /仅暂存区.*逐段选择/, /逐段选择.*暂存区/, /工作区/],
  ["git rebase --skip", /跳过 当前提交/, /变基时跳过/],
  ["git merge --abort", /中止 当前的合并/, /中止.*合并/],
  ["git apply --cached a", /应用.*仅暂存区/, /只修改暂存区/, /更改工作区/],
  ["git apply --check --apply a", /应用 补丁 a/, /可能修改文件/, /不修改文件/],
  ["git archive --list", /查看.*归档格式/, /列出.*归档格式/, /写入/],
  ["git bisect reset", /结束.*二分查找/, /返回开始前的位置/],
  ["git merge-base --is-ancestor main branch", /判断 main 是否为 branch 的祖先/, /main.*branch.*祖先/],
  ["Split-Path -IsAbsolute file", /检查.*绝对路径/, /检查.*绝对路径/],
  ["Get-Help Get-Item -Online", /打开.*在线帮助/, /浏览器.*访问网络/],
  ["Get-ChildItem -File | Where-Object Length -gt 10 | ForEach-Object { Remove-Item $_ -WhatIf }", /模拟删除 每一项/, /大于 10.*逐项.*不会实际删除/],
  ["python -m pytest tests --collect-only", /列出 tests.*不执行/, /只收集.*不运行测试用例/, /执行测试代码/],
  ["touch -c a", /更新 a 的时间$/, /不创建新文件/, /默认创建/],
  ["rg --max-columns 240 foo src", /搜索 src.*foo/, /查找.*foo.*240 字节.*省略正文/],
  ["git add -n a", /模拟暂存 a/, /不会实际暂存/],
  ["git reset --soft HEAD", /保留已暂存/, /保留暂存区和工作区/, /丢弃/],
  ["git reset -- x", /暂存区中的 x/, /暂存区中的「x」/, /更改 Git 提交位置/],
  ["git restore -S -- a", /仅暂存区/, /覆盖暂存区/, /工作区/],
  ["git restore -S -W -- a", /覆盖本地/, /暂存区和工作区/],
  ["git checkout HEAD -- x", /恢复 x.*覆盖/, /从 HEAD 恢复 x/],
  ["git checkout -b abc", /新建并切换.*abc/, /新建并切换.*abc/],
  ["git switch --detach HEAD", /提交 HEAD.*脱离/, /脱离当前分支/],
  ["git -C repo switch --create new", /新建并切换.*new/, /分支：new.*目录 repo/],
  ["git revert --no-commit abc", /撤销 abc/, /暂不创建提交/, /创建反转提交/],
  ["git diff --cached -- a", /a 准备提交/, /a 已暂存/],
  ["git rm --cached a", /停止跟踪 a/, /保留工作区/, /删除工作区/],
  ["git rm a", /删除 a/, /删除工作区/],
  ["git clean -nx", /模拟删除.*含忽略/, /包含忽略.*不会实际删除/],
  ["git branch --delete feat", /删除.*feat/, /删除本地 Git 分支/],
  ["git tag -d before", /删除.*before/, /删除 Git 标签/],
  ["git config user.name", /查看.*user.name/, /查看.*配置/, /更改配置/],
  ["git config user.name Z", /设置.*user.name/, /设置.*user.name.*Z/],
  ["git apply --stat a", /查看 补丁 a/, /统计.*不修改/, /可能更改/],
  ["git apply --check a", /检查 补丁 a/, /检查.*不修改/, /可能更改/],
  ["git apply a", /应用 补丁 a/, /可能更改/],
  ["Out-File a -NoClobber", /写入 a.*仅新建/, /保留已有文件/, /覆盖/],
  ["Remove-Item x -Confirm", /删除 x.*需确认/, /经确认后.*删除 x/],
  ["Move-Item a b -Force", /移动 a 到 b.*覆盖/, /移动.*同名项可能被覆盖/],
  ["Rename-Item a b", /重命名 a 为 b/, /「a」重命名为「b」/],
  ["cp -n a b", /复制 a 到 b/, /保护已有文件/, /覆盖/],
  ["tee -a a", /追加 a/, /追加到文件 a/, /覆盖/],
  ["sed s/a/b/ x", /处理 x/, /显示处理结果/, /写回|修改「x」/],
  ["sed -i s/a/b/ x", /改写 x/, /写回原文件/],
  ["find src -delete", /删除 src 中的匹配项/, /删除匹配/],
  ["gzip -k x", /压缩 x$/, /保留原文件/, /替换/],
  ["gzip x", /压缩 x.*替换/, /替换源文件/],
  ["tsc --noEmit", /检查.*TypeScript/, /不生成编译文件/],
  ["ruff check . --fix", /修复.*Python/, /修改 Python 源文件/],
  ["ruff check .", /检查.*Python/, /检查.*Python/, /修改|自动修复/],
  ["curl -T a https://example.org", /上传 a 到 https/, /上传文件 a.*example.org/],
  [node(fs+"fs.writeFileSync('log',data,{encoding:'utf8',flag:'a'})"), /追加 log/, /追加 log/, /覆盖/],
  [py(file+"p=Path('x');p.write_text('''text''')"), /写入 x.*覆盖/, /Python 脚本写入 x/],
  ["$x=Get-Content foo; $x=Get-Content bar; $x | Select-Object -Last 2", /2 个文件/, /读取 foo；将结果保存到 \$x；读取 bar 末尾 2 行/, /读取 bar；读取 bar/],
]) test(`1.1.0 参数与影响 ${command}`, () => {
  const shell = /^(cp|tee|sed|find|gzip|curl|touch|cat|printf|ls|head|tail|sort|sha256sum|gunzip|unzip) /.test(command) ? "bash" : "pwsh";
  const r = explain(command, shell);
  if (command.startsWith("git ")) assert.deepEqual(explain(command, "bash"), r);
  assert.match(r.summary, headline);
  assert.match(full(r), detail);
  if (forbid) assert.doesNotMatch(full(r), forbid);
});

test("1.1.0 省略必填参数时标题不泄漏内部值", () => {
  for (const r of rules) {
    const c = [r.command, r.subcommand].filter(Boolean).join(" ");
    assert.doesNotMatch(explain(c, r.shell === "bash" ? "bash" : "pwsh").summary, /undefined|\[object Object\]/, c);
  }
});

test("1.1.0 Python 仅在来源和循环对象可追踪时说明条件删除", () => {
  const c = "@'\nfrom pathlib import Path\nr=Path('work')\nfor file in ['a.log','b.log']:\n p=r/'cache'/file\n if p.exists():p.unlink()\n'@ | python -";
  assert.match(full(explain(c)), /删除 work\/cache.*仅在存在时删除.*a\.log.*b\.log/);
  assert.doesNotMatch(full(explain(c.replace("p.unlink()", "other.unlink()"))), /删除/);
  assert.doesNotMatch(full(explain(c.replace("r/'cache'/file", "other/'cache'/file"))), /删除/);
});
