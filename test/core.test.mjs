import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { explainCommand, mergeRules, parseRuleMarkdown } from "../app/src/core/explain.mjs";
import { splitPowerShell, tokenizePowerShell } from "../app/src/core/powershell.mjs";

const builtInMarkdown = await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8");
const builtIns = parseRuleMarkdown(builtInMarkdown, "built-in");
// These 0.6 regressions assert the RHS action and source links. Assignment targets are asserted in explain-100.test.mjs.
const withoutAssignmentTarget = (text) => text.replace(/，将(?:整条管道的最终)?结果保存到 \$[\p{L}\p{N}_]+(?:\.[\p{L}\p{N}_]+)?/gu, "");
const legacyResult = (result) => ({ ...result, summary: withoutAssignmentTarget(result.summary) });

const request = "Invoke-RestMethod -Uri 'https://example.com/data'";
const filter = "Where-Object { $_.name -match 'alpha|beta' }";
const select = "Select-Object -ExpandProperty name";
const pipeline = `$data.items | ${filter} | ${select}`;
const query = `$data = ${request}; ${pipeline}`;
const screenshot = `$ErrorActionPreference='Stop'; $t = Invoke-RestMethod -Uri "https://api.github.com/repos/FluentRead/FluentRead/git/trees/main?recursive=1" -Headers @{'User-Agent'='ps'}; $t.tree | Where-Object { $_.path -match 'subtitle|caption|transcri' } | Select-Object -ExpandProperty path`;
const querySummary = "从 example.com/data 获取数据 → 从返回的 items 中筛选 name 包含「alpha」或「beta」的条目 → 显示这些条目的 name 值";
const screenshotSummary = "设置为遇到 PowerShell 错误时停止；从 api.github.com 获取数据，请求地址：https://api.github.com/repos/FluentRead/FluentRead/git/trees/main?recursive=1 → 从返回的 tree 中筛选 path 包含「subtitle」「caption」或「transcri」的条目 → 显示这些条目的 path 值";
const baselineCases = [
  ["A01", screenshot, screenshotSummary, [/访问网络/]],
  ["Q", query, querySummary, [/访问网络/]],
  ["R01", "Get-Content -Path 'notes.txt' -Tail 4", "读取文件文本内容，路径「notes.txt」，读取末尾 4 行"],
  ["R02", "git diff --cached", "查看 Git 差异，查看已暂存的变更"],
  ["R03", "git worktree list", "列出 Git 工作树"],
  ["R04", "Remove-Item a.txt -WhatIf", "删除文件或目录，路径「a.txt」，仅预演"],
];

for (const [id, command, summary, details = []] of baselineCases) {
  test(`PowerShell 0.6.0 ${id}`, () => {
    const result = legacyResult(explainCommand(command, "pwsh", builtIns));
    assert.equal(result.summary, summary);
    for (const detail of details) assert.ok(result.details.some((text) => detail.test(text)), result.details.join("\n"));
    if (id === "A01" || id === "Q") {
      assert.deepEqual(result.ruleIds, ["ps-invoke-restmethod", "ps-where-object", "ps-select-object"]);
    }
  });
}

const secondRequest = request.replace("/data", "/other");
const alternate = query.replaceAll("$data", "$response").replace("example.com/data", "api.example.org/list")
  .replace(".items", ".records").replaceAll("name", "title").replace("alpha|beta", "draft|final|archive");
