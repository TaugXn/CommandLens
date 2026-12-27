## CommandLens 2.2.0

- 细化 Git 推送与配置、Bash 条件和重定向、PowerShell 管道与依赖管理的操作说明。
- 修复清空后历史重现、审批状态和原文截断提示，减少 Codex 面板读取日志的次数。
- 修复 Hana 切换会话和刷新时的显示问题，改善大词典迁移与损坏快照恢复。
- Windows 通用包加入 Google Antigravity 命令日志适配预览，已登录桌面兼容性待验收。

## 升级前

升级会替换默认词典，已有自定义词典保持原样。要保留改过的默认解释，请把整条规则复制到 `custom.md` 的 `rules` 数组，保留相同的 ID。

## 安装

Codex、Antigravity、Claude Code 和 DSH 本地安装使用 `command-lens-windows-2.2.0.zip`。Hana 导入 `app-command-lens-2.2.0.zip`。下载后用 `SHA256SUMS.txt` 核对校验值。市场登记文件 `app-command-lens-2.2.0.entry.json` 无需手动安装。

[安装说明](https://github.com/TaugXn/CommandLens/blob/v2.2.0/README.md#安装)
