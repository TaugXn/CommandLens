# CommandLens · 命令透镜

**看懂 AI Agent 执行的命令和文件操作。**

命令透镜会把 Agent 执行的命令翻译成中文，和执行状态放在一起。支持 Codex、Claude Code、DSH 和 HanaAgent，解释使用本地词典。

> 1.0.0 正在进行发布验收。下列 1.0.0 下载入口在正式 Release 发布后生效，当前进度见 [发布说明](RELEASE-1.0.0.md)。

## 能做什么

![Codex 命令透镜的展开布局，使用示例数据](docs/images/codex-panel.png)

| 原命令 | 中文说明示例 |
| --- | --- |
| `$root = Join-Path $PWD 'dist'` | 在当前目录下拼接 dist 路径，将结果保存到 $root |
| `Get-Content -Path notes.txt -Tail 5` | 读取 notes.txt 的末尾 5 行 |
| 多行文本通过管道交给 `python -` | 提供多行文本，由 Python 从标准输入读取并作为脚本执行 |

- 查看命令、参数、管道、赋值和脚本输入的说明，展开原文与有限输出。
- 同时显示终端调用与原生文件工具的新建、写入、修改、删除、移动、重命名。
- 按会话查看记录，区分宿主报告的成功、失败、拒绝和结果未知。
- 手动添加或修改本地翻译，重新加载后更新可重新解释的历史记录。
- 用户点击检查更新时访问 GitHub；命令采集、保存和解释在本地进行，不调用模型。

## 怎么实现

宿主 Hook、事件或本地日志提供记录 → 根据 PowerShell／Bash 语法识别命令、参数、管道与赋值 → 匹配本地词典 → 与宿主状态和输出一起显示。原生文件工具使用动作模板。Python／JavaScript 内嵌脚本只解释调用方式，正文保留在命令原文。

词典未收录的命令显示“词典未定义”，未知 Shell 保留原文。成功状态来自宿主，不代表操作已达到业务目标。DSH 当前采集内置 bash、pwsh 及原生文件工具，尚不采集 dsh-ops 的 ops_* 工具。

## 给人看的安装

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

