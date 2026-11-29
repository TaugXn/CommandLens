# 命令透镜 1.0.0

补齐 PowerShell 赋值、多行文本和脚本输入解释；四宿主读取可编辑的用户词典；增加用户触发的 GitHub 检查更新和 Agent 获取／升级流程。Codex 展开后按说明、命令、输出排列，命令和输出各自折叠为一行预览。

安装资产：

- `command-lens-windows-1.0.0.zip`：Codex、Claude Code、DSH。
- `app-command-lens-1.0.0.zip`：Hana App Manager。
- `SHA256SUMS.txt`：两个 ZIP 的 SHA-256。

DSH 根包包含预生成客户端，可使用 GitHub 仓库地址安装；旧版和新版沿用 `command-lens-dsh` 身份。DSH 适配基线为 0.2.1-rc.5；Hana 包以 1.3.6-beta 配套 SDK 构建。Hana 由 Agent 下载校验 ZIP，再通过 `extension_manager` 提交安装审阅，用户确认后查询结果。

默认词典更新保留默认区中的用户新增 ID、自定义区及笔记，覆盖前生成备份。程序更新保留用户数据目录中的词典与历史记录；Codex／Claude 升级失败时恢复已替换文件及宿主配置。

验收进度记录在发布检查报告中。正式发布门槛：自动回归和完整验包通过；Codex、DSH、Hana 实际安装验收；公开后的匿名下载和 DSH 添加插件窗口验收。Claude 以开发侧代码检查与隔离测试验收。

当前处于发布准备。已通过新增语义及原功能回归、Codex 320／600 宽度的真实浏览器 DOM 验证、DSH 0.2.1-rc.5 根包隔离安装与真实事件采集、Claude 隔离安装与文件事件验证，以及 Hana 后端隔离测试。Windows PowerShell 5.1 与 PowerShell 7 的赋值实际运行结果已交叉核对。

Hana 官方静态目录和归档校验通过；官方 Electron smoke 的后端加载成功，UI 进程退出并缺少 SDK 握手，与 0.9.0 既有检查结果一致，仍需处理。Codex／DSH／Hana 的本次桌面实际安装，以及公开后的匿名下载和 DSH 地址安装尚待完成，因此暂不发布正式 Latest。
