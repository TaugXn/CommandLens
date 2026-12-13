import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { explainCommand, mergeRules, parseRuleMarkdown } from "../app/src/core/explain.mjs";
import { createRuleFiles } from "../app/src/core/rule-files.mjs";

const rules = parseRuleMarkdown(await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8"), "built-in").slice(0, 211);
const cases = [
  ["Get-Clipboard -Raw", "pwsh", /完整文本输出/, null],
  ["Set-Clipboard -Value hello -Append", "powershell.exe", /hello.*追加到剪贴板/, /追加/],
  ["Set-Clipboard hello -WhatIf", "pwsh", /仅预演.*hello/, null],
  ["Get-ComputerInfo -Property OsName,OsVersion", "powershell.exe", /字段.*OsName,OsVersion/, null],
  ["Get-CimInstance Win32_Process -Filter 'Name=\"node.exe\"' -ComputerName server", "pwsh", /Win32_Process.*server.*node.exe.*对象/, /连接计算机「server」/],
  ["Get-CimInstance -Query 'SELECT Name FROM Win32_Process'", "powershell.exe", /SELECT Name FROM Win32_Process/, null],
  ["Get-PSDrive -Name C -PSProvider FileSystem", "pwsh", /驱动器「C」.*FileSystem/, null],
  ["Get-ExecutionPolicy -List", "powershell.exe", /按作用域列出/, null],
  ["Get-ExecutionPolicy -Scope Process", "pwsh", /Process.*策略/, null],
  ["Resolve-DnsName example.com -Type A -Server 1.1.1.1", "pwsh", /example.com.*类型「A」.*1.1.1.1/, /DNS/],
  ["Resolve-DnsName example.com -CacheOnly", "powershell.exe", /只查询本地缓存/, null],
  ["Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias Ethernet", "pwsh", /Ethernet.*IPv4/, null],
  ["npm outdated lodash --json", "bash", /lodash.*当前版本.*最新版本.*JSON/, /索引/],
  ["npm outdated --offline", "pwsh", /离线缓存/, null],
  ["npm update lodash --dry-run", "bash", /仅预演.*lodash/, /索引/],
  ["npm update --global lodash --ignore-scripts", "pwsh", /lodash.*全局环境.*跳过/, /全局依赖环境/],
  ["npm update --package-lock-only --offline", "bash", /只更新锁文件/, /更改依赖锁文件/],
  ["pnpm add -D typescript --offline --ignore-scripts", "bash", /typescript.*开发依赖.*离线缓存/, /依赖声明/],
  ["pnpm add lodash --lockfile-only", "pwsh", /只更新依赖声明和锁文件/, /依赖声明和锁文件/],
  ["pnpm remove lodash -D", "bash", /移除依赖「lodash」.*开发/, /依赖声明/],
  ["pnpm list --depth 0 --json", "pwsh", /深度 0.*JSON/, null],
  ["pnpm why lodash --recursive", "bash", /哪些包依赖「lodash」.*工作区/, null],
  ["pip uninstall -y requests", "pwsh", /卸载「requests」.*跳过确认/, /移除/],
  ["pip uninstall --requirement old.txt", "bash", /old.txt/, /移除/],
  ["pip freeze --all --exclude pip", "pwsh", /requirements.*输出中.*引导工具包.*排除「pip」/, null],
  ["pip check", "bash", /依赖.*缺失包.*版本冲突/, null],
  ["uv remove requests --no-sync --offline", "bash", /requests.*不更新项目环境.*离线/, /更改项目依赖声明/],
  ["uv remove ruff --dev --frozen --no-sync --offline", "pwsh", /开发依赖.*保留锁文件/, /^更改项目依赖声明$/],
  ["uv lock --check --offline", "bash", /检查 uv.lock.*依赖一致/, null],
  ["uv lock --check-exists", "pwsh", /是否存在/, null],
  ["uv lock --upgrade-package requests", "bash", /更新 uv.lock.*升级「requests」/, /更新项目锁文件/],
  ["uv tree --frozen --package requests --depth 2", "pwsh", /requests.*深度 2.*现有锁文件/, null],
  ["uv tree --locked --offline", "bash", /锁文件保持最新/, null],
  ["git bisect start HEAD v1.0", "bash", /二分查找.*HEAD.*v1.0/, /二分查找状态/],
  ["git bisect log", "pwsh", /操作日志/, null],
  ["git bisect start --no-checkout HEAD v1.0", "bash", /不切换工作树/, /^更改 Git 二分查找状态$/],
  ["git bisect reset", "bash", /结束.*返回开始前/, /清除二分查找状态/],
  ["git archive --format=zip -o source.zip HEAD src", "pwsh", /HEAD.*src.*ZIP.*source.zip/, /写入归档文件「source.zip」/],
  ["git archive HEAD", "bash", /标准输出/, null],
  ["git archive --list", "bash", /支持的归档格式/, null],
  ["git shortlog -sne HEAD", "pwsh", /作者.*HEAD.*提交数量.*排序.*邮箱/, null],
  ["git submodule update --init --recursive", "bash", /记录的提交.*初始化.*嵌套/, /联网/],
  ["git submodule update --no-fetch lib", "pwsh", /lib.*记录的提交.*跳过获取/, /^更改子模块工作树或当前分支$/],
  ["git submodule update --remote --force", "bash", /远程跟踪分支/, /覆盖子模块/],
];

for (const [command, shell, summary, effect] of cases) {
  test(`0.8.0 rule semantics: ${command}`, () => {
    const actual = explainCommand(command, shell, rules);
    assert.match(actual.summaryLines.join("；"), summary);
    if (effect) assert.match(actual.effects.join("；"), effect);
    else assert.deepEqual(actual.effects, []);
  });
}

for (const [left, right, shell] of [
  ["Set-Clipboard hello -Append", "SET-CLIPBOARD -Append -Value:hello", "pwsh"],
  ["Get-CimInstance Win32_Process", "get-ciminstance -ClassName:Win32_Process", "powershell.exe"],
  ["Get-ComputerInfo OsName", "Get-ComputerInfo -Property OsName", "pwsh"],
  ["Get-PSDrive C", "Get-PSDrive -Name C", "pwsh"],
  ["Resolve-DnsName example.com -Type A", "Resolve-DnsName -Type:A -Name example.com", "powershell.exe"],
  ["pnpm -C app add -D ruff", "pnpm add --save-dev ruff --dir=app", "bash"],
  ["npm --prefix app update lodash --ignore-scripts", "npm update --prefix=app --ignore-scripts lodash", "bash"],
  ["pip uninstall -yr old.txt", "pip uninstall --yes --requirement=old.txt", "bash"],
  ["git -C app archive -o out.zip --format zip HEAD", "git archive --output=out.zip --format=zip -C app HEAD", "bash"],
  ["git shortlog -sn HEAD", "git shortlog --summary --numbered HEAD", "pwsh"],
  ["uv --project app remove --dev ruff --no-sync", "uv remove ruff --no-sync --dev --project=app", "bash"],
]) {
  test(`0.8.0 equivalent forms: ${left}`, () => {
    assert.deepEqual(explainCommand(left, shell, rules), explainCommand(right, shell, rules));
  });
}

test("0.8.0 all 24 new rules match their examples and preserve user overrides", () => {
  assert.equal(rules.length, 211);
  for (const rule of rules.slice(187)) {
    for (const shell of rule.shell === "powershell" ? ["pwsh", "powershell.exe"] : ["bash", "pwsh"]) {
      const command = rule.examples[0];
      assert.deepEqual(explainCommand(command, shell, rules).ruleIds, [rule.id], command);
      const custom = { ...rule, source: "custom", summary: "用户自定义说明", effects: ["用户自定义影响"] };
      const actual = explainCommand(command, shell, mergeRules(rules, [custom]));
      assert.match(actual.summary, /^用户自定义说明/);
      assert.deepEqual(actual.effects, custom.effects);
    }
  }
});

test("0.8.0 default update offers 24 rules after confirmation, keeps custom rules and edited defaults", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "commandlens-rules-080-"));
  assert.equal(path.dirname(dir), path.resolve(tmpdir()));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const previous = rules.slice(0, 187);
  const document = { version: 2, builtinRules: previous.map(({ source, ...rule }) => rule),
    customRules: [], processedBuiltinIds: previous.map(rule => rule.id), acceptedDefaults: "0".repeat(64) };
  document.customRules.push({ id: "npm-update", shell: "any", command: "npm", subcommand: "update", summary: "自定义更新", effects: [] });
  document.builtinRules[0].summary = "保留原默认区编辑";
  await writeFile(path.join(dir, "rules.md"), "```json\n" + JSON.stringify(document, null, 2) + "\n```\n笔记\n");
  const files = createRuleFiles(dir, rules);
  const first = await files.load();
  assert.equal(first.rules.length, 188);
  assert.equal(first.updateAvailable, true);
  assert.equal(explainCommand("npm update lodash", "bash", first.rules).summary, "自定义更新");
  assert.equal(first.rules.find(({ id }) => id === rules[0].id).summary, "保留原默认区编辑");
  const saved = await readFile(files.paths.custom, "utf8");
  await files.load();
  assert.equal(await readFile(files.paths.custom, "utf8"), saved);
  const accepted = await files.load(true);
  assert.equal(accepted.rules.length, 211);
  assert.equal(accepted.updateAvailable, false);
  assert.equal(await readFile(files.paths.custom, "utf8"), saved);
  assert.equal(parseRuleMarkdown(await readFile(files.paths.builtin, "utf8")).length, 211);
});