const filterSummary = "筛选 name 包含「alpha」或「beta」的条目 → 显示这些条目的 name 值";
const noOrigin = `读取 $data.items → ${filterSummary}`;
const partial = "按条件筛选对象 → 显示筛选结果的 name 值";
const compound = query.replace("-match 'alpha|beta'", "-match 'alpha' -and (Test-Path $_.path)");
const cases = [
  ["A02", query.replaceAll("$data", "$response"), querySummary, [], /\$data/],
  ["A03/list", query.replace("example.com/data", "api.example.org/list"), querySummary.replace("example.com/data", "api.example.org/list")],
  ["A03/other", query.replace("example.com/data", "api.example.org/other"), querySummary.replace("example.com/data", "api.example.org/other")],
  ["A04", query.replace(".items", ".records").replaceAll("name", "title"), querySummary.replace("items", "records").replaceAll("name", "title")],
  ["A05/one", query.replace("alpha|beta", "caption"), querySummary.replace("「alpha」或「beta」", "「caption」")],
  ["A05/three", query.replace("alpha|beta", "draft|final|archive"), querySummary.replace("「alpha」或「beta」", "「draft」「final」或「archive」")],
  ["A06/eq", query.replace("-match 'alpha|beta'", "-eq 'ready'"), querySummary.replace("包含「alpha」或「beta」", "等于「ready」")],
  ["A06/ne", query.replace("-match 'alpha|beta'", "-ne 'ready'"), querySummary.replace("包含「alpha」或「beta」", "不等于「ready」")],
  ["A06/integer", query.replace("-match 'alpha|beta'", "-eq -2"), querySummary.replace("包含「alpha」或「beta」", "等于 -2")],
  ...[["gt", "大于"], ["ge", "大于或等于"], ["lt", "小于"], ["le", "小于或等于"]].map(([op, phrase]) => [
    `A07/${op}`, query.replaceAll("name", "size").replace("-match 'alpha|beta'", `-${op} 1048576`),
    querySummary.replaceAll("name", "size").replace("包含「alpha」或「beta」", `${phrase} 1048576`),
  ]),
  ["A08/get", query.replace("-Uri", "-Method GET -Uri"), querySummary],
  ["A08/reordered", query.replace(request, `${request} -Method GET`), querySummary],
  ["A08/case", query.replace("Invoke-RestMethod -Uri", "iNvoke-rEstMethod -uRi").replace("Where-Object", "WHERE-OBJECT").replace("-ExpandProperty", "-EXPANDPROPERTY"), querySummary],
  ["A08/newline", query.replaceAll(" | ", " |\n  "), querySummary],
  ["A08/continuation", query.replace("-Uri", "`\r\n-Uri"), querySummary],
  ["A08/assignment-newline", query.replace("$data = ", "$data = # 保存响应\n"), querySummary],
  ["A08/compact", query.replace(".name -match 'alpha|beta'", ".name-match'alpha|beta'"), querySummary],
  ["A08/unicode", query.replace(".items", ".条目").replaceAll("name", "名称"), querySummary.replace("items", "条目").replaceAll("name", "名称")],
  ["A08/comment", query.replace("$data.items", "<# source #> $DATA.items"), querySummary],
  ["A08/attached", query.replace("-Uri ", "-Uri:").replace("-ExpandProperty ", "-ExpandProperty:"), querySummary],
  ["A09", query.replace("Where-Object", "where").replace("Select-Object", "select"), querySummary],
  ["A10/post", `${request} -Method POST -Body $payload`, "向 example.com/data 发送 POST 请求，请求携带请求体", [/访问网络/], /获取数据/],
  ["A10/file", `${request} -OutFile response.json`, "从 example.com/data 获取数据，将响应保存到「response.json」"],
  ["A/combined", alternate, "从 api.example.org/list 获取数据 → 从返回的 records 中筛选 title 包含「draft」「final」或「archive」的条目 → 显示这些条目的 title 值", []],
  ["P01", `$ErrorActionPreference='Stop'; ${query}`, `设置为遇到 PowerShell 错误时停止；${querySummary}`, [/访问网络/]],
  ["P02", `${request} | ${filter} | ${select}`, querySummary.replace("返回的 items ", "返回的数据"), [], /保存到/],
  ["P03", "$saved = Remove-Item sample.txt", "删除文件或目录，路径「sample.txt」", []],
  ["P03/compound", "$saved += Remove-Item sample.txt", "对 $saved 相加或追加 Remove-Item sample.txt，具体行为取决于变量类型", []],
  ["P04", "$saved = Invoke-Example", "Invoke-Example 词典未定义，将该命令的输出保存到 $saved", []],
  ["P05/stop", "$ErrorActionPreference='Stop'", "设置为遇到 PowerShell 错误时停止"],
  ["P05/literal", "$count=5", "将 5 保存到 $count"],
  ["P06/between", `${request}; $ErrorActionPreference='Stop'; ${secondRequest}`, "从 example.com/data 获取数据；设置为遇到 PowerShell 错误时停止；从 example.com/other 获取数据", [/访问网络/]],
  ["P06/reset", `$ErrorActionPreference='Stop'; ${request}; $ErrorActionPreference='Continue'; ${secondRequest}`,
    "设置为遇到 PowerShell 错误时停止；从 example.com/data 获取数据；将 $ErrorActionPreference 设置为「Continue」；从 example.com/other 获取数据", [/访问网络/]],
  ["L01", compound, `从 example.com/data 获取数据 → ${partial}`, [], /包含「alpha」/],
  ["L02", query.replace(` | ${select}`, ` | Invoke-Example | ${select}`), querySummary.replace("显示这些条目的", "Invoke-Example 词典未定义 → 显示上一阶段结果的")],
  ["L03", `$data = ${request}; $data=42; ${pipeline}`, `从 example.com/data 获取数据；将 42 保存到 $data；${noOrigin}`, [], /返回的 items/],
  ["L04/reassigned", `$data = ${request}; $DATA = ${secondRequest}; ${pipeline}`, `从 example.com/data 获取数据；${querySummary.replace("/data", "/other")}`, []],
  ["L04/unknown", `$data = ${request}; $data = Invoke-Example; ${pipeline}`, `从 example.com/data 获取数据；Invoke-Example 词典未定义，将该命令的输出保存到 $data；${noOrigin}`, [], /返回的 items/],
  ["L05/member", `$data = ${request}; $DATA.items = 42; ${pipeline}`, `从 example.com/data 获取数据；将 $DATA 的 items 属性设为42；${noOrigin}`, [], /返回的 items/],
  ["L05/unknown", `$data = ${request}; Invoke-Example; ${pipeline}`, `从 example.com/data 获取数据；Invoke-Example 词典未定义；${noOrigin}`, [], /返回的 items/],
  ["L05/branch", `$data = ${request}; if ($ok) { $data = $other }; ${pipeline}`, `从 example.com/data 获取数据；按条件分支；${noOrigin}`, [], /返回的 items/],
  ["L06", `${query} | Out-File -FilePath result.txt`, /获取数据 → .*筛选.* → 取出这些条目的 name 值并交给下一步 → .*写入.*result\.txt/, [], /显示这些条目/],
  ...[["&&", "成功"], ["||", "失败"]].flatMap(([joiner, condition]) => [
    [`L07/${condition}/7`, `${query} ${joiner} Get-Location`, `${querySummary}；若${condition}，查看当前工作目录`],
    [`L07/${condition}/5.1`, `${query} ${joiner} Get-Location`, "无法可靠识别此 Shell 语法", [], null, "powershell.exe"],
    [`L07/guard/${condition}`, `Get-Location ${joiner} ${pipeline}`, `查看当前工作目录；若${condition}，${noOrigin}`],
  ]),
  ["L08/regex", query.replace("alpha|beta", "^alpha.*$"), `从 example.com/data 获取数据 → ${partial}`, [], /包含「\^alpha/],
  ["L08/variable", query.replace("'alpha|beta'", "$pattern"), `从 example.com/data 获取数据 → ${partial}`, [], /包含「\$pattern/],
  ["L08/headers", query.replace(request, `${request} -Headers @{ 'User-Agent' = (Get-Location) }`), `从 example.com/data 获取数据，这些请求参数需以原文为准：-Headers；${noOrigin}`, [/访问网络/], /返回的 items/],
  ["L08/method", `${request} -Method $method`, "调用 Web 接口并解析响应，请求目标：example.com/data，这些请求参数需以原文为准：-Method", [/访问网络/], /获取数据/],
  ["L08/uri", "Invoke-RestMethod -Uri $address -Method POST", "调用 Web 接口并解析响应，方法「POST」，这些请求参数需以原文为准：-Uri", [/访问网络/]],
  ["L09/quote", query.replace("beta'", "beta"), "无法可靠识别此 Shell 语法"],
  ["L09/brace", query.replace(" }", ""), "无法可靠识别此 Shell 语法"],
  ["L10/Q/5.1", query, querySummary, [], null, "powershell.exe"],
  ["L10/A01/5.1", screenshot, screenshotSummary, [/访问网络/], null, "powershell.exe"],
  ["L10/isolated", pipeline, noOrigin, [], /返回的 items/],
  ["L/source-without-field", query.replace("$data.items", "$DATA"), querySummary.replace("返回的 items ", "返回的数据")],
  ["L/source-direct-select", query.replace(`${filter} | `, ""), "从 example.com/data 获取数据 → 显示返回的 items 的 name 值"],
  ["L/conditional-write", `Get-Location && $data = ${secondRequest}; ${pipeline}`, `查看当前工作目录；若成功，从 example.com/other 获取数据；${noOrigin}`, [], /返回的 items/],
];

