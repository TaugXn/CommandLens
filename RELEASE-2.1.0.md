## CommandLens 2.1.0

- 修复预演和确认参数导致的解释失败、命令查找说明逐字拆分，以及 Git 修订提交的说明矛盾。
- 补充变量赋值、条件、工具参数、脚本输出和日志去向。解释中隐藏识别出的敏感值。
- 单条解释失败时保留可用的旧说明，其余记录继续刷新。

## 升级前

升级会替换默认词典，已有自定义词典保持原样。要保留改过的默认解释，请把整条规则复制到 `custom.md` 的 `rules` 数组，保留相同的 ID。

## 安装

Codex、Claude Code 和 DSH 本地安装使用 `command-lens-windows-2.1.0.zip`。Hana 导入 `app-command-lens-2.1.0.zip`。下载后用 `SHA256SUMS.txt` 核对校验值。市场登记文件 `app-command-lens-2.1.0.entry.json` 无需手动安装。

[安装说明](https://github.com/TaugXn/CommandLens/blob/v2.1.0/README.md#安装)
