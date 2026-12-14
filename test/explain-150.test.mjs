import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { explainCommand, parseRuleMarkdown } from "../app/src/core/explain.mjs";

const rules = parseRuleMarkdown(await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8"), "built-in");
const explain = (command, shell = "pwsh") => explainCommand(command, shell, rules);
const full = r => [...r.summaryLines, ...r.effects].join("；");

for (const shell of ["pwsh", "powershell-5.1"]) test(shell + " 文件诊断与来源", () => {
  const run = s => explain(s, shell);
  const sample = marker => "$f='dir/x.log'; $needle='AB'+'CD'; if(Test-Path $f){" +
    '"$((Get-Item $f).Length) $((Get-Item $f).LastWriteTime)"; ' +
    (marker ? '"$((Get-Content $f -Raw).Contains($needle))"; ' : "") +
    "(Select-String -Path $f -Pattern 'word' -SimpleMatch).Count }else{'missing'}";
  for (const marker of [true, false]) {
    const r = run(sample(marker));
    assert.match(r.summary, /检查.*x.log/);
    assert.match(full(r), /dir\/x.log.*大小.*修改时间.*word.*行数.*否则.*missing/);
    assert.equal(full(r).includes("ABCD"), marker);
    assert.equal(r.ruleIds.includes("ps-get-content"), marker);
    for (const id of ["ps-test-path","ps-get-item","ps-select-string"]) assert.ok(r.ruleIds.includes(id));
    assert.doesNotMatch(full(r), /未知|未能识别|无法可靠/);
  }
  for (const expr of ["(Get-Item dir/).Length","(Get-Item *.txt).Length","(Get-Content a).Contains('x')","(Select-String x -List).Count","(Select-String x -Quiet).Count"])
    assert.doesNotMatch(full(run(expr)), /大小|全文|匹配行数/);
  assert.match(run('"$((Get-ChildItem Env:).Count)"').summary, /环境变量/);
  assert.match(full(run("$p='old.txt'; Set-Variable -Name p -Value new.txt; Set-Content $p hello")), /写入.*new.txt/);
  assert.doesNotMatch(run("$p='old.txt'; Clear-Variable p; Set-Content $p hi").summary, /old/);
  assert.match(full(run("$env:MODE='dev'; node --version")), /MODE.*dev.*版本/);
  assert.match(run("if($ok){Get-Content a.txt}else{Get-Content b.txt}").summary, /条件.*a.txt 或 b.txt/);
  assert.match(run("Get-Content a.txt | Select-String TODO | Select-Object -First 3").summary, /搜索.*a.txt.*TODO.*3/);
  assert.match(full(run("Get-Content a.txt | Select-Object -First 3 | Select-String TODO")), /前 3 行.*TODO/);
  assert.match(full(run("Select-String x | Select-Object LineNumber,Line")), /行号和行内容/);
  assert.match(full(run("foo; bar; baz; Set-Content a ok; foo")), /3 个步骤.*写入.*1 个步骤/);
});

test("Bash 条件、输入和输出流", () => {
  const run = s => explain(s, "bash");
  assert.match(run("count=$(wc -l < app.log)").summary, /统计.*app.log.*行数/);
  assert.match(full(run("count=$(wc -l < app.log)")), /app.log.*count/);
  assert.match(run("cat a.txt | grep TODO | wc -l").summary, /统计.*a.txt.*TODO.*行数/);
  assert.match(full(run("f=a; f=b; cat \"$f\"")), /读取 b/);
  for (const test of ["[ -f a ]","[[ -f a ]]","test -f a"]) assert.match(full(run(test + " && cat a")), /文件.*成功.*读取/);
  assert.doesNotMatch(full(run("cat a.txt 2>/dev/null")), /覆盖/);
  assert.match(full(run("cat a.txt >out 2>>err")), /输出.*out.*错误.*追加.*err/);
  assert.match(full(run("echo hi 2>&1")), /错误.*标准输出/);
  for (const cmd of ["grep -q","grep -c","rg --count"]) assert.match(full(run(cmd+" TODO src")), /TODO.*src|src.*TODO/);
});

for (const shell of ["pwsh","bash"]) test(shell + " 组合与脚本边界", () => {
  const bash = shell === "bash";
  const run = s => explain(s,shell);
  for (const cmd of ["node --check app.js","node --version","python3 --version","py -3 --version","uv sync --check"])
    assert.deepEqual(run(cmd + (bash ? " | head -n 2" : " | Select-Object -First 2")).effects, []);
  assert.match(full(run(bash ? "cat a | nope | tee out" : "Get-Content a | nope | Set-Content out")), /读取.*未能识别.*写入.*out.*覆盖/);
  const cp = bash ? "cp a b" : "Copy-Item a b";
  assert.match(full(run('echo "$(' + cp + ')"')), /a.*复制.*b/);
  assert.doesNotMatch(full(run("echo '$(" + cp + ")'")), /复制/);
  const py = code => run('python -c "from pathlib import Path; ' + code + '"');
  const js = code => run('node -e "const fs=require(\'fs\'); ' + code + '"');
  assert.match(py("print(len(Path('a').read_text()))").summary, /统计.*a.*字符数/);
  assert.match(full(py("Path('a').write_text('x') if Path('ready').exists() else print(1)")), /ready.*存在.*写入.*否则/);
  for (const change of ["p,q=Path('b'),1","p/='b'","from other import p"])
    assert.doesNotMatch(full(py("p=Path('a'); "+change+"; p.write_text('x')")), /写入 a（/);
  assert.match(full(py("Path('b').write_text(Path('a').read_text())")), /读取 a.*写入 b/);
  assert.match(full(py("open('a','w').write(open('b').read())")), /a.*覆盖.*读取 b.*写入 a/);
  assert.match(full(js("fs.readFileSync('a') && fs.writeFileSync('b','x')")), /读取 a.*真值.*写入 b/);
  assert.match(full(js("fs.readFileSync('a') + fs.readFileSync('b')")), /读取 a.*读取 b/);
  assert.match(js("fs.writeFileSync('b',fs.readFileSync('a'))").summary, /写入 b（同名时覆盖）/);
  assert.doesNotMatch(full(js("function f(){fs.writeFileSync('a','x')}")), /写入/);
});

test("443 组 Shell 与规则配对在嵌套和管道中保留来源与影响", async () => {
  const cases = JSON.parse(await readFile(new URL("fixtures/rules-110.json", import.meta.url), "utf8"));
  for (const shell of ["pwsh","bash"]) {
    const ps = shell === "pwsh";
    const echo = ps ? "Write-Output " : "echo ";
    const run = cmd => explain(cmd, shell);
    let count = 0;
    for (const c of cases) {
      const rule = rules.find(r=>r.id === c.id);
      if (![ps ? "powershell" : "bash","any"].includes(rule.shell)) continue;
      for (const {command} of [c,...c.variants ?? []]) {
        count++;
        const original = run(command);
        const inner = "$(" + command + ")";
        if (ps) assert.ok(run("$result = " + command).ruleIds.includes(c.id), command);
        for (const cmd of [command, (ps ? "Get-Location; " : "pwd; ") + command,
          (ps ? "Test-Path ready || " : "test -f ready || ") + command,
          command + (ps ? " | Select-Object -First 2" : " | head -n 2")]) {
          assert.ok(run(cmd).ruleIds.includes(c.id), cmd);
        }
        for (const cmd of [(ps ? "$result = " : "result=") + inner, echo + '"' + inner + '"']) {
          const result = run(cmd);
          assert.ok(result.ruleIds.includes(c.id), cmd);
          assert.deepEqual(result.summaryLines.slice(0,original.summaryLines.length), original.summaryLines, cmd);
          assert.deepEqual(result.effects, original.effects, cmd);
          assert.match(result.summaryLines.at(-1), /保存到|输出上述结果/);
        }
        const literal = run(echo + "'" + inner.replaceAll("'",ps ? "''" : "'\\''") + "'");
        assert.deepEqual(literal.ruleIds, [ps ? "ps-write-output" : "bash-echo"]);
        assert.deepEqual(literal.effects, []);
      }
    }
    assert.equal(count, ps ? 234 : 209);
  }
});


test("保留条件、重定向及未知步骤边界", () => {
  assert.match(full(explain("Get-Content a | Select-Object -First 3 > out")), /读取.*3.*写入.*out.*覆盖/);
  assert.match(full(explain("cat a | foo | bar | baz | tee b","bash")), /读取.*3 个步骤.*写入.*b/);
  assert.match(full(explain("foo; if($ok){bar; xyz}; baz")), /1 个步骤.*\$ok.*2 个步骤.*1 个步骤/);
  assert.match(full(explain("$p='a';if($ok){$p='b'};Get-Content $p")), /\$ok.*b.*读取 \$p/);
  assert.doesNotMatch(explain("$p='old'; Set-Variable p; Set-Content $p x").summary,/old|写入 p（/);
  assert.doesNotMatch(explain("$p='old'; $s=$(Set-Variable p new); Set-Content $p v").summary,/old/);
  assert.match(full(explain("$env:A='a'; $env:B='b'; node --version")), /A.*a.*B.*b.*版本.*当前进程.*A、B/);
  assert.match(explain("$x=Get-Content foo; $x | Select-String x | Select-Object -First 5").summary,/搜索.*foo.*x.*5/);
  assert.match(full(explain("Select-Object -Index (2..7)")), /索引.*2 至 7/);
  assert.match(full(explain("Get-Content file.json -Raw | ConvertFrom-Json | Select-Object name")), /file.json.*JSON.*name/);
  assert.match(explain("Get-Content x -First 4 | Select-String TODO").summary,/前 4 行.*TODO/);
  assert.match(full(explain("cat <<EOF\n$(cp a b)\nEOF","bash")), /复制/);
  assert.doesNotMatch(full(explain("cat <<'EOF'\n$(cp a b)\nEOF","bash")), /复制/);
  for (const cmd of ['"x `$(Set-Content a x)"',"'$(Set-Content a x)'","# $(Set-Content a x)\nGet-Location"])
    assert.ok(!explain(cmd).ruleIds.includes("ps-set-content"));
});

test("搜索展示绑定具体步骤，独立条件与正则分开", () => {
  const r = explain("Get-Location; Select-String -Path a -Pattern 'x|y'; Select-String -Path b -Pattern 'z'");
  assert.equal(r.display.count,null);
  assert.equal(r.display.pattern,"x|y");
  assert.match(r.display.lines.join(" "),/所在目录.*a.*上方条件.*b.*z/);
  assert.equal(explain("rg -e x -e y -e z src","bash").display.count,3);
  assert.equal(explain("Select-String -Path x -Pattern 'a','b','c'").display.count,3);
  assert.equal(explain("Select-String -Path x -Pattern $m").display.count,null);
  assert.match(full(explain("grep -q TODO src","bash")),/静默/);
  assert.match(full(explain("grep -c TODO src","bash")),/匹配行数/);
  assert.match(full(explain("rg --count TODO src","bash")),/匹配行数/);
  assert.doesNotMatch(full(explain("grep -l TODO src","bash")),/匹配行数/);
});

test("脚本入口、写入模式和部分识别", () => {
  for (const shell of ["pwsh","bash"]) {
    const py = s => explain('python -c "' + s + '"',shell);
    const js = s => explain('node -e "' + s + '"',shell);
    assert.match(full(py("if flag: open('x','w')")), /仅当 flag.*写入 x.*覆盖/);
    assert.match(full(py("with open('a',encoding='utf8') as f:\n    print(f.read())")), /读取 a.*输出/);
    assert.match(full(py("open('b','a',encoding='utf8').write('ok')")), /追加 b/);
    assert.match(full(py("import json; data=json.loads(open('a.json').read())")), /读取 a.json.*解析 JSON/);
    assert.match(full(js("const {readFileSync}=require('fs'); console.log(readFileSync('x').length)")),/读取 x.*长度.*输出/);
    assert.match(full(js("const fs=require('fs'); fs.writeFileSync('out',fs.readFileSync('in'),{flag:'a'})")), /读取 in.*追加 out/);
    assert.match(full(js("const fs=require('fs'); fs.readFileSync('x'); other(")),/读取 x.*未完全识别/);
    assert.match(full(py("open('a').read(); print('"+"z".repeat(6050)+"')")),/读取 a.*未完全识别/);
    assert.doesNotMatch(full(py("from pathlib import Path; p=Path('a')\nif ready:\n    p=other\np.write_text('x')")),/写入 a/);
    assert.doesNotMatch(full(js("const {writeFileSync}=require('fake'); writeFileSync('x','y')")), /写入/);
  }
  const body = "const fs=require('fs'); fs.writeFileSync('out','x')";
  assert.match(full(explain("printf '%s' \"" + body + "\" | node -","bash")), /写入 out.*覆盖/);
  for (const command of ["printf '%s' \""+body+"\"", "printf '%s' \""+body+"\" | node --check -", 'node script.js "' + body + '"'])
    assert.doesNotMatch(full(explain(command,"bash")), /写入 out/);
});