for (const [id, command, summary, details = [], forbidden, shell = "pwsh"] of cases) {
  test(`PowerShell 0.6.0 ${id}`, () => {
    const result = legacyResult(explainCommand(command, shell, builtIns));
    if (typeof summary === "string") assert.equal(result.summary, summary);
    else assert.match(result.summary, summary);
    for (const detail of details) assert.ok(result.details.some((text) => detail.test(text)), result.details.join("\n"));
    if (forbidden) assert.doesNotMatch([result.summary, ...result.details].join("\n"), forbidden);
  });
}

const tableToRecord = '$obj=[ordered]@{}; 1..20 | ForEach-Object { $obj["col$_"] = $_ }; [pscustomobject]$obj';
const gExpressions = [
  ["G01", "1..20", "生成从 1 到 20 的整数序列"],
  ["G01", "20..1", "生成从 20 到 1 的降序整数序列"],
  ["G01", "$cols=1..20", "生成从 1 到 20 的整数序列", []],
  ["G01", "1..600", "生成从 1 到 600 的整数序列"],
  ["G01", "-2..2", "生成从 -2 到 2 的整数序列"],
  ["G02", "$items=@()", "创建空列表", []],
  ["G02", "$items=@(1,2,3)", "创建包含 3 项的列表：1、2、3", []],
  ["G02", "$items=@(Get-ChildItem -File)", "收集命令结果：列出目录内容，只列出文件", [], ["ps-get-child-item"]],
  ["G03", "$obj=@{}", "创建空键值集合", []],
  ["G03", "$obj=[ordered]@{}", "创建保留添加顺序的空键值集合", []],
  ["G03", "$obj=@{name='a;b';count=2}", "创建键值集合，字段：name、count", []],
  ["G04", "$obj=[ordered]@{Name='a';Count=2}; [pscustomobject]$obj",
    "创建保留添加顺序的键值集合，字段：Name、Count；将 $obj 整理成一条记录，字段：Name、Count"],
  ["G04", "[pscustomobject]@{Name='a';Count=2}", "将键值集合整理成一条记录，字段：Name、Count"],
  ["G05", "'普通文本'", "输出文本「普通文本」"],
  ["G05", '"你好 $name"', "输出文本「你好 $name」（插入 $name 的值）"],
  ["G05", '$text="你好 $name"', "将文本「你好 $name」（插入 $name 的值）保存到 $text"],
  ["G06", '"环境变量总数：$((Get-ChildItem Env:).Count)"', "统计环境变量数量，并输出文本「环境变量总数：〈数量〉」", [], ["ps-get-child-item"]],
  ["G06", '$text="环境变量总数：$((Get-ChildItem Env:).Count)"', "统计环境变量数量，并将文本「环境变量总数：〈数量〉」保存到 $text", [], ["ps-get-child-item"]],
  ["G06", "(Get-ChildItem Env:).Count", "统计环境变量数量", [], ["ps-get-child-item"]],
  ["G06", "$obj.Name", "读取 $obj.Name"],
  ["G06", "$items.Count", "读取 $items 的 Count（数量）"],
  ["G07", '"row {0:000}" -f 1', /1.*按模板「row \{0:000\}」生成文本（数字补零至至少三位）/],
  ["G07", '"item {0}" -f 2', /2.*按模板「item \{0\}」生成文本/],
  ["G07", 'ForEach-Object { "item {0}" -f $_ }', "用每一项按模板「item {0}」生成文本"],
  ["G08", '1..600 | ForEach-Object { "row {0:000}" -f $_ }',
    "生成从 1 到 600 的整数序列 → 用每个数字按模板「row {0:000}」生成文本（数字补零至至少三位），例如「row 001」"],
  ["G08", '5..3 | % { "entry {0}" -f $_ }', "生成从 5 到 3 的降序整数序列 → 用每个数字按模板「entry {0}」生成文本"],
  ["G09", 'Get-ChildItem -File | ForEach-Object { Get-Content -LiteralPath $_.FullName -Tail 1 }',
    "列出目录内容，只列出文件 → 对每个文件：读取最后一行", [], ["ps-get-child-item", "ps-foreach-object", "ps-get-content"]],
  ["G09", '1..2 | ForEach-Object { Copy-Item -Path a.txt -Destination b.txt }',
    /整数序列 → 对每一项：将「a\.txt」复制到「b\.txt」/, [/同名项可能被覆盖/]],
  ["G09", '1..2 | ForEach-Object { $last = $_ }', /整数序列 → 对每一项，将当前项保存到 \$last/],
  ["G10", tableToRecord, /创建保留添加顺序的空键值集合；生成从 1 到 20 的整数序列 → .*col1 至 col20.*对应数字；将 \$obj 整理成一条记录/,
    []],
  ["G10", tableToRecord.replace("1..20", "1..3").replace("col", "field"),
    /空键值集合；生成从 1 到 3 的整数序列 → .*field1 至 field3.*对应数字；将 \$obj 整理成一条记录/],
  ["G20", `$a = "外层'内层单引号'完成"; $b = '外层"内层双引号"完成'`,
    `将文本「外层'内层单引号'完成」保存到 $a；将文本「外层"内层双引号"完成」保存到 $b`],
  ["G20", `$a = "外层'内层;单引号'|完成"; $b = '外层"内层|双引号";完成'`,
    `将文本「外层'内层;单引号'|完成」保存到 $a；将文本「外层"内层|双引号";完成」保存到 $b`],
  ["G20", `$a="双引号""内;部""|文字"; $b='单引号''内部'`,
    `将文本「双引号"内;部"|文字」保存到 $a；将文本「单引号'内部」保存到 $b`],
];

