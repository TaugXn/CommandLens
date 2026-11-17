# CommandLens 命令透镜

**看懂 AI Agent 执行的每一条命令。**

CommandLens 在 Windows 上显示当前会话的命令和执行状态。Windows PowerShell 5.1、PowerShell 7 和 Bash 使用本地词典生成中文解释。采集和解释在本地完成。

| 宿主 | 显示位置 | 0.5.0 安装包 |
| --- | --- | --- |
| [Codex](#安装-codex) | 会话右侧标签页（试用），也可用内置浏览器 | `command-lens-windows-0.5.0.zip` |
| [Claude Code](#安装-claude-code) | 终端底部状态栏，桌面端可试用内置浏览器面板 | `command-lens-windows-0.5.0.zip` |
| [HanaAgent](#安装-hanaagent) | 当前聊天的命令透镜卡片 | `app-command-lens-0.5.0.zip` |
| [DeepSeek Harness（DSH）](#安装-deepseek-harnessdsh) | 当前会话右侧栏的命令透镜标签页 | `command-lens-windows-0.5.0.zip` |

试装时使用提供的对应 ZIP。已发布版本可从 [GitHub Releases](https://github.com/TaugXn/CommandLens/releases) 下载。Windows 通用包需要 Node.js 24 或更新版本。将 ZIP 解压到固定目录，然后在解压后的包目录打开 PowerShell 执行下列命令。

## 安装 HanaAgent

在 HanaAgent 的 App Manager 中选择本地导入，选中 `app-command-lens-0.5.0.zip`。在宿主中审阅权限，随后从卡片中心打开「命令透镜」。此包基于 HanaAgent 1.3.6-beta 的 SDK 构建。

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
2. 在「设置 → MCP 服务器」添加名为 `command-lens` 的本地 STDIO 连接。命令填 `node`，添加一个参数：解压目录中 `integrations/codex-mcp.mjs` 的绝对路径。路径有空格时仍作为一个参数填写。
3. 在会话右侧通过「新建标签页 → 更多工具 → 插件和 MCP → 命令透镜」打开。执行过命令的会话才会出现在列表中；按工作目录、会话 ID 后缀和时间手动选择。执行新命令或清理后，点击「刷新」读取最新列表。

右侧入口为试用功能。[入口协议](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md#thread-entrypoint) 不提供当前会话 ID。Windows Codex `26.1106.6628.0` 已用独立样例验证新会话能打开；在添加 MCP 之前建立的会话可能只出现空白标签页。0.5.0 包的原生面板仍需在桌面端复测。遇到空白可在新会话尝试，或者使用浏览器备用入口。

备用入口：运行 `node integrations/panel.mjs codex --install`，在 Codex 内置浏览器打开输出的本地链接。此命令为当前 Windows 用户登记登录任务，以后可从同一链接进入，点选会话查看命令。可用 `node integrations/panel.mjs codex --link` 重新查看链接。只临时查看指定会话时，运行 `node integrations/panel.mjs codex '会话ID'`，无需登记登录任务。

卸载时先在 Codex 设置里删除手动添加的 MCP 连接，再运行 `node integrations/install.mjs uninstall codex` 移除 Hook 和备用面板的登录任务。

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

Codex、Claude Code 桌面面板和 DSH 侧栏支持悬浮预览。点击命令框可依次查看原文、中文说明、适用的补充说明和可用输出。没有可用输出时显示「无输出」。Codex 会在本机尝试用 [会话日志](https://learn.chatgpt.com/docs/hooks#common-input-fields) 补全 Shell、输出和退出码；日志缺失或格式不匹配时仍显示 Hook 提供的内容。

## 清理记录

Claude Code 和 Codex 的 Hook 记录及输出片段保存在 `%LOCALAPPDATA%\CommandLens`。面板读取时过滤 7 天前的记录，下一次写入时从磁盘回收过期文件。可清空某个宿主的全部记录，或只清空指定会话：

```powershell
node integrations/install.mjs clear codex --all
node integrations/install.mjs clear codex --session '会话ID'
```

清理 Claude Code 记录时，把 `codex` 换为 `claude`。清理后刷新面板；短期保留的空标记会拦住清理前已采集命令的迟到结果。

HanaAgent 在卡头 `⋯` 菜单选择「清空记录」或「清空所有记录」，确认后分别清理当前聊天（含已关联的子 Agent）或全部聊天。DSH 侧栏直接读取宿主事件，没有独立的 CommandLens 历史库。

清理只作用于 CommandLens 保存的命令、说明和输出。词典、设置及宿主聊天历史保留。

## 升级与卸载

- **Codex、Claude Code**：关闭正在运行的面板，把新版文件放到原解压目录后重新运行安装命令。若要换目录，先从旧目录卸载，再在新目录安装。已启用浏览器备用入口时，升级后重新运行 `node integrations/panel.mjs codex --install`，原链接仍可使用。
- **HanaAgent**：在 App Manager 导入同 ID 的新版 ZIP 更新；卸载也在 App Manager 完成。需要保留词典时先备份规则文件。
- **DSH**：关闭桌面端并按安装命令装入新版。如果已安装的版本未更新，先执行卸载命令，再装入新包。

## HanaAgent 卡片

卡片面向 HanaAgent 1.3.6-beta，用于查看当前聊天中执行的终端命令、解释常见 PowerShell 与 Bash 用法，并显示宿主提供的执行状态与有限输出片段。

命令透镜根据宿主提供的 Shell 选择解析方式。未识别的 Shell 显示命令原文。解释器仅使用本地规则和宿主记录的命令文本。命令原文和执行输出保存在当前 Hana App 的本地数据区。

卡片会跟随当前聊天，并在卡片关闭后继续采集已绑定聊天的命令。只在宿主提供可靠关联时显示子 Agent 命令；关联可能不完整。它不会自动打开卡片，也不会判定某条命令是否安全或是否达成业务目标。

记录最多保留 7 天，全 App 最多 400 条；命令原文最多保存 8,000 个字符，每条输出最多保存 1,500 个字符。清空记录不删除自定义规则。退出状态以宿主报告为准；长时间运行的命令若没有后续宿主状态，显示为处理中或未确认。

在宿主卡头的 `⋯` 中可以打开或重新加载规则文件。如果宿主菜单不可用，卡片会显示同样的操作。卡片颜色随 HanaAgent 生效的主题变化。选择一条记录可展开摘要、命令原文和可用的执行输出。上翻时暂停跟随，点击圆形下箭头可回到底部，拖动按钮可以挪开它。

## 编辑规则

选择“打开规则文件”打开应用数据目录中的 `rules.md`。编辑同一个 `json` 围栏块里的 `builtinRules`（默认区）或 `customRules`（自定义区），保存后选择“重新加载”。自定义区的同 ID 条目优先，各区内的 ID 必须唯一。可以在围栏外记笔记。文件无效时继续使用上一份有效规则。

从首版升级时，已有 `user-rules.md` 的条目会迁入自定义区，旧文件原样保留。如果旧文件有误，先打开旧文件修复，再重新加载完成迁移。后续升级会追加此前未处理过的默认规则 ID，保留已有修改和删除。出现默认规则更新提示时，可以选择用随包版本替换整个默认区，替换前会备份文件，并保留自定义区和笔记。

词典更新或重新加载后，卡片会用生效的规则重算原文完整且 Shell 已识别的历史记录摘要。截断的记录或未识别的 Shell 沿用已保存的解释或原文。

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

Codex 和 Claude Code 的 Hook 读取宿主提供的命令及输出；Codex 的本地 MCP 连接只为面板读取记录。浏览器备用服务仅监听本机回环地址，其链接包含访问密钥，请勿分享。

Hana App 请求读取当前聊天、读取任务关联、打开本地规则文件以及复制命令文本的权限。聊天读取权限撤销后，采集会暂停。请在 Hana App Manager 中审阅这些权限。

## 许可

CommandLens 源码使用 [MIT License](LICENSE)。Hana 归档包含 Apache-2.0 许可的 Hana App SDK，并保留 SDK 随附的第三方许可声明。