## 给 Agent 的安装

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
if (Test-Path (Join-Path $base "command-lens-windows-$v")) { throw '目标目录已存在，请使用包内 update.mjs 更新' }
Expand-Archive $zip -DestinationPath $base
Set-Location (Join-Path $base "command-lens-windows-$v")
node integrations/install.mjs install $hostName
if ($LASTEXITCODE -ne 0) { throw '宿主配置安装失败' }
```

然后完成上面的宿主内步骤，包括 Codex MCP 添加与 Hook 信任。

DSH：运行 `dsh plugin --profile desktop add github:TaugXn/CommandLens`，重启后核对右侧标签。其插件管理器负责下载、安装与恢复。

Hana：将示例中的资产名改成 `app-command-lens-$v.zip`，使用同样的校验流程。拿到 ZIP 绝对路径后调用宿主 `extension_manager`：kind 为 app、action 为 install，source 为 `{type:"local",path:"ZIP绝对路径"}`。返回 awaiting_confirmation 时报告待审阅；用户确认后用原 stagedId 调用 status，核对安装结果。下载完成和安装生效分别报告。

## 基本使用

- Codex、Claude、DSH 点击记录展开；Hana 点击记录正文。Codex 的命令与输出各自折叠为一行预览，顺序为说明、命令、输出。
- “成功 (0)”／“失败 (N)”使用宿主报告的退出码；“已提交”表示开始事件已收到；“结果未知”表示结果不足以判定。文件工具不依赖数字退出码。
- 原文最多保存 8,000 字符；输出最多 500 字符，超长保留末尾，并标注不完整。记录最多保留 7 天、400 条，一次多文件调用算一条。
- Codex 原生／浏览器面板自动刷新，DSH 随事件更新，Hana 定时读取快照。自动刷新保留展开和阅读位置。
- 清理 Codex／Claude：运行 `node integrations/install.mjs clear codex --all` 或 `clear codex --session '会话ID'`；Claude 将 codex 换为 claude。Hana 在卡头菜单清理当前／全部聊天。规则和宿主聊天历史保留。

## 自己添加／修改翻译

按“找到实际文件 → 编辑 → 保存 → 重新加载 → 样例验证”操作。

| 宿主 | 文件定位与重载 |
| --- | --- |
| Codex／Claude | 默认 %LOCALAPPDATA%\CommandLens\rules\rules.md；设置 COMMANDLENS_DATA_DIR 时跟随该目录。运行 `node integrations/user-rules.mjs path` 返回实际路径；reload 校验并重载。共用面板提供“规则文件／重新加载”。 |
| DSH | 侧栏“规则文件／重新加载”返回后端实际使用的绝对路径。使用相同用户数据根；宿主运行用户或 COMMANDLENS_DATA_DIR 决定实际路径。 |
| Hana | 卡头“打开规则文件”定位 App 数据目录中的 rules/rules.md，保存后选择“重新加载”。菜单不可用时使用卡内按钮。 |

rules.md 是 Markdown 文件，在唯一的 json 围栏块里保存 JSON。程序生成 `version: 2`、builtinRules、customRules、processedBuiltinIds、acceptedDefaults。保留现有元数据和规则，只向 customRules 追加对象；笔记写在围栏外。JSON 不写注释，不留尾随逗号。

以下是三个可追加到 customRules 的对象示例：

```json
[
  { "id": "user-project-check", "shell": "any", "command": "project-check", "summary": "运行项目自定义检查" },
  { "id": "git-status", "shell": "any", "command": "git", "subcommand": "status", "summary": "查看项目当前改动" },
  { "id": "ps-get-content", "shell": "powershell", "command": "Get-Content", "summary": "读取项目文本", "parameters": { "-Path": "文件路径", "-Tail": "末尾行数" } }
]
```

预期：project-check → “运行项目自定义检查”；git status → “查看项目当前改动”；Get-Content -Path notes.txt -Tail 5 → “读取项目文本，路径「notes.txt」，读取末尾 5 行”。第三条使用内置 ID ps-get-content 覆盖原翻译。

| 字段 | 必填 | 写法与作用 |
| --- | --- | --- |
| id | 是 | 1～64 个字母、数字、点、下划线、连字符，首位为字母或数字；自定义区内唯一。同 ID 覆盖内置规则，新增建议用 user- 前缀。 |
| shell | 是 | powershell、pwsh、bash 或 any。pwsh／powershell 归入同一家族，不筛选 5.1／7。 |
| command | 是 | 单个命令名，例如 git、Get-Content；不填写整条命令、参数或正则。 |
| summary | 是 | 1～240 字符的动作说明。 |
| subcommand | 否 | 子命令或序列，例如 status、worktree list，更具体的子命令优先。 |
| parameters | 否 | 参数名到说明的对象。登记带值参数，使用引擎已有的参数解释能力；任意说明文本不会自动成为输出模板。 |
| switches | 否 | 无值开关数组，例如 ["-Raw"]，按已有开关解释能力显示。 |
| effects | 否 | “可能导致”的说明数组，不支持任意条件表达式。 |
| examples | 否 | 示例命令数组，供人或 Agent 验证，不自动执行或参与匹配。 |

PowerShell 命令匹配忽略大小写，Bash 保留大小写语义。自定义区同 ID 优先。新增命令规则不改变赋值、here-string 等语法解析能力。

保存后重新加载，确认规则数量和预期说明。无效文件反馈位置并保留上一份有效规则；Codex／Claude 下一次读取记录或状态栏时也会加载。升级程序保留用户文件。“保留自增规则并更新”会备份、更新随包默认词典，将默认区中的用户新增 ID 迁入自定义区，保留原自定义区和笔记；原内置规则的改写／删除会重置。同 ID 冲突保留已有自定义区并提示。备份在同目录的 rules-backup-*.md。

Agent 应先读取实际文件，只改目标自定义规则，保留其他规则及元数据；校验 JSON、ID 和允许字段，重载后比较说明并报告结果。

## 更新和卸载

Codex、DSH、Hana 提供用户触发的“检查更新”。Codex 和 Claude 共用浏览器面板也可手动检查；Claude 没有后台检查或状态栏更新提示。

已安装后，Agent 可运行同一程序：

```powershell
node integrations/update.mjs check
node integrations/update.mjs download windows --out 'C:\Downloads'
node integrations/update.mjs download hana --version 1.0.0 --out 'C:\Downloads'
node integrations/update.mjs update codex
```

update 的宿主可换成 claude、dsh、hana。程序选择正式 Release，校验 SHA-256 和包内版本；Codex／Claude 保留旧文件、刷新 Hook，失败恢复，完成后重开面板／MCP。DSH 使用插件管理安装后重启；Hana 返回校验后的 ZIP，交给 Agent 走宿主审阅。检查只在手动操作时联网，失败可重试。

- Codex：先在设置中删除本插件 MCP，再运行 `node integrations/install.mjs uninstall codex`；同时移除备用面板登录任务。
- Claude：运行 `node integrations/install.mjs uninstall claude`，恢复原状态栏。
- DSH：退出桌面端后运行 `dsh plugin --profile desktop remove command-lens-dsh`。
- Hana：在 App Manager 卸载；需要保留词典时先备份。

## 常见问题

**有些调用看不到？** 检查所选会话、Hook 信任及宿主工具类型。Codex 从 Hook 和本机会话日志合并记录；DSH 的 ops_* 尚未适配。

**为什么显示“结果未知”？** 宿主未提供可靠的结束证据，常见于后台任务。拿到后续结束状态时记录会更新。

**规则保存了却没有生效？** 通过界面或命令返回的实际路径确认文件，检查 JSON 和同 ID 覆盖，再重新加载并查看错误。DSH 使用后端用户文件，编辑生成客户端不会重载词典。

**权限有哪些？** Hook 读取宿主提供的调用信息；Codex MCP 读本地记录，管理入口按用户操作检查／更新。Hana 使用聊天、任务关联、本地规则文件与剪贴板能力，GitHub GET 域名在安装审阅中展示。浏览器备用服务只监听回环地址，链接含访问密钥，请勿分享。

反馈问题时附宿主及插件版本、Shell、复现命令和实际说明；去除命令或输出中的敏感内容。[提交问题](https://github.com/TaugXn/CommandLens/issues)

## 许可

源码采用 [MIT License](LICENSE)。Hana ZIP 附带 Apache-2.0 许可的 Hana App SDK、许可文本和第三方声明。[开发与发布](docs/DEVELOPMENT.md) · [更新日志](CHANGELOG.md)
