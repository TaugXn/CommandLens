import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { explainFlatCommand, mergeRules, parseRuleMarkdown } from "../app/src/core/explain.mjs";

const rules = parseRuleMarkdown(await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8"), "built-in");
export const examples = [
  ["Copy-Item a.txt b.txt", "pwsh", /将「a.txt」复制到「b.txt」/, /覆盖/],
  ["Copy-Item -Destination b.txt -LiteralPath a.txt", "pwsh", /将「a.txt」复制到「b.txt」/, /覆盖/],
  ["CP -Path:a.txt -Destination:b.txt", "pwsh", /将「a.txt」复制到「b.txt」/, /覆盖/],
  ["Move-Item a.txt b.txt", "pwsh", /将「a.txt」移动到「b.txt」/, /移动/],
  ["Rename-Item a.txt b.txt", "pwsh", /将「a.txt」重命名为「b.txt」/, /名称/],
  ["Remove-Item a.txt -WhatIf", "pwsh", /仅预演/, null],
  ["Out-File a.txt", "pwsh", /a.txt/, /覆盖/],
  ["Out-File a.txt -Append", "pwsh", /追加/, /追加/],
  ["Out-File a.txt -NoClobber", "pwsh", /保护已有文件/, /不存在/],
  ["rg -n 'hello' src", "bash", /src.*hello.*行号/, null],
  ["rg -inF hello src", "bash", /src.*hello.*行号.*忽略大小写.*字面/, null],
  ["rg --files --glob '*.mjs' src", "bash", /src.*文件.*\*.mjs/, null],
  ["grep -il hello src/a.txt", "bash", /src\/a.txt.*hello.*文件名/, null],
  ["head -n 12 a.txt", "bash", /a.txt.*前 12 行/, null],
  ["tail --lines=8 a.txt", "bash", /a.txt.*末尾 8 行/, null],
  ["cp -rn a b", "bash", /a.*复制到.*b.*子目录/, /不存在/],
  ["mv a b", "bash", /a.*移动到.*b/, /移动/],
  ["rm -rf build", "bash", /删除.*build.*子目录/, /删除/],
  ["mkdir -p a/b", "bash", /创建目录.*a\/b.*父目录/, /目录/],
  ["curl -L https://example.com/data -o data.json", "bash", /example.com\/data.*跳转.*data.json/, /data.json/],
  ["curl --output=data.json --location https://example.com/data", "pwsh", /example.com\/data.*跳转.*data.json/, /data.json/],
  ["curl.exe -I https://example.com", "powershell.exe", /响应头/, /网络/],
  ["curl -d 'a=1' https://example.com", "bash", /POST.*携带请求数据/, /网络/],
  ["sed -n '1,80p' README.md", "bash", /README.md.*第 1 至 80 行/, null],
  ["sed 's/old/new/g' a.txt", "bash", /所有匹配.*old.*new/, null],
  ["sed -i 's/old/new/' a.txt", "bash", /a.txt.*old.*new/, /修改.*a.txt/],
  ["awk '{print $1}' data.txt", "bash", /data.txt.*每行第 1 个字段/, null],
  ["cut -d, -f1,3 data.csv", "bash", /data.csv.*分隔符「,」.*1,3/, null],
  ["wc -l data.txt", "bash", /data.txt.*行数/, null],
  ["xargs -n 1 echo", "bash", /输入.*echo.*1/, /执行/],
  ["git log -n 5 --oneline", "bash", /简要查看最近 5 次提交/, null],
  ["git diff --stat -- src", "bash", /src.*尚未暂存的修改.*统计/, null],
  ["git restore --staged -- a.txt", "bash", /暂存区.*a.txt/, /暂存区/],
  ["git reset --soft HEAD~1", "bash", /HEAD~1.*保留暂存区和工作区/, /提交位置/],
  ["git reset --hard HEAD", "bash", /HEAD.*工作区/, /丢弃/],
  ["git clean -nd", "bash", /仅预演.*目录/, null],
  ["git clean -fdx -- build", "bash", /build.*忽略/, /删除/],
  ["npm --prefix app run build", "bash", /build 构建命令.*app/, /脚本/],
  ["pnpm run test", "bash", /test 测试命令/, /脚本/],
  ["npm install lodash --save-dev", "bash", /安装开发依赖 lodash/, /依赖/],
  ["uv sync --project app --dry-run", "bash", /预演.*app/, /索引/],
  ["Compress-Archive a.txt a.zip", "pwsh", /a.txt.*ZIP.*a.zip/, /a.zip/],
  ["Compress-Archive -DestinationPath a.zip -Path a.txt -Force", "pwsh", /a.txt.*a.zip.*覆盖/, /覆盖/],
  ["Expand-Archive -Path a.zip -DestinationPath out", "pwsh", /a.zip.*解压到.*out/, /out/],
  ["Get-NetTCPConnection -LocalPort 443 -State Listen", "pwsh", /TCP.*本地端口「443」.*Listen/, null],
  ["Test-NetConnection example.com -Port 443", "pwsh", /example.com.*443.*连通性/, /网络/],
  ["jq -r '.name' data.json", "bash", /data.json.*name.*文本/, null],
  ["jq '.items[]' data.json", "bash", /items.*逐项/, null],
  ["stat a.txt", "bash", /a.txt.*属性/, null],
  ["file a.txt", "bash", /a.txt.*类型/, null],
  ["ps -ef", "bash", /所有进程.*完整/, null],
  ["pnpm exec eslint src", "bash", /项目环境.*eslint/, /执行/],
  ["npm uninstall lodash", "bash", /移除.*lodash/, /依赖/],
  ["pip list --format=json", "bash", /Python 包.*JSON/, null],
  ["pip list --outdated", "bash", /可更新/, /索引/],
  ["uv add requests --dev", "bash", /requests.*开发依赖/, /项目依赖/],
  ["Expand-Archive a.zip out -Force", "powershell.exe", /a.zip.*out.*覆盖/, /覆盖/],
  ["Compress-Archive a a.zip -WhatIf", "pwsh", /仅预演/, null],
  ["Get-NetTCPConnection -OwningProcess 42 -RemotePort 80", "pwsh", /远程端口「80」.*进程 ID「42」/, null],
  ["Test-NetConnection -Port 80 -ComputerName example.com", "powershell.exe", /example.com.*80/, /网络/],
  ["jq -rc '.name' data.json", "bash", /name.*文本.*一行/, null],
  ["stat -c '%s' a.txt", "bash", /属性.*格式“%s”/, null],
  ["file --mime a.txt", "bash", /MIME/, null],
  ["ps -p 42 -o pid,comm", "bash", /42.*pid,comm/, null],
  ["ps aux", "bash", /所有.*用户.*资源/, null],
  ["pnpm exec eslint --fix src", "pwsh", /项目环境.*eslint/, /执行/],
  ["npm uninstall --global lodash --ignore-scripts", "bash", /lodash.*全局/, /全局依赖/],
  ["pip list --outdated --format=json", "pwsh", /可更新.*JSON/, /索引/],
  ["uv add --project app requests --no-sync", "bash", /requests.*app/, /项目依赖/],
  ["sed -i.bak -e 's/old/new/' a.txt", "bash", /old.*new/, /备份后缀「.bak」/],
  ["curl -o - https://example.com", "bash", /显示在输出/, /网络/],
  ["git reset -- a.txt", "bash", /暂存区.*a.txt/, /暂存区/],
  ["git restore --source=HEAD --worktree a.txt", "pwsh", /工作区.*a.txt.*HEAD/, /工作区/],
  ["npm install lodash --dry-run", "pwsh", /预演.*lodash/, /索引/],
  ["uv sync --offline --dry-run", "bash", /预演.*离线/, null],
  ["npm run", "bash", /列出项目定义的脚本/, null],
  ["git reset a.txt", "bash", /引用或暂存区.*a.txt/, /取决于/],
  ["sed -n 's/old/new/' a.txt", "bash", /不输出处理结果/, null],
  ["sed -ni 's/old/new/' a.txt", "bash", /空输出覆盖/, /清空/],
];

for (const [command, shell, summary, effect] of examples) {
  test(`0.7.0 ${shell}: ${command}`, () => {
    const actual = explainFlatCommand(command, shell, rules);
    assert.match(actual.summary, summary);
    if (effect) assert.match(actual.effects.join("；"), effect);
    else assert.deepEqual(actual.effects, []);
    assert.doesNotMatch(actual.effects.join("；"), /第 \d+ 步|结果保存到/);
  });
}

test("0.7.0 memory-only table has no effects", () => {
  const command = '$cols = 1..20; $obj = [ordered]@{}; foreach ($c in $cols) { $obj["列$c"] = "值$c" }; [pscustomobject]$obj | Format-Table -AutoSize';
  const result = explainFlatCommand(command, "pwsh", rules);
  assert.match(result.summary, /整数序列.*集合.*遍历集合.*表格/);
  assert.deepEqual(result.effects, []);
});

test("0.7.0 effects keep their target and conditional context", () => {
  const result = explainFlatCommand("Copy-Item a b && Copy-Item c d", "pwsh", rules);
  assert.equal(result.effects.length, 2);
  assert.match(result.effects[0], /b/);
  assert.match(result.effects[1], /若成功.*d/);
  assert.match(explainFlatCommand("echo hi >> log.txt", "bash", rules).effects.join(""), /追加.*log.txt/);
});

test("0.7.0 custom rules keep their own summary and effects", () => {
  const custom = { ...rules.find(({ id }) => id === "curl"), summary: "用户请求", effects: ["用户影响"], source: "rules.md" };
  const result = explainFlatCommand("curl -L https://example.com -o a", "bash", mergeRules(rules, [custom]));
  assert.match(result.summary, /^用户请求/);
  assert.deepEqual(result.effects, ["用户影响"]);
});

const equivalents = [
  ["bash", ["rg -n -i -F hello src", "rg -inF hello src", "rg --fixed-strings --ignore-case --line-number hello src"]],
  ["pwsh", ["Copy-Item a.txt b.txt", "cp -Destination b.txt -LiteralPath a.txt", "COPY-ITEM -Path:a.txt -Destination:b.txt"]],
  ["bash", ["curl -Lo data.json https://example.com", "curl --output=data.json --location https://example.com"]],
  ["bash", ["head -n 12 a.txt", "head --lines=12 a.txt", "head -n12 a.txt"]],
  ["bash", ["cut -d, -f1 data.csv", "cut --fields=1 --delimiter=, data.csv"]],
  ["bash", ["git clean -nd", "git clean --dry-run -d"]],
  ["pwsh", ["Compress-Archive a a.zip", "compress-archive -destinationpath a.zip -literalpath a"]],
  ["bash", ["jq -r '.name' data.json", "jq --raw-output '.name' data.json"]],
  ["bash", ["pnpm --dir app run test", "pnpm run --dir app test"]],
  ["pwsh", ["uv --project app sync --dry-run", "uv sync --project app --dry-run"]],
];
for (const [shell, commands] of equivalents) {
  test(`0.7.0 equivalent forms: ${commands[0]}`, () => {
    const results = commands.map((command) => explainFlatCommand(command, shell, rules));
    for (const result of results.slice(1)) assert.deepEqual(result, results[0]);
  });
}

test("0.7.0 effects retain conditions throughout a pipeline and distinguish targets", () => {
  for (const shell of ["pwsh", "bash"]) {
    const result = explainFlatCommand("git status && npm install a | npm install b", shell, rules);
    assert.ok(result.effects.length >= 4);
    assert.ok(result.effects.every((effect) => effect.startsWith("若成功，")));
    assert.match(result.effects.join("；"), /安装 a.*安装 b/);
  }
  assert.doesNotMatch(explainFlatCommand("curl -o - https://example.com", "bash", rules).effects.join(""), /写入/);
  assert.doesNotMatch(explainFlatCommand("uv add requests --no-sync", "bash", rules).effects.join(""), /项目环境/);
});

test("0.7.0 unsupported expressions keep base explanations and known effects", () => {
  const sed = explainFlatCommand("sed -i -e 's/x/y/; /z/d' a.txt", "bash", rules);
  assert.match(sed.summary, /按编辑指令处理输入文本/);
  assert.match(sed.effects.join(""), /修改.*a.txt/);
  const copy = explainFlatCommand("Copy-Item $src out.txt", "pwsh", rules);
  assert.match(copy.summary, /将「\$src」复制到「out.txt」/);
  assert.match(copy.effects.join(""), /覆盖/);
  assert.match(explainFlatCommand("jq '.items | map(.name)' a.json", "bash", rules).summary, /读取并提取 JSON/);
});
