# CommandLens · 命令透镜

**看懂 AI Agent 执行的命令和文件操作。**

命令透镜用本地词典解释终端命令和文件操作，显示操作对象和执行结果。支持 Codex、Claude Code、DeepSeek Harness（DSH）和 HanaAgent。

## 安装

[Windows 通用包](https://github.com/TaugXn/CommandLens/releases/download/v2.2.0/command-lens-windows-2.2.0.zip) · [Hana 安装包](https://github.com/TaugXn/CommandLens/releases/download/v2.2.0/app-command-lens-2.2.0.zip) · [SHA-256 校验值](https://github.com/TaugXn/CommandLens/releases/download/v2.2.0/SHA256SUMS.txt)

手动下载后，用 PowerShell 的 `Get-FileHash 文件名.zip` 核对校验值。Codex、Antigravity 和 Claude Code 需要 Windows 和 Node.js 24+。将通用包解压到固定目录，在包含 `integrations` 的目录运行下列命令。

### Codex

1. 运行 `node integrations/install.mjs install codex`，在 Codex 的 Hooks 设置中审阅并信任两个 CommandLens Hook。
2. 添加本地 STDIO MCP，名称填 `command-lens`，命令填 `node`，参数填 `integrations/codex-mcp.mjs` 的完整绝对路径，作为一个参数。
3. 在新会话右侧选择「新建标签页 → 更多工具 → 插件和 MCP → 命令透镜」。

### Google Antigravity（预览）

运行 `node integrations/install.mjs install antigravity` 后重启宿主。全局 MCP 自动观察新会话。可运行 `node integrations/panel.mjs antigravity`，打开终端输出的本地私有链接选择会话。用 `node integrations/install.mjs clear antigravity --all` 清空显示记录，用 `node integrations/install.mjs uninstall antigravity` 卸载后重启。桌面内嵌显示和文件工具待验证。

### Claude Code

运行 `node integrations/install.mjs install claude`。状态栏会显示最近记录。用 `node integrations/panel.mjs claude '会话ID'` 启动该会话的浏览器面板。本地链接含访问密钥，请勿分享。

### DeepSeek Harness（DSH）

在「插件 → 添加插件」输入 `https://github.com/TaugXn/CommandLens`，重启后在右侧栏选择「命令透镜」。适配 DSH `0.2.1-rc.5`。

### HanaAgent

在官方应用市场搜索「命令透镜」。若市场尚未提供当前版本，可在 App Manager 导入上方 Hana ZIP，审阅权限并安装。在卡片中心打开「命令透镜」。

## 使用与注意事项

**词典**　升级会替换默认词典 `builtin.md`，并保留自定义词典 `custom.md`。请把长期使用的规则写进自定义词典，保存后点「重新加载」。同 ID 的自定义规则会整条覆盖默认规则。不同 ID 的规则同时匹配时，优先使用子命令更具体的规则，具体程度相同时优先使用自定义规则。[词典示例](https://github.com/TaugXn/CommandLens/blob/v2.2.0/docs/DICTIONARY.md)

**执行状态**　「已提交」表示收到请求，可能仍在等待审批。「运行中」表示已确认正在执行。「成功／失败」（Hana 显示 ✓／×）依据宿主结果或进程退出码判断。「已拒绝」表示宿主拒绝操作。「结果未知」表示暂时无法确认结果。

**记录保存**　命令透镜的记录视图保留最近 7 天、最多 400 条。宿主原始日志按各自策略保存。

| 宿主 | 本机记录位置 |
| --- | --- |
| Codex、Claude Code | 默认在 `%LOCALAPPDATA%\CommandLens\` 下的 `codex`、`claude` 目录。Codex 还会合并本机会话日志。 |
| Antigravity | 只读 `~/.gemini/antigravity/brain/<会话ID>/.system_generated/logs/transcript_full.jsonl`，提取命令及结果，清空只写本机标记。 |
| DSH | 从当前会话事件生成，退出码补充记录写入宿主会话日志。 |
| HanaAgent | `<HANA_HOME>/app-data/command-lens/storage/global.json` |

**DSH 暂不采集 `dsh-ops` 的 `ops_*` 工具。**

命令解释在本机完成，无需调用模型。每 7 天自动向 GitHub 检查一次更新，也可随时手动检查。确认后下载并校验安装包。更新请求不上传命令、输出或词典。

[MIT 许可](LICENSE)
