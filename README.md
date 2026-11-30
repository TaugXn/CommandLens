# CommandLens · 命令透镜

**看懂 AI Agent 执行的命令和文件操作。**

命令透镜可以捕获 Agent 执行的终端命令和原生文件工具调用，把命令含义、文件操作和执行状态放在一起显示。支持 Codex、Claude Code、DSH 和 HanaAgent。

**当前解释流程使用本地代码和规则，不发送模型推理请求。** 被解释的命令本身仍可能访问网络，例如 `curl`、下载依赖或 `git fetch`；那是该操作的行为，与命令透镜的解释过程无关。

> 当前版本：**1.0.0**。[下载安装包](https://github.com/TaugXn/CommandLens/releases/latest) · [发布说明](RELEASE-1.0.0.md)。

## 能做什么

| 原命令 | 中文说明示例 |
| --- | --- |
| `$root = Join-Path $PWD 'dist'` | 在当前目录下拼接 dist 路径，将结果保存到 $root |
| `Get-Content -Path notes.txt -Tail 5` | 读取 notes.txt 的末尾 5 行 |
| 多行文本通过管道交给 `python -` | 提供多行文本，由 Python 从标准输入读取并作为脚本执行 |

- 查看命令、参数、管道、赋值和脚本输入的说明，展开原文与有限输出。
- 同时显示终端调用与原生文件工具的新建、写入、修改、删除、移动、重命名。
- 按会话查看记录，区分宿主报告的成功、失败、拒绝和结果未知。
- 编辑本地词典，添加或修改常用命令的中文说明。

## 怎么实现

**程序读取本地规则文件，把里面的文字资料加载到内存，再用代码查找和组合这些资料。** DSH 的随包规则在构建时编入程序，用户规则仍从本地文件读取。

解释流程：宿主 Hook、事件或本地日志提供记录 → 根据 PowerShell／Bash 语法识别命令、参数、管道与赋值 → 匹配本地词典并组合说明 → 与宿主状态和输出一起显示。

原生文件工具根据宿主提供的结构化动作使用独立模板；修改普通命令词典，通常不会改变这类工具的显示方式。Python／JavaScript 内嵌脚本只解释调用方式，正文保留在命令原文。

词典未收录的命令显示“词典未定义”，未知 Shell 保留原文。DSH 当前采集内置 bash、pwsh 及原生文件工具，尚不采集 dsh-ops 的 ops_* 工具。

## 用户安装

先准备对应宿主。源码构建步骤见 [开发文档](docs/DEVELOPMENT.md)。

| 安装包 | 用途 | 运行环境 |
| --- | --- | --- |
| [command-lens-windows-1.0.0.zip](https://github.com/TaugXn/CommandLens/releases/latest/download/command-lens-windows-1.0.0.zip) | Codex、Claude Code、DSH 本地安装 | Windows；Codex／Claude 的脚本使用 Node.js 24 或更新版本 |
| [app-command-lens-1.0.0.zip](https://github.com/TaugXn/CommandLens/releases/latest/download/app-command-lens-1.0.0.zip) | Hana App Manager | HanaAgent 1.3.6-beta 验证基线 |
| [SHA256SUMS.txt](https://github.com/TaugXn/CommandLens/releases/latest/download/SHA256SUMS.txt) | 校验下载的 ZIP | PowerShell Get-FileHash |

### Codex

1. 把 Windows 通用包解压到固定目录，进入其中带版本号的文件夹。
2. 运行 `node integrations/install.mjs install codex`，在 Codex 的 Hooks 设置或 Review hooks 中审阅、信任两个 CommandLens Hook。
3. 添加名为 command-lens 的本地 STDIO MCP：命令填 node；参数填解压目录中 integrations/codex-mcp.mjs 的绝对路径，路径作为一个参数。
4. 在新会话右侧“新建标签页 → 更多工具 → 插件和 MCP → 命令透镜”打开，选择要查看的会话。

浏览器备用入口：运行 `node integrations/panel.mjs codex --install`，打开输出的本地链接；此命令登记当前用户的登录任务。用 `node integrations/panel.mjs codex --link` 找回同一链接。旧会话的原生面板空白时，可在新会话打开或使用备用入口。

### Claude Code

在 Windows 包目录运行：

```powershell
node integrations/install.mjs install claude
```

状态栏显示最近记录。用 `node integrations/panel.mjs claude '会话ID'` 打开该会话的浏览器面板。安装器保留已有状态栏的输出，卸载时恢复。Claude 以代码检查及隔离安装、升级、事件和卸载测试验收。

### DeepSeek Harness（DSH）

目标兼容版本：0.2.1-rc.5。在“插件 → 添加插件”输入：

```text
https://github.com/TaugXn/CommandLens
```

根包附带可运行客户端；此安装方式的匿名下载和真实窗口验收在仓库公开后完成。重启宿主，在会话右侧标签选择“命令透镜”。旧版沿用相同包名和插件 ID，升级后应只显示一个命令透镜。

本地 ZIP 方式：完全退出 DSH，在 Windows 包目录运行后重启：

```powershell
dsh plugin --profile desktop add --prefer-offline "file:$((Resolve-Path 'integrations/dsh').Path.Replace('\', '/'))"
```

使用 dsh web 时将 desktop 换成 web。

### HanaAgent

下载 Hana ZIP，在 App Manager 的导入入口选择该 ZIP，审阅权限并安装。在卡片中心手动打开“命令透镜”，卡片跟随当前聊天。升级时导入同 ID 的新版 ZIP。

## Agent安装

首次获取无需已有 CommandLens 目录。下面在 PowerShell 查询最新正式版、下载并校验 Windows 包，解压到当前用户的固定目录；将 host 设为 codex 或 claude。指定版本时只改 version，留空取最新正式版。

```powershell
$hostName = 'codex'
$version = ''
$api = 'https://api.github.com/repos/TaugXn/CommandLens/releases'
$release = Invoke-RestMethod $(if ($version) { "$api/tags/v$version" } else { "$api/latest" })
if ($release.draft -or $release.prerelease) { throw '需要正式 Release' }
$v = $release.tag_name.TrimStart('v')
$name = "command-lens-windows-$v.zip"
$asset = @($release.assets | Where-Object name -eq $name)
$sumsAsset = @($release.assets | Where-Object name -eq 'SHA256SUMS.txt')
if ($asset.Count -ne 1 -or $sumsAsset.Count -ne 1) { throw 'Release 资产不完整' }
$work = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
New-Item -ItemType Directory $work | Out-Null
$zip = Join-Path $work $name
Invoke-WebRequest $asset[0].browser_download_url -OutFile $zip
$sums = (Invoke-WebRequest $sumsAsset[0].browser_download_url).Content
$line = @($sums -split '\r?\n' | Where-Object { $_ -match ('^[a-fA-F0-9]{64}\s+\*?' + [regex]::Escape($name) + '$') })
if ($line.Count -ne 1 -or (Get-FileHash $zip -Algorithm SHA256).Hash -ne ($line[0] -split '\s+')[0]) { throw 'SHA-256 校验失败' }
$base = Join-Path $env:LOCALAPPDATA 'Programs/CommandLens'
if (Test-Path (Join-Path $base "command-lens-windows-$v")) { throw '目标目录已存在，请按更新说明替换原安装目录' }
Expand-Archive $zip -DestinationPath $base
Set-Location (Join-Path $base "command-lens-windows-$v")
node integrations/install.mjs install $hostName
if ($LASTEXITCODE -ne 0) { throw '宿主配置安装失败' }
```

然后完成上面的宿主内步骤，包括 Codex MCP 添加与 Hook 信任。

DSH：运行 `dsh plugin --profile desktop add github:TaugXn/CommandLens`，重启后核对右侧标签。其插件管理器负责下载、安装与恢复。

Hana：将示例中的资产名改成 `app-command-lens-$v.zip`，使用同样的校验流程。拿到 ZIP 绝对路径后调用宿主 `extension_manager`：kind 为 app、action 为 install，source 为 `{type:"local",path:"ZIP绝对路径"}`。返回 awaiting_confirmation 时报告待审阅；用户确认后用原 stagedId 调用 status，核对安装结果。下载完成和安装生效分别报告。

## 基本使用

- Codex、Claude、DSH 点击记录展开；Hana 点击记录正文。命令原文和输出均默认收起，收起时只显示标题，点击后在下一行显示内容。各折叠区独立开合，刷新保留状态。
- Codex 原生／浏览器面板自动刷新，DSH 随事件更新，Hana 定时读取快照。自动刷新保留展开和阅读位置。
- 清理 Codex／Claude：运行 `node integrations/install.mjs clear codex --all` 或 `clear codex --session '会话ID'`；Claude 将 codex 换为 claude。Hana 在卡头菜单清理当前／全部聊天。规则和宿主聊天历史保留。

### 面板状态

| 面板状态 | 实际含义 |
| --- | --- |
| 已提交 | 已收到操作开始通知，可能还在等待执行或审批。 |
| 运行中 | 已有运行证据，例如仍在活动的进程。 |
| 成功 | 宿主报告成功；终端有退出码时通常为 0，显示为“成功 (0)”。 |
| 失败 | 宿主报告失败，或返回非零退出码；有退出码时显示为“失败 (N)”。 |
| 已拒绝 | 文件工具收到明确拒绝等结果。 |
| 结果未知 | 当前信息不足以确认最终结果。 |

“结果未知”在后来拿到退出证据时可以更新。已确定结束的记录会避免被迟到的开始事件倒退回去。文件工具的结果不依赖数字退出码。

“成功”说明的是宿主报告的执行结果。例如，查找命令正常结束，并不代表一定找到了你想找的文件，还需要看输出内容。

## 数据保存与记录限制

记录保存在本机，各宿主的位置如下：

| 宿主 | 保存位置与来源 |
| --- | --- |
| Codex／Claude | Hook 记录默认位于 `%LOCALAPPDATA%\CommandLens\codex\`、`%LOCALAPPDATA%\CommandLens\claude\`。设置 `COMMANDLENS_DATA_DIR` 时，改用该目录下的对应子目录。Codex 还会读取本机会话日志并合并记录。 |
| DSH | 从宿主当前会话的事件记录生成面板视图；退出码补充记录也写入宿主会话日志，插件不另存一份完整命令历史。 |
| Hana | 记录快照通过宿主的 App 全局存储保存，位于 `<HANA_HOME>/app-data/command-lens/storage/global.json`。 |

`<HANA_HOME>` 指 Hana 的用户数据根目录，生产环境默认是用户主目录下的 `.hanako`；自定义数据目录时以实际位置为准。

### 当前的记录预算

| 项目 | 当前实现 |
| --- | --- |
| 共用记录视图的保留时间 | 最近 7 天。 |
| 共用记录集合的数量上限 | 最近 400 条；一次多文件调用算一条。 |
| 共用记录模型中的命令原文 | 最多保存开头 8,000 字符。 |
| 输出预览 | 最多 500 字符，超长保留末尾。 |
| 解释器单次解析预算 | 默认 10,000 字符。 |

原文或输出不完整，可能是命令透镜达到了上述预算，也可能是宿主只提供了截断输出、结果尾部或结构化文件变更，没有提供原始补丁。面板会在已知不完整时标注。Codex／Claude／DSH 的部分终端原文可以直接取自源事件，因此可能比共用记录模型保存的片段更长。

这些预算限制的是命令透镜的记录与视图；宿主聊天历史和日志有各自的保存策略。需要完整内容时查看宿主原始记录。

## 自己添加／修改词典

按“找到实际文件 → 编辑 → 保存 → 刷新或重新加载 → 样例验证”操作。

### 词典在哪里

| 宿主 | 随包内置词典 | 私人修改位置与生效方式 |
| --- | --- | --- |
| Codex／Claude | CommandLens 安装目录中的 `app/rules/builtin.md`。 | 直接编辑该文件，私人修改与内置规则放在一起；保存后刷新面板，下次读取记录时采用该文件。 |
| DSH | 源文件为仓库的 `app/rules/builtin.md`；发布时编入仓库／通用包的 `integrations/dsh/dictionary.mjs` 与 `integrations/dsh/client.js`。以 DSH 子包安装时，对应包根目录的 `dictionary.mjs`、`client.js`。 | 当前 profile 的 `command-lens/rules.md`。Windows 桌面端默认是 `%USERPROFILE%\.dsh\profiles\desktop\command-lens\rules.md`；侧栏点击“规则文件”打开，保存后点击“重新加载”。 |
| Hana | 安装后的 `<HANA_HOME>/apps/command-lens/rules/builtin.md`，对应仓库的 `app/rules/builtin.md`、Hana ZIP 内的 `rules/builtin.md`。 | `<HANA_HOME>/app-data/command-lens/rules/rules.md`。卡头“打开规则文件”可定位实际文件，保存后选择“重新加载”；菜单不可用时使用卡内按钮。 |

DSH 的 desktop、web 等 profile 各自保存用户规则；使用 web 时将路径中的 `desktop` 换成 `web`。设置 `DSH_HOME` 后，路径为 `<DSH_HOME>/profiles/<profile>/command-lens/rules.md`。更多宿主细节见 [DSH 用户规则](integrations/dsh/README.md)。

### 添加与覆盖规则

可编辑的词典是 **Markdown 文本文件，里面嵌一块 JSON**。规则块必须是文件中唯一的 `json` 围栏块；笔记写在围栏外，JSON 内不写注释、不留尾随逗号。

各宿主使用相同的规则对象，但放置位置不同：

- Codex／Claude：在 `version: 1` 文件的 `rules` 数组中新增或修改规则，保留其他内置条目。
- DSH：在 `version: 1` 用户文件的 `rules` 数组中放自己的规则，程序将其叠加到随包词典。
- Hana：用户文件由程序生成，使用 `version: 2`。`builtinRules` 是默认区，`customRules` 是自定义区；建议在 `customRules` 中新增或覆盖。保留现有规则，以及 `version`、`processedBuiltinIds`、`acceptedDefaults` 元数据。

下面三条分别演示新增命令、覆盖 `git status`、覆盖 `Get-Content`。DSH 放入 `rules`，Hana 放入 `customRules`；Codex／Claude 在 `rules` 中追加第一条、修改对应 ID 的后两条，避免在同一数组里产生重复 ID。

```json
[
  { "id": "user-project-check", "shell": "any", "command": "project-check", "summary": "运行项目自定义检查" },
  { "id": "git-status", "shell": "any", "command": "git", "subcommand": "status", "summary": "查看项目当前改动" },
  { "id": "ps-get-content", "shell": "powershell", "command": "Get-Content", "summary": "读取项目文本", "parameters": { "-Path": "文件路径", "-Tail": "末尾行数" } }
]
```

DSH／Hana 用户规则的预期显示：`project-check` → “运行项目自定义检查”；`git status` → “查看项目当前改动”；`Get-Content -Path notes.txt -Tail 5` → “读取项目文本，路径「notes.txt」，读取末尾 5 行”。

**用户规则可以使用相同 `id` 覆盖内置规则，覆盖方式是整条规则替换。** 原规则的 `parameters`、`switches` 等字段不会自动逐项补回；如果还需要它们，要在覆盖规则里保留。DSH 删除用户覆盖规则、Hana 删除自定义区的覆盖规则后，重新加载即可恢复对应的默认区说明。

### 完整规则模板与字段用法

下面是包含全部九个规则字段的 Markdown 文件模板，适用于 `version: 1` 的文件结构。`id`、`shell`、`command`、`summary` 必填，其余五个字段选填，可按需删除。示例中的 `project-check` 代表你自己的检查命令。

````markdown
# 我的规则说明

这里可以写给自己看的笔记。

```json
{
  "version": 1,
  "rules": [
    {
      "id": "user-project-check",
      "shell": "any",
      "command": "project-check",
      "subcommand": "run",
      "summary": "运行项目自定义检查",
      "parameters": {
        "--output": "检查报告输出路径"
      },
      "switches": ["--verbose"],
      "effects": ["检查脚本可能写入报告文件"],
      "examples": ["project-check run --output report.txt --verbose"]
    }
  ]
}
```
````

`version: 1` 是**文件格式版本**，表示程序该按照哪种结构读取它。Hana 使用程序生成的 `version: 2` 文件，只取模板中单条规则对象放入 `customRules`，保留原文件结构和元数据。

| 字段 | 是否必填 | 写法与作用 |
| --- | --- | --- |
| `id` | 必填 | 规则的唯一编号，用于区分和覆盖规则，例如 `ps-get-content`。1～64 个字母、数字、点、下划线、连字符，首位为字母或数字；同一规则数组内唯一。新增建议用 `user-` 前缀。 |
| `shell` | 必填 | 适用的 Shell：`powershell`、`pwsh`、`bash` 或 `any`；`any` 表示不限家族。`pwsh`／`powershell` 归入同一家族，不筛选 5.1／7。 |
| `command` | 必填 | 要匹配的单个命令名，例如 `Get-Content`、`git`；不填写整条命令、参数或正则。 |
| `subcommand` | 选填 | 命令下更具体的动作或序列，例如 `status`、`worktree list`；更具体的子命令优先。省略时按命令名匹配。 |
| `summary` | 必填 | 动作的基本中文说明，1～240 字符，例如“读取文件文本内容”。 |
| `parameters` | 选填 | 需要携带值的参数及说明，写成对象，例如 `{"-Tail":"末尾行数"}`。登记后使用引擎已有的参数解释能力；这里的说明文字不会自动成为任意输出模板。 |
| `switches` | 选填 | 通常只表示开启某种行为的无值开关，写成字符串数组，例如 `["-Raw", "-Recurse"]`，按已有开关解释能力显示。 |
| `effects` | 选填 | 操作可能产生的影响，写成说明数组，例如 `["写入或覆盖文件"]`，显示在“可能导致”中；不支持任意条件表达式。 |
| `examples` | 选填 | 留给人或测试参考的命令例子，写成字符串数组，例如 `["git status --short"]`；不自动执行或参与匹配。 |

PowerShell 命令匹配忽略大小写，Bash 保留大小写语义。新增命令规则不改变赋值、here-string 等语法解析能力。

### 改完后怎样确认

部分常见命令还使用程序中的专门解释逻辑。这些逻辑会检查规则的内置来源和改写标记：用户规则覆盖内置规则，或 Hana 将默认规则标记为已改写时，有些专门优化会退回通用说明，以便优先采用你的文字。Codex／Claude 直接修改随包文件后仍按内置规则读取，部分专门逻辑可能继续影响最终措辞。

因此，改词典后最好拿一条实际样例看最终显示，不能只看 JSON 里写得是否顺口。保存后刷新或重新加载，检查加载反馈和预期说明；Hana 会重新解释原文完整且 Shell 可识别的历史命令。

格式错误的处理也随宿主不同：Codex／Claude 的随包词典无效会让本次记录读取失败，修好后再刷新；DSH／Hana 的用户文件加载失败时会显示错误，并继续使用上一份有效规则。DSH 重启后首次加载失败则使用随包词典，修正后再次重新加载。

### 更新词典与保留私人修改

| 宿主 | 更新时的处理 |
| --- | --- |
| Codex／Claude | 词典位于安装目录，私人修改与内置规则放在一起。整目录替换可能覆盖私人修改；当前安装脚本没有针对词典改动的提示或自动备份，更新前请自行保留副本，再把需要的改动合入新版。 |
| DSH | 随包词典与用户文件分开。升级替换插件中的默认规则，保留 profile 下的 `command-lens/rules.md`；需要修改内置说明时，在用户文件里用相同 `id` 覆盖。DSH 没有 Hana 式的可编辑默认区及迁移按钮。 |
| Hana | 随包词典与用户文件分开；用户 `rules.md` 中另有默认区和自定义区。安装新版后，随包默认词典有变化时显示更新提示；点击“保留自增规则并更新词典”才会重置已有默认规则。建议在 `customRules` 中用相同 `id` 覆盖内置说明。 |

Hana 的更新按钮会处理用户 `rules.md`，因此会先备份整个文件，再执行以下操作：

1. 将默认区中用户新增的 ID 迁入自定义区；同 ID 冲突时保留已有自定义区条目，并提示冲突。
2. 用新版随包规则重建默认区。默认区对原内置规则的改写或删除会重置。
3. 保留原自定义区和 JSON 围栏外的笔记，写回用户文件。

**每次点击该按钮执行更新，都会先生成一份新的 `rules-backup-*.md`**，位于用户 `rules.md` 同目录，即 `<HANA_HOME>/app-data/command-lens/rules/`；完成后界面会显示备份文件名。普通刷新或重新加载不会每次备份；自动迁移默认区新增条目时也会备份。首次创建用户文件时不生成备份。新版新增的内置 ID 会在加载时补入默认区，已有默认条目的改写或删除则等确认更新后重置。

Agent 应先读取实际文件，只改目标自定义规则，保留其他规则及元数据；校验 JSON、ID 和允许字段，重载后比较说明并报告结果。

## 更新和卸载

从 GitHub Release 手动获取新版并校验 SHA-256，或让 Agent 使用上面的取件流程。先按[词典更新说明](#更新词典与保留私人修改)保留私人修改。Codex／Claude 关闭面板后，将新版程序放到原安装目录，再运行对应的安装命令，重启 Codex／Claude 或重连 MCP。

DSH 完全退出后重新运行安装命令并重启；Hana 导入同 ID 的新 ZIP，或由 Agent 通过 `extension_manager install` 提交宿主审阅，确认后查询结果。

- Codex：先在设置中删除本插件 MCP，再运行 `node integrations/install.mjs uninstall codex`；同时移除备用面板登录任务。
- Claude：运行 `node integrations/install.mjs uninstall claude`，恢复原状态栏。
- DSH：退出桌面端后运行 `dsh plugin --profile desktop remove command-lens-dsh`。
- Hana：在 App Manager 卸载；需要保留词典时先备份。

## 常见问题

**有些调用看不到？** 检查所选会话、Hook 信任及宿主工具类型。Codex 从 Hook 和本机会话日志合并记录；DSH 的 ops_* 尚未适配。

**规则保存了却没有生效？** 按[词典路径](#词典在哪里)确认实际文件，检查 JSON、规则所在数组和同 ID 覆盖，再刷新或重新加载，查看错误并用实际命令验证。

**权限有哪些？** Hook 读取宿主提供的调用信息；Codex MCP 读本地记录。Hana 使用聊天、任务关联与本地规则文件能力。浏览器备用服务只监听回环地址，链接含访问密钥，请勿分享。

反馈问题时附宿主及插件版本、Shell、复现命令和实际说明；去除命令或输出中的敏感内容。[提交问题](https://github.com/TaugXn/CommandLens/issues)

## 许可

源码采用 [MIT License](LICENSE)。Hana ZIP 附带 Apache-2.0 许可的 Hana App SDK、许可文本和第三方声明。[开发与发布](docs/DEVELOPMENT.md) · [更新日志](CHANGELOG.md)