const rowsExport = "$rows | Export-Csv -Path result.csv";
const tee = "Write-Output 'hello' | Tee-Object -FilePath result.txt";
const gRules = [
  ["G11", "Get-Process | Sort-Object -Property CPU -Descending", / → 按 CPU 字段从大到小排列$/],
  ["G11", "Get-Process | Sort-Object CPU", / → 按 CPU 字段从小到大排列$/],
  ["G11", "Get-Process | Group-Object -Property Name", / → 将 Name 字段相同的条目放到同一组$/],
  ["G11", "Get-Process | Group-Object Name", / → 将 Name 字段相同的条目放到同一组$/],
  ["G11", "Get-Process | Measure-Object", / → 统计输入一共有多少项$/],
  ...[["Sum", "合计"], ["Average", "平均值"], ["Minimum", "最小值"], ["Maximum", "最大值"]].map(([flag, label]) =>
    ["G11", `Get-Process | Measure-Object -Property CPU -${flag}`, new RegExp(` → 计算 CPU 字段的${label}$`)]),
  ["G12", "Compare-Object -ReferenceObject $left -DifferenceObject $right -Property Name",
    "按 Name 字段比较参考数据 $left 和待比较数据 $right"],
  ["G12", "Compare-Object -ReferenceObject @('a','b') -DifferenceObject 'c','d' -Property Name",
    /按 Name 字段比较参考数据 列表（「a」、「b」） 和待比较数据 列表（「c」、「d」）/],
  ["G13", "$obj | Get-Member", "读取 $obj → 查看输入数据的类型、包含的信息和可用操作"],
  ["G13", "$obj | Get-Member -Name Name", /操作，筛选名称「Name」$/],
  ["G14", "Write-Output 'hello'", "输出文本「hello」"],
  ["G14", "Write-Output -InputObject $value", /输出.*\$value/],
  ["G14", "Write-Output 1.5", /输出.*1\.5/],
  ["G14", "Write-Output 'hello' | Out-String", "把文本「hello」交给下一步 → 把前面的显示结果整理成文本"],
  ["G15", tee, /交给下一步 → 输出一份结果，另一份写入（覆盖同名文件）「result\.txt」/],
  ["G15", `${tee} -Append`, /交给下一步 → 输出一份结果，另一份追加到「result\.txt」/],
  ["G15", `${tee} -Append | Out-String`, /交给下一步 → 把一份结果交给下一步，另一份追加到「result\.txt」 → 把前面的显示结果整理成文本/],
  ["G15", tee.replace("-FilePath result.txt", "-Variable saved"), /交给下一步 → 输出一份结果，另一份保存到变量 \$saved/],
  ["G15", tee.replace("-FilePath", "-LiteralPath"), /交给下一步 → 输出一份结果，另一份写入（覆盖同名文件）「result\.txt」/],
  ["G16", "Get-Content data.json -Raw | ConvertFrom-Json", /读取文件文本内容.*data\.json.*作为单个字符串读取 → 读出前面文本中的 JSON 数据/],
  ["G16", "$obj | ConvertTo-Json", "读取 $obj → 将前面的数据整理成 JSON 文本"],
  ["G16", "ConvertFrom-Json -InputObject $json", /读出.*\$json.*中的 JSON 数据/],
  ["G16", "ConvertTo-Json -InputObject $obj -Depth 4 -Compress", /将.*\$obj.*整理成 JSON 文本，序列化深度 4，压缩输出格式/],
  ["G17", "Import-Csv -Path data.csv", "读取 CSV 表格「data.csv」中的各行"],
  ["G17", "Import-Csv -LiteralPath data.csv -Delimiter ';' -Encoding UTF8", "读取 CSV 表格「data.csv」中的各行，使用分隔符「;」，编码「UTF8」"],
  ["G17", rowsExport, "读取 $rows → 把前面的数据按列写入 CSV 表格「result.csv」", [/写入 CSV 数据.*覆盖/]],
  ["G17", `${rowsExport} -Append`, "读取 $rows → 把前面的数据按列追加到 CSV 表格「result.csv」"],
  ["G17", `${rowsExport} -NoClobber`, "读取 $rows → 把前面的数据按列写入 CSV 表格「result.csv」，保护已有文件"],
  ["G17", `${rowsExport} -WhatIf`, "读取 $rows → 仅预演：把前面的数据按列写入 CSV 表格「result.csv」"],
  ...["Invoke-WebRequest", "Invoke-RestMethod"].flatMap((name) => {
    const read = name === "Invoke-WebRequest" ? "获取网页响应" : "获取数据";
    const call = `${name} -Uri 'https://example.com/a'`;
    return [
      ["G18", call, `从 example.com/a ${read}`],
      ["G18", `${call} -OutFile page.txt`, `从 example.com/a ${read}，将响应保存到「page.txt」`],
      ["G18", `${call} -Method POST`, "向 example.com/a 发送 POST 请求"],
    ];
  }),
  ["G19", "Where-Object { $_.size -gt 1 -and $_.name -ne 'draft' }", "筛选 size 大于 1，且 name 不等于「draft」的条目"],
  ["G19", "Where-Object { $_.name -match 'alpha|beta' -or $_.size -le 8 }", /筛选 name 包含「alpha」或「beta」，或 size 小于或等于 8/],
  ["G19", "Select-Object -First 5", "只取前 5 项"],
  ["G19", "Select-Object -Last 2", "只取末尾 2 项"],
  ["G19", "Select-Object -Skip 3", "跳过开头 3 项"],
  ["G19", "Select-Object -Property Name", "显示每项的字段：Name"],
  ["G19", "Select-Object -Property 'Name','CPU'", "显示每项的字段：Name、CPU"],
];

