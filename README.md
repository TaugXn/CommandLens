# CommandLens · 命令透镜

**看懂 AI Agent 执行的命令和文件操作。**

命令透镜可以捕获 Agent 执行的终端命令和原生文件工具调用，把命令含义、文件操作和执行状态放在一起显示。支持 Codex、Claude Code、DSH 和 HanaAgent。

**当前解释流程使用本地代码和规则，不发送模型推理请求。** 被解释的命令本身仍可能访问网络，例如 `curl`、下载依赖或 `git fetch`；那是该操作的行为，与命令透镜的解释过程无关。

> **[1.3.0 正式版](https://github.com/TaugXn/CommandLens/releases/tag/v1.3.0)** · [Windows 下载](https://github.com/TaugXn/CommandLens/releases/download/v1.3.0/command-lens-windows-1.3.0.zip) · [Hana 下载](https://github.com/TaugXn/CommandLens/releases/download/v1.3.0/app-command-lens-1.3.0.zip) · [更新日志](CHANGELOG.md)

## 能做什么

| 原命令 | 折叠行示例 |
| --- | --- |
| `$root = Join-Path $PWD 'dist'` | 拼接 $PWD 和 dist |
| `Get-Content -Path notes.txt -Tail 5` | 读取 notes.txt 末尾 5 行 |
| 多行文本通过管道交给 `python -` | 运行 临时 Python 脚本 |

- 一行查看动作、对象和状态。悬浮查看完整翻译，展开后可分别打开命令原文和执行输出。
- 同时显示终端调用与原生文件工具的新建、写入、修改、删除、移动、重命名。
- 按会话查看记录，区分宿主报告的成功、失败、拒绝和结果未知。
- 编辑本地词典，添加或修改常用命令的中文说明。

## 怎么实现

首次使用时，程序在本机创建默认词典和自定义词典。日常解释只合并这两份文件。DSH 的原始词典编入插件，其余宿主随包提供原始文件。本版保留了原有 223 条规则的 ID，调整了中文表述和多步命令的组合说明。

解释流程：宿主 Hook、事件或本地日志提供记录 → 根据 PowerShell／Bash 语法识别命令、参数、管道与赋值 → 匹配本地词典并组合说明 → 与宿主状态和输出一起显示。

原生文件工具根据宿主提供的结构化动作使用独立模板；修改普通命令词典，通常不会改变这类工具的显示方式。对于直接传入的 Python 和 JavaScript 代码，可识别部分文件读写、目录遍历、图片尺寸读取和网页操作。只提供脚本路径时显示脚本名，不打开文件。复杂、动态或截断的命令可能只能解释部分操作，需核对时请展开原文。

暂时识别不了的操作会保留原文，展开后可核对。DSH 当前采集内置 bash、pwsh 及原生文件工具，尚不采集 dsh-ops 的 ops_* 工具。

## 用户安装

从旧版升级请先读[旧词典迁移](#旧词典迁移)，尤其是直接改过安装目录的用户。先准备对应宿主。源码构建步骤见 [开发文档](docs/DEVELOPMENT.md)。

| 安装包 | 用途 | 运行环境 |
| --- | --- | --- |
| [command-lens-windows-1.3.0.zip](https://github.com/TaugXn/CommandLens/releases/download/v1.3.0/command-lens-windows-1.3.0.zip) | Codex、Claude Code、DSH 本地安装 | Windows；Codex／Claude 的脚本使用 Node.js 24 或更新版本 |
| [app-command-lens-1.3.0.zip](https://github.com/TaugXn/CommandLens/releases/download/v1.3.0/app-command-lens-1.3.0.zip) | Hana App Manager | 使用 Hana 1.6.5-beta 工具构建，桌面卡片未完成实测 |
| [SHA256SUMS.txt](https://github.com/TaugXn/CommandLens/releases/download/v1.3.0/SHA256SUMS.txt) | 校验下载的 ZIP | PowerShell Get-FileHash |

### 旧词典迁移

**先备份，再替换安装目录。** 使用 Agent 升级时也按这个顺序操作。关闭旧面板和后台服务，保留旧目录，在另一处解压新版。请在同一个用户和数据目录下完成迁移、安装与使用。

- Codex／Claude Code 从旧版迁入时，在新版目录运行下面的命令，把示例路径换成旧安装包里仍可读取的文件或其完整备份。两者共用数据目录时只运行一次，必须在首次打开新版面板或启动状态栏前完成。
- Hana 升级前备份[词典目录](#词典在哪里)。首次读取时拆分旧 `rules.md` 的默认区和自定义区，保留已删除和改写的状态、更新记录及笔记。只有更早的 `user-rules.md` 时，将它作为自定义规则导入。
- DSH 升级前备份需要的每个 profile。首次打开侧栏把旧 `command-lens/rules.md` 迁入 `custom.md`，并初始化默认副本。旧文件保留，旧版示例说明会换成新格式。

```powershell
node integrations/install.mjs migrate-rules 'D:\旧安装目录\app\rules\builtin.md'
```

Windows 迁移命令先在数据目录的 `rules` 下保留 `legacy-builtin.bak`，再校验并把完整旧文件作为 `builtin.md`。确认备份、默认副本和自定义文件后再替换程序。若旧目录已被覆盖且没有备份，旧改动无法找回。

旧版独立规则放在同一 `rules` 目录时，程序识别 `rules.md` 的单数组或双区结构，也识别单独的 `user-rules.md`。双区文件已有默认区，不能与安装目录备份自动合并。来源冲突或目标已编辑时，先分别备份，按 ID 手动合并。已经初始化的用户直接编辑现有两份文件，避免再次导入。迁移报错时按提示路径修复格式后重新加载，原文件不会被删除。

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

根包附带可运行客户端。如需固定使用 1.3.0，请从 Windows 安装包中安装本地插件。重启宿主，在会话右侧标签选择“命令透镜”。旧版沿用相同包名和插件 ID，升级后应只显示一个命令透镜。

本地 ZIP 方式：完全退出 DSH，在 Windows 包目录运行后重启：

```powershell
dsh plugin --profile desktop add --prefer-offline "file:$((Resolve-Path 'integrations/dsh').Path.Replace('\', '/'))"
```

使用 dsh web 时将 desktop 换成 web。

### HanaAgent

下载 Hana ZIP，在 App Manager 的导入入口选择该 ZIP，审阅权限并安装。在卡片中心手动打开“命令透镜”，卡片跟随当前聊天。升级时导入同 ID 的新版 ZIP。

## Agent安装

以下命令用于首次安装正式版。已有安装时先按[旧词典迁移](#旧词典迁移)备份，不要对旧目录直接解压。下面在 PowerShell 查询最新正式版、下载并校验 Windows 包，解压到当前用户的固定目录；将 host 设为 codex 或 claude。指定版本时只改 version，留空取最新正式版。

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
- Codex 原生面板、Codex／Claude 浏览器面板和 Hana 卡片空闲时降低读取频率，隐藏时暂停显示刷新，再次可见时立即读取。DSH 随事件更新。自动刷新保留展开和阅读位置。
- 清理 Codex／Claude：运行 `node integrations/install.mjs clear codex --all` 或 `clear codex --session '会话ID'`；Claude 将 codex 换为 claude。Hana 在卡头菜单清理当前／全部聊天。规则和宿主聊天历史保留。

### 面板状态

| 面板状态 | 实际含义 |
| --- | --- |
| 已提交 | 已收到操作开始通知，可能还在等待执行或审批。 |
| 运行中 | 已有运行证据，例如仍在活动的进程。 |
| 成功 | 宿主报告成功，或进程正常结束。 |
| 失败 | 宿主报告失败，或进程返回非零退出码。 |
| 已拒绝 | 文件工具收到明确拒绝等结果。 |
| 结果未知 | 当前信息不足以确认最终结果。 |

Hana 用 ✓ 和 × 表示成功和失败。其余面板和 Claude 状态栏显示“成功”和“失败”。状态旁不附加退出码，程序本身的输出照常保留。

“结果未知”在后来拿到退出证据时可以更新。已确定结束的记录会避免被迟到的开始事件倒退回去。文件工具的结果不依赖数字退出码。

“成功”只说明宿主报告的执行结果，不能证明翻译中推断的每一步都已执行。例如，查找命令正常结束，并不代表一定找到了你想找的文件，还需要看输出内容。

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

### 词典在哪里

| 宿主 | 打开方式 | 词典目录 |
| --- | --- | --- |
| Hana | 卡头“···”直接选“打开默认规则文件”或“打开自定义规则文件”。菜单不可用时用卡内按钮。 | `<HANA_HOME>/app-data/command-lens/rules/` |
| DSH | 右侧栏点“规则文件”，选择默认或自定义。 | `<DSH_HOME>/profiles/<profile>/command-lens/`，默认桌面位置为 `%USERPROFILE%\.dsh\profiles\desktop\command-lens\` |
| Codex | 原生面板和备用浏览器面板点“规则文件”，选择默认或自定义。 | `%LOCALAPPDATA%\CommandLens\rules\` |
| Claude Code | 浏览器面板操作同 Codex。终端状态栏只显示文本，下次输出时读取生效词典。 | 与使用同一数据根的 Codex 共用 |

Codex 和 Claude 设置 `COMMANDLENS_DATA_DIR` 时使用其下的 `rules` 目录。没有 `LOCALAPPDATA` 时默认根目录为用户主目录下的 `CommandLens`。DSH 的 desktop、web 等 profile 各自独立，详见 [DSH 词典说明](integrations/dsh/README.md)。

- `builtin.md` 是默认副本，首次新装有 223 条。允许修改、增加、删除，或把 `rules` 改成 `[]` 清空全部默认规则。
- `custom.md` 是长期保留个人修改的地方。初始数组为空，块外有一条默认不参与匹配的完整示例。
- 每份文件使用 UTF-8。只保留一个 `json` 围栏块，包含 `"version": 1` 和 `"rules"` 数组。笔记放在围栏外。每份最多 256 KiB。程序维护 `rules-state.json` 保存初始化和更新信息及上次有效规则，无需手动编辑。

### 添加与覆盖规则

打开 `custom.md`，把空的 `rules` 数组替换为下方数组。已有规则时只追加需要的对象，保留原有内容，用逗号分隔，最后一条不加逗号。同一文件内不能重复使用 ID。

```json
[
  { "id": "user-project-check", "shell": "any", "command": "project-check", "summary": "运行项目自定义检查" },
  { "id": "git-status", "shell": "any", "command": "git", "subcommand": "status", "summary": "查看项目当前改动" },
  { "id": "ps-get-content", "shell": "powershell", "command": "Get-Content", "summary": "读取项目文本", "parameters": { "-Path": "文件路径", "-Tail": "末尾行数" } }
]
```

保存后点一次“重新加载”，核对以下说明。

- `project-check` → “运行项目自定义检查”
- `git status` → “查看项目当前改动”
- `Get-Content -Path notes.txt -Tail 5` → “读取项目文本，路径「notes.txt」，读取末尾 5 行”。

**用户规则可以使用相同 `id` 覆盖内置规则，覆盖方式是整条规则替换。** 原规则的 `parameters`、`switches` 等字段不会自动逐项补回；如果还需要它们，要在覆盖规则里保留。删除自定义覆盖并重新加载，即可恢复当前默认文件中的同 ID 规则。默认文件里也已删除的规则不会恢复。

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

`version: 1` 是**文件格式版本**，表示程序该按照哪种结构读取它。四个宿主的两份文件均使用这一格式。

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

重新加载成功后，检查已有和新记录是否显示预期说明。原文完整、Shell 已知的终端命令可以重算。截断、未知 Shell 和原生文件操作保留原有处理方式。默认规则经过手工改写后，部分专门的解释逻辑会让位于你的说明。

两份文件校验通过后才一起生效。任何一份为空白、JSON 损坏、ID 重复或字段错误，都会提示位置和原因。按提示修复后再点“重新加载”。上次有效结果可跨进程保留，首次就出错时会提示暂无有效规则。

初始化后删除整个 `builtin.md` 相当于零条默认规则，再次打开只创建空模板。`custom.md` 丢失会报错，先找回备份。确认无需恢复时，在原位置新建 `custom.md`，仅写入以下三行。

```json
{"version": 1, "rules": []}
```

### 更新词典与保留私人修改

- **重新加载**读取当前两份文件，不会把删除的条目补回来。安装新版插件也会保留两份文件。
- **更新默认词典**只在随包规则有变化时提示。Hana 使用“保留自增规则并更新词典”。确认后，现有默认文件先备份为同目录的 `builtin-*.bak`，随后按新版重建，原有默认规则的改写、删除和清空将重置。没有默认文件时无需备份。备份失败或检测到文件变化会中止替换。
- 能识别为用户新增的默认规则会迁到自定义文件。同 ID 冲突以已有自定义规则为准，界面显示冲突及备份位置。需要长期保留的说明请放在 `custom.md`。
- 恢复时先另存当前两份文件，再把选定备份的全文复制回 `builtin.md`，检查 `custom.md` 中的覆盖和迁入条目，保存并重新加载。

## 更新和卸载

**1.2.0 及更早版本需先手动安装 1.3.0。** 从 [1.3.0 正式版](https://github.com/TaugXn/CommandLens/releases/tag/v1.3.0) 获取对应安装包并核对 SHA-256。已使用两份词典的用户直接保留数据目录。更早版本请先看[旧词典迁移](#旧词典迁移)。Windows 用户退出旧面板和后台服务，另存旧安装目录，在原路径放入全新解压的程序，重新运行对应安装命令。不要把新旧目录叠在一起。

安装 1.3.0 后，每个安装目录或宿主配置每天首次打开面板时自动查询一次 GitHub 正式版。Claude 仅使用终端时也会在当天首次使用时启动一次短暂的后台检查，状态栏根据本地缓存提示新版。自动检查失败不弹窗。点“稍后提醒”后当天不再主动提示该版本，随时可点“检查更新”。

| 入口 | 点击更新后 |
| --- | --- |
| Codex 原生面板、备用浏览器面板 | 允许宿主请求后安装。重连 MCP。备用面板服务在重新登录 Windows 后加载新版。 |
| Claude Code 浏览器面板 | 共用同一 Windows 目录时只需更新一次。重新启动面板进程，新启动的 Hook 和状态栏直接读取新版。 |
| DSH 侧栏 | 使用当前 profile 离线安装已校验的插件目录。重启 DSH 后核对版本。请保留 profile 下的 `command-lens-updates`，其中有插件来源和配置备份。 |
| Hana 卡头“···” | 点“下载并校验”，在“市场 → 已安装 → 安装”选择提示路径的 ZIP，按宿主要求审阅。卡片只能打开或显示包路径。取消审阅后继续用旧版。 |

检查只向 `api.github.com` 请求 TaugXn/CommandLens 的发布信息。点击更新后按对应标签从 `github.com` 和 `release-assets.githubusercontent.com` 取包和校验文件。不提交命令、输出、词典、路径或会话。SHA-256 可检查文件完整性，同一发布页的校验值不能独立证明发布者身份。更新程序不重置词典，采用新版默认规则仍需另行确认。

**恢复** 断网或限流后可手动重试。Windows 保留旧程序，在安装目录的 `.commandlens` 下校验新版并切换启动位置。写入失败或切换前中断时仍启动原版。启动异常时先关闭相关进程，备份整个安装目录，将 `.commandlens/active.json` 改名可回到初次解压的版本。需要指定版本时按上面的手动流程重新安装。DSH 安装异常请先检查当前 profile 下的版本，再按提示核对备份并重装原插件。Hana 可重新导入旧 ZIP 交给宿主确认。

Codex／Claude 卸载脚本保留本地记录与两份词典。DSH、Hana 数据的保留还取决于宿主的数据清理选项，卸载前请另存词典目录。

DSH 完全退出后重新运行安装命令并重启；Hana 导入同 ID 的新 ZIP，或由 Agent 通过 `extension_manager install` 提交宿主审阅，确认后查询结果。

- Codex：先在设置中删除本插件 MCP，再运行 `node integrations/install.mjs uninstall codex`；同时移除备用面板登录任务。
- Claude：运行 `node integrations/install.mjs uninstall claude`，恢复原状态栏。
- DSH：退出桌面端后运行 `dsh plugin --profile desktop remove command-lens-dsh`。
- Hana：在 App Manager 卸载；需要保留词典时先备份。

## 常见问题

**有些调用看不到？** 检查所选会话、Hook 信任及宿主工具类型。Codex 从 Hook 和本机会话日志合并记录；DSH 的 ops_* 尚未适配。

**规则保存了却没有生效？** 按[词典路径](#词典在哪里)确认实际文件，检查 JSON、规则所在数组和同 ID 覆盖，再点“重新加载”，查看错误并用实际命令验证。

**文件没有直接打开？** Hana 通过宿主预览打开文件。若预览无法编辑，请按[词典目录](#词典在哪里)找到文件，用文本编辑器打开。DSH 调用宿主文本编辑器，Codex 和 Claude 的 Windows 面板请求启动记事本。若 MCP 请求被拒绝，请核对宿主授权，或复制路径手动编辑。编辑后请保存到原位置。

**权限有哪些？** Hook 读取宿主提供的调用信息。Codex MCP 读取本地记录，面板专用词典操作可请求打开指定文件和写入确认后的更新。Hana 使用聊天、任务关联与本地资源权限，并申请上面三个域名的 GET 请求。浏览器服务只监听回环地址，词典操作会校验访问路径和请求来源。链接含访问密钥，请勿分享。

反馈问题时附宿主及插件版本、Shell、复现命令和实际说明；去除命令或输出中的敏感内容。[提交问题](https://github.com/TaugXn/CommandLens/issues)

## 许可

源码采用 [MIT License](LICENSE)。Hana ZIP 附带 Apache-2.0 许可的 Hana App SDK、许可文本和第三方声明。[开发与发布](docs/DEVELOPMENT.md) · [更新日志](CHANGELOG.md)
