# CommandLens 1.3.0 正式版

**1.2.0 及更早版本需要手动升级一次。** 按 [README](https://github.com/TaugXn/CommandLens/blob/v1.3.0/README.md#更新和卸载) 备份并安装 1.3.0，此后才能收到新版提醒。

## 自 1.0.0 以来的变化

- 命令记录用一行展示动作、对象和状态，悬浮查看详细解释。改进 223 条内置规则的表述，支持部分 Python 和 JavaScript 脚本的静态分析。
- 四个宿主均可分别编辑默认词典和自定义词典，支持迁移旧规则、重新加载和更新前备份。
- 增加正式版提醒和手动更新。面板隐藏时暂停刷新。

## 如何更新

每天首次打开面板时后台查询 GitHub Releases。Claude 仅使用状态栏时也会触发一次后台检查。没有新版或自动检查失败时不打扰当前工作。选择“稍后提醒”可推迟到次日，手动检查始终可用。

- Codex 与 Claude Code 在面板点“立即更新”。同目录共用一份程序。重连 MCP、重开 Claude 面板，备用面板服务需重新登录 Windows。已打开的会话不会被关闭。
- DSH 使用当前 profile 的插件管理命令安装校验过的本地子包，重启后核对版本。
- Hana 在卡头“···”中检查更新，点“下载并校验”，再到市场的“已安装 → 安装”选择提示的 ZIP 进行审阅。拒绝后保留旧版，不会自动再提交。

检查和下载仅访问 api.github.com、github.com 及 release-assets.githubusercontent.com，不上传命令、输出、路径、会话或词典。点击后才下载。程序更新保留词典的修改、清空和删除状态。是否重置默认词典由用户单独确认。

## 离线安装及恢复

| 文件 | 用途 |
| --- | --- |
| [command-lens-windows-1.3.0.zip](https://github.com/TaugXn/CommandLens/releases/download/v1.3.0/command-lens-windows-1.3.0.zip) | Codex、Claude Code、DSH |
| [app-command-lens-1.3.0.zip](https://github.com/TaugXn/CommandLens/releases/download/v1.3.0/app-command-lens-1.3.0.zip) | Hana（桌面卡片及安装审阅流程尚未完成实机验证） |
| [SHA256SUMS.txt](https://github.com/TaugXn/CommandLens/releases/download/v1.3.0/SHA256SUMS.txt) | 用 Get-FileHash 核对完整性，校验文件本身无法独立证明来源 |

下载失败请检查网络，限流后稍后重试。Windows 写入或启动检查失败时不切换版本。保留整个原目录和用户数据，需要恢复时先退出相关进程，再将安装目录下的 `.commandlens/active.json` 改名，或按 README 手动安装旧包。DSH 核对当前 profile 的插件和配置备份后从原来源恢复。Hana 重新导入同 ID 的原安装包并确认。