for (const [id, command, summary, expectedDetails = [], ruleIds] of [...gExpressions, ...gRules]) {
  for (const shell of ["pwsh", "powershell.exe"]) {
    test(`PowerShell 0.6.0 ${id} ${shell}: ${command}`, () => {
      const result = legacyResult(explainCommand(command, shell, builtIns));
      if (typeof summary === "string") assert.equal(result.summary, summary);
      else assert.match(result.summary, summary);
      for (const detail of expectedDetails) assert.ok(result.details.some((text) => detail.test(text)), result.details.join("\n"));
      if (ruleIds) assert.deepEqual(result.ruleIds, ruleIds);
      assert.doesNotMatch(result.summary, /尚未解释|暂未解析|词典未定义|无法可靠识别/);
    });
  }
}

const bCases = [
  ["B01", "$value=[datetime]::Now", "右侧表达式「[datetime]::Now」尚无详细解释，将表达式的结果保存到 $value", [], []],
  ["B01", "$value=New-UnknownValue", "New-UnknownValue 词典未定义，将该命令的输出保存到 $value", [], []],
  ["B01", "$list=@(Get-ChildItem; Unknown-Command)", "右侧表达式「@(Get-ChildItem; Unknown-Command)」尚无详细解释，将表达式的结果保存到 $list", [], []],
  ["B01", '$text="hello $(Unknown-Command)"', '右侧表达式「"hello $(Unknown-Command)"」尚无详细解释，将表达式的结果保存到 $text', [], []],
  ["B02", compound, `从 example.com/data 获取数据 → ${partial}`, ["访问网络：example.com/data"], ["ps-invoke-restmethod", "ps-where-object", "ps-select-object"]],
  ["B02", "Where-Object { $_.name -match '^alpha.*$' }", "按条件筛选对象", [], ["ps-where-object"]],
  ["B02", "Where-Object -Property Name -EQ 'ready'", "按条件筛选对象，属性「Name」", [], ["ps-where-object"]],
  ["B03", "1..4 | ForEach-Object { Invoke-Example; Write-Host 'done' }",
    "生成从 1 到 4 的整数序列 → 对输入对象逐个执行操作", [], ["ps-foreach-object"]],
  ["B03", "1..4 | ForEach-Object { if ($flag) { Write-Host 'done' } }",
    "生成从 1 到 4 的整数序列 → 对输入对象逐个执行操作", [], ["ps-foreach-object"]],
  ["B03", '1..4 | ForEach-Object { "row {0:X} {1}" -f $_,2 }',
    "生成从 1 到 4 的整数序列 → 对输入对象逐个执行操作", [], ["ps-foreach-object"]],
  ["B07", `$data = ${request}; $data=[datetime]::Now; ${pipeline}`,
    `从 example.com/data 获取数据；右侧表达式「[datetime]::Now」尚无详细解释，将表达式的结果保存到 $data；${noOrigin}`, ["访问网络：example.com/data"], ["ps-invoke-restmethod", "ps-where-object", "ps-select-object"]],
  ["B09", "$saved=Invoke-Example; Copy-Item source.txt destination.txt | Out-File -FilePath log.txt -Append && Invoke-Example",
    "Invoke-Example 词典未定义，将该命令的输出保存到 $saved；将「source.txt」复制到「destination.txt」 → 将格式化输出写入文件，文件「log.txt」，追加到末尾；若成功，Invoke-Example 词典未定义",
    ["创建目标副本到「destination.txt」，同名项可能被覆盖", "向文件追加格式化输出到「log.txt」"], ["ps-copy-item", "ps-out-file"]],
  ["B09", "Copy-Item source.txt destination.txt | Out-File -FilePath log.txt -NoClobber",
    "将「source.txt」复制到「destination.txt」 → 将格式化输出写入文件，文件「log.txt」，保护已有文件",
    ["创建目标副本到「destination.txt」，同名项可能被覆盖", "目标不存在时写入文件「log.txt」"], ["ps-copy-item", "ps-out-file"]],
  ["B10", "Invoke-Example", "Invoke-Example 词典未定义", [], []],
  ["B10", "Get-Location | 1..20", "查看当前工作目录 → 1..20 词典未定义", [], ["ps-get-location"]],
  ["B10", "Where-Object { $_.name -eq 'ready'", "无法可靠识别此 Shell 语法", [], []],
  ["B10", "1..20", "", [], [], "unknown"],
];

