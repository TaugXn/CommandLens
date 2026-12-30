## CommandLens 2.3.0

- Hana 合并密集输出保存，保存失败后自动重试。清空失败保留原记录，聊天绑定失败暂停采集，可在卡片重试。
- 文件工具保留动作、路径和状态，移除正文、补丁和结果回显。终端命令和输出仍按原规则保留。
- Codex 和 Claude Code 安装、卸载时检测配置冲突，防止后到的未知结果覆盖明确状态。
- 修正 Git 分支写操作和预演提示，处理 DSH 结果早于调用到达的情况。

## 升级前

升级会替换默认词典，已有自定义词典保持原样。要保留改过的默认解释，请把整条规则复制到 `custom.md` 的 `rules` 数组，保留相同的 ID。

## 安装

Codex、Antigravity、Claude Code 和 DSH 本地安装使用 `command-lens-windows-2.3.0.zip`。Hana 导入 `app-command-lens-2.3.0.zip`。下载后用 `SHA256SUMS.txt` 核对校验值。市场登记文件 `app-command-lens-2.3.0.entry.json` 无需手动安装。

[安装说明](https://github.com/TaugXn/CommandLens/blob/v2.3.0/README.md#安装)
