# CommandLens 命令透镜

**看懂 AI Agent 执行的每一条命令。**

CommandLens 在 Windows 上显示当前会话的命令和执行状态。PowerShell 使用可编辑的本地词典生成中文解释，Bash 等 Shell 显示原文。采集和解释在本地完成。

| 宿主 | 显示位置 | 0.3.0 安装入口 |
| --- | --- | --- |
| HanaAgent | 当前聊天的命令透镜卡片 | `app-command-lens-0.3.0.zip` |
| Claude Code | 终端底部状态栏，桌面端可试用内置浏览器面板 | `command-lens-windows-0.3.0.zip` |
| Codex | 目标聊天内置浏览器里的命令列表 | `command-lens-windows-0.3.0.zip` |
| DeepSeek Harness（DSH） | 当前会话右侧栏的命令透镜标签页 | `command-lens-windows-0.3.0.zip` |

安装包在 [GitHub Releases](https://github.com/TaugXn/CommandLens/releases) 下载。Windows 通用包需要 Node.js 24 或更新版本。将 ZIP 解压到固定目录，然后在解压后的包目录打开 PowerShell 执行下列命令。

## 安装 HanaAgent

在 HanaAgent 的 App Manager 中选择本地导入，选中 `app-command-lens-0.3.0.zip`。在宿主中审阅权限，随后从卡片中心打开「命令透镜」。此包基于 HanaAgent 1.3.6-beta 的 SDK 构建。

## 安装 Claude Code

```powershell
node integrations/install.mjs install claude
```

重新打开 Claude Code，终端底部状态栏会显示当前会话的命令。已有自定义状态栏会先运行，命令记录接在其下。终端版已用 Windows CLI 2.1.220 验证。

桌面端本地 Code 会话可试用浏览器面板。安装同一组 Hook 后，运行 `node integrations/panel.mjs claude '会话ID'`，把参数换成目标会话的 ID，再用桌面端的 Browser 面板打开脚本输出的本地地址。桌面 Hook 与面板联动尚未实机验收。

卸载用 `node integrations/install.mjs uninstall claude`，会恢复安装前的自定义状态栏。

## 安装 Codex

```powershell
node integrations/install.mjs install codex
```

1. 在 Codex 的「设置 → Hooks」或输入框的「Review hooks」里审阅并信任 CommandLens 的两个 Hook。
2. 运行 `node integrations/panel.mjs codex '会话ID'`，把参数换成目标聊天的 ID。也可以在目标聊天里让 Codex 运行 `node '解压目录/integrations/panel.mjs' codex $env:CODEX_THREAD_ID`，其中「解压目录」换成实际路径。
3. 在目标聊天的内置浏览器打开脚本输出的本地地址。切换聊天后，用新会话 ID 启动面板。面板在脚本运行期间可用。

卸载用 `node integrations/install.mjs uninstall codex`。

## 安装 DeepSeek Harness（DSH）

先完全退出 DSH 桌面端，再在 Windows 通用包的解压目录运行：

```powershell
dsh plugin --profile desktop add --prefer-offline "file:$((Resolve-Path 'integrations/dsh').Path.Replace('\', '/'))"
```

重新打开 DSH，进入会话，在右侧栏的标签列表选择「命令透镜」。如果用的是 `dsh web`，将命令里的 `desktop` 改为 `web`。桌面版已在 DSH 0.2.1-rc.5 安装，侧栏的命令状态仍待桌面实机验证。卸载用 `dsh plugin --profile desktop remove command-lens-dsh`。

**DSH 的 ops 兼容限制：**目前只记录 DSH 内置的 `bash` 和 `pwsh` 工具。`dsh-ops` 提供的 `ops_bash`、`ops_run_background` 等工具暂不兼容，使用它们执行的命令不会出现在命令透镜里。需要记录时，请在会话中使用 DSH 内置的 `bash` 或 `pwsh`。

## Windows 版的退出码和状态

- **`成功 (0)`** 表示宿主报告进程以退出码 `0` 正常结束。
- **`失败 (N)`** 表示进程以非零退出码结束。数字由程序决定。例如 `exit 42` 会显示 `失败 (42)`。
- **没有括号的「成功」或「失败」** 表示宿主提供了可判定的结果，但没有给出数字退出码。
- **「已提交」** 表示命令透镜收到了调用开始的事件，结束结果还没确认。命令可能正在等待启动、仍在运行，或宿主还没发回结束事件。
- **「结果未知」** 表示已收到工具返回或状态更新，但没有可靠证据判定进程是成功还是失败。例如工具把长命令交给了后台，或宿主只提供了输出文本，没有提供退出码或其他可确认的结束状态。后续拿到明确的退出证据时，面板会更新。

Codex、Claude Code 桌面面板和 DSH 侧栏支持悬浮预览。点击命令框可依次查看原文、中文说明和可用输出。没有可用输出时显示「无输出」。

Claude Code 和 Codex 的 Hook 记录及输出片段保存在 `%LOCALAPPDATA%\CommandLens`，最多保留 7 天。卸载后可以手动删除对应的 `claude` 或 `codex` 子目录。

## HanaAgent 卡片

卡片面向 HanaAgent 1.3.6-beta，用于查看当前聊天中执行的终端命令、解释常见 PowerShell 用法，并显示宿主提供的执行状态与有限输出片段。

命令透镜解释明确标记为 PowerShell 或 `pwsh` 的命令，其他 Shell 标为暂不解析。解释器依据本地规则，不读取内嵌脚本正文，不调用模型，也不联网。命令原文和执行输出仅保存在当前 Hana App 的本地数据区。

卡片会跟随当前聊天，并在卡片关闭后继续采集已绑定聊天的命令。只在宿主提供可靠关联时显示子 Agent 命令；关联可能不完整。它不会自动打开卡片，也不会判定某条命令是否安全或是否达成业务目标。

记录最多保留 7 天，全 App 最多 400 条；命令原文最多保存 8,000 个字符，每条输出最多保存 1,500 个字符。清空记录不删除自定义规则。退出状态以宿主报告为准；长时间运行的命令若没有后续宿主状态，显示为处理中或未确认。

在宿主卡头的 `⋯` 中可以打开规则文件、重新加载和清空记录。如果宿主菜单不可用，卡片会显示工具行。卡片颜色随 HanaAgent 生效的主题变化。选择一条记录可展开摘要、命令原文和可用的执行输出。上翻时暂停跟随，点击圆形下箭头可回到底部，拖动按钮可以挪开它。

## 编辑规则

选择“打开规则文件”打开应用数据目录中的 `rules.md`。编辑同一个 `json` 围栏块里的 `builtinRules`（默认区）或 `customRules`（自定义区），保存后选择“重新加载”。自定义区的同 ID 条目优先，各区内的 ID 必须唯一。可以在围栏外记笔记。文件无效时继续使用上一份有效规则。

从首版升级时，已有 `user-rules.md` 的条目会迁入自定义区，旧文件原样保留。如果旧文件有误，先打开旧文件修复，再重新加载完成迁移。后续升级会追加此前未处理过的默认规则 ID，保留已有修改和删除。出现默认规则更新提示时，可以选择用随包版本替换整个默认区，替换前会备份文件，并保留自定义区和笔记。

## 构建与验证

需要 Node.js 26 或更新版本、Python 3，以及与目标 Hana 版本相同的本地 Server/App Creator。设置 `HANA_SERVER_ROOT` 指向该 Hana Server 根目录：

```powershell
$env:HANA_SERVER_ROOT = 'C:\path\to\hana-server'
npm test
npm run build
npm run package
npm run package:windows
```

构建产物位于 `dist/`，安装包位于 `artifacts/`。Windows 通用包可单独用 `npm run package:windows` 生成。Hana App Creator 会将 HanaAgent 1.3.6-beta 随附的 SDK 运行时资产复制到 Hana 产物。Hana 归档的再分发须依据随包 SDK 的许可和第三方声明。

静态目录与归档校验可由 `npm run package` 运行。手动评估时，在 Hana App Manager 中导入本地归档，完成权限审阅，再从卡片中心手动打开命令透镜。桌面验收需检查主题切换、卡头菜单、规则文件编辑和重新加载、切换聊天及长命令展开。

## 权限与授权

App 请求读取当前聊天、读取任务关联、打开本地规则文件以及复制命令文本的权限。聊天读取权限撤销后，采集会暂停。请仅在本地 Hana App Manager 中审阅这些权限。

## 许可

CommandLens 源码使用 [MIT License](LICENSE)。Hana 归档包含 Apache-2.0 许可的 Hana App SDK，并保留 SDK 随附的第三方许可声明。