for (const [id, command, summary, details, ruleIds, shell = "pwsh"] of bCases) {
  test(`PowerShell 0.6.0 ${id}: ${command}`, () => {
    assert.deepEqual(visibleExplanation(command, shell), { summary, details, ruleIds });
  });
}

function visibleExplanation(command, shell, rules = builtIns) {
  const { summary, details, ruleIds } = explainCommand(command, shell, rules);
  return { summary: withoutAssignmentTarget(summary), details, ruleIds };
}

for (const [id, command, , , , shell = "pwsh"] of [
  ...baselineCases, ...cases,
]) {
  test(`PowerShell 0.6.0 B04 mixed ${id}`, () => {
    const uncovered = "Copy-Item -Path from.txt -Destination to.txt";
    const baseline = "将「from.txt」复制到「to.txt」";
    const effect = "创建目标副本到「to.txt」，同名项可能被覆盖";
    const original = visibleExplanation(command, shell);
    const mixed = visibleExplanation(`${uncovered}; ${command}`, shell);
    if (original.summary === "无法可靠识别此 Shell 语法") assert.deepEqual(mixed, original);
    else {
      assert.equal(mixed.summary, `${baseline}；${original.summary}`);
      assert.deepEqual(mixed.details.map((detail) => detail.replace(/^第 \d+ 步：/, "")),
        [effect, ...original.details.map((detail) => detail.replace(/^第 \d+ 步：/, ""))]);
      assert.deepEqual(mixed.ruleIds, ["ps-copy-item", ...original.ruleIds]);
    }
  });
}

