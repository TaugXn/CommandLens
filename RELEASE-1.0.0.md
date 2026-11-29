# 命令透镜 1.0.0

补齐 PowerShell 赋值、多行文本和脚本输入解释。Codex、Claude、DSH 展开后按说明、命令原文、输出排列；各宿主的命令原文和输出默认折叠，收起时只显示标题，展开后正文另起一行，刷新保留开合状态。Hana 移除原文复制按钮及对应权限。Codex 后台刷新保持按钮稳定，手动刷新才显示忙碌状态。

安装资产：

- `command-lens-windows-1.0.0.zip`：Codex、Claude Code、DSH。
- `app-command-lens-1.0.0.zip`：Hana App Manager。
- `SHA256SUMS.txt`：两个 ZIP 的 SHA-256。

DSH 根包包含预生成客户端，可使用 GitHub 仓库地址安装；旧版和新版沿用 `command-lens-dsh` 身份。DSH 适配基线为 0.2.1-rc.5；Hana 包以 1.3.6-beta 配套 SDK 构建。Hana 由 Agent 下载校验 ZIP，再通过 `extension_manager` 提交安装审阅，用户确认后查询结果。

Hana 沿用原有词典更新提示，原按钮改为“保留自增规则并更新词典”。默认词典更新保留用户新增 ID、自定义区及笔记，覆盖前生成备份；修复提示区域被命令记录挤压的问题。

Codex、Claude 恢复原来的随包词典读取方式，撤回新增的规则管理交互。DSH 的用户规则独立保存在当前 profile 的 `command-lens/rules.md`；侧栏显示文件位置，保存后“重新加载”即可生效，升级保留用户文件。所有宿主的版本检查与自动升级代码均已移除，采用手动下载新包及宿主原有安装方式更新。

验收进度记录在发布检查报告中。正式发布门槛：自动回归和完整验包通过；Codex、DSH、Hana 实际安装验收；公开后的匿名下载和 DSH 添加插件窗口验收。Claude 以开发侧代码检查与隔离测试验收。

当前处于发布准备。已通过新增语义及原功能回归、Codex 320／600 宽度的真实浏览器 DOM 验证、DSH 0.2.1-rc.5 根包隔离安装与真实事件采集、Claude 隔离安装与文件事件验证，以及 Hana 后端隔离测试。Windows PowerShell 5.1 与 PowerShell 7 的赋值实际运行结果已交叉核对。

Hana 官方静态目录和归档校验通过；官方 Electron smoke 的后端加载成功，UI 进程退出并缺少 SDK 握手，与 0.9.0 既有检查结果一致，仍需处理。Codex／DSH／Hana 的本次桌面实际安装，以及公开后的匿名下载和 DSH 地址安装尚待完成，因此暂不发布正式 Latest。