test("0.7.0 preserves dictionary invocations outside the planned enhancements", async () => {
  const baseline = JSON.parse(await readFile(new URL("fixtures/explanations-060.json", import.meta.url), "utf8"));
  const enhanced = new Set(["ps-invoke-restmethod", "ps-invoke-webrequest", "ps-copy-item", "ps-move-item", "ps-rename-item", "ps-out-file",
    "rg", "curl", "bash-grep", "bash-head", "bash-tail", "bash-sed", "bash-awk", "bash-cut", "bash-wc", "bash-cp", "bash-mv", "bash-rm", "bash-mkdir", "bash-xargs",
    "git-log", "git-diff", "git-restore", "git-reset", "git-clean", "npm-install", "npm-run", "npm-exec", "pnpm-run", "pnpm-install", "uv-sync", "uv-run"]);
  let unchanged = 0;
  for (const row of baseline) {
    const actual = visibleExplanation(row.command, row.shell);
    assert.deepEqual(actual.ruleIds, row.ruleIds, row.command);
    if (enhanced.has(row.id)) continue;
    assert.deepEqual(actual, { summary: row.summary, details: row.details, ruleIds: row.ruleIds }, row.command);
    unchanged += 1;
  }
  assert.ok(unchanged > 300);
  assert.equal(builtIns.length, 223);
});

test("PowerShell 0.6.0 B06: user summary, effect and rule ID survive an enhancement-shaped command", () => {
  const rule = { id: "ps-select-object", shell: "powershell", command: "Select-Object", summary: "用户选项说明",
    parameters: { "-ExpandProperty": "自定义参数" }, effects: ["用户补充说明"], source: "rules.md" };
  const command = "select -ExpandProperty path";
  assert.deepEqual(visibleExplanation(command, "pwsh", mergeRules(builtIns, [rule])), {
    summary: "用户选项说明，展开属性「path」", details: ["用户补充说明"], ruleIds: ["ps-select-object"],
  });
  assert.deepEqual(visibleExplanation(command, "pwsh", builtIns.filter(({ id }) => id !== rule.id)), {
    summary: "select 词典未定义", details: [], ruleIds: [],
  });
});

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
  assert.match(builtInMarkdown, /\r?\n {4}\{\r?\n {6}"id": /);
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
  assert.deepEqual(explain('cat <<EOF\ngit status\nEOF').ruleIds, ['cat']);
});
