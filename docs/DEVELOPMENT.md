# 开发与发布

运行 `npm test`，测试使用 Node.js 内置 test runner。Windows 通用包在 Node.js 24 验证；CI 使用 Node.js 26。DSH 适配以 0.2.1-rc.5 为验证基线，peer 精确限定此版本。

```powershell
npm test
npm run build:dsh
node scripts/build-dsh.mjs --check
npm run package:windows
```

`integrations/dsh/client.js` 是 GitHub 安装必需的预生成入口，必须与源码一起提交。根包和 ZIP 内 DSH 子包均使用 `command-lens-dsh`，patch ID 为 `command-lens`，沿用旧版插件身份。

Hana 使用与宿主配套的本地 Server/App Creator、Python 3、Node.js 26：

```powershell
$env:HANA_SERVER_ROOT = 'C:\path\to\hana-server'
npm run build
npm run package
npm run check:release -- --write-checksums
```

构建会重新生成 Hana 暂存目录；产物在 `dist/`，安装包、SHA256SUMS.txt 和检查报告在 `artifacts/`。用 `node scripts/check-update.mjs` 在临时目录验证1.2.0、1.3.0、1.6.0 和 2.0.0 Windows ZIP 到当前包的升级。首次生成校验文件后，再运行一次不带 `--write-checksums` 的检查，独立验证校验值。不要用旧 `dist` 代替最终提交的重新构建。

CI 运行回归、生成客户端一致性检查、Edge 界面测试、Windows 打包和包内入口检查。完整发布检查还要求 Hana 配套 Creator/SDK。Hana 静态校验通过后，使用官方 `validate-app.mjs --archive <ZIP> --smoke --json` 验证后端加载、卡片渲染及 SDK 握手。

两包分别按 `scripts/windows-files.txt` 和 `scripts/hana-files.txt` 核对实际文件，清单独立于打包脚本。增删文件时先检查运行依赖、离线安装和许可，再更新对应清单。Hana 的两份第三方声明只有在逐字节一致时才共用 `ui/assets/THIRD_PARTY_NOTICES.txt`。正式 ZIP 必须与打包器生成的条目配套，勿二次压缩。

发布前统一根包、Hana manifest、DSH 子包和 Codex MCP 的版本。提交后从对应提交重新构建；校验两种 ZIP、规则和许可。在草稿中附上两种 ZIP、官方打包器生成的 Hana `.entry.json` 和 `SHA256SUMS.txt`。逐项核对版本、身份、文件名、大小和摘要后发布正式版并设为 Latest，再验证匿名下载、首次安装和 DSH 仓库地址安装。实际桌面验收与自动测试分别记录。Claude 使用代码检查和隔离集成测试验收。

解释器的 `EXPLANATION_VERSION` 与产品版本独立。提高它后，原文完整且 Shell 已知的历史终端记录会按有效词典重新解释。原文保存上限 8,000 字符；输出 500 字符，超长保留末尾；记录最多保留 7 天、400 条。原生文件工具只保留动作、路径与状态等元数据。Hana 加载时清除旧记录中的正文，Windows Hook 读取旧文件记录时重写并保留原时间。宿主自身日志不变。Windows Hook 的七天限制作用于可见记录。闲置期间过期文件可能仍在磁盘，下次写入会清理过期文件。当前解释版本为 16。Codex 两种面板和 Hana 保留待选择的新版提示，Claude Code 和 DSH 沿用三秒计时。

随包原始词典与可编辑的 `builtin.md`、`custom.md` 都使用 `version: 1`。`builtin.version` 记录已交付版本。升级覆盖默认文件，`custom.md` 保持原样，`rules-state.json` 保存上次有效解析结果。Hana 原双区和 DSH 旧单文件只用于首次迁移。DSH 构建脚本把解析器、共用读写逻辑和原始规则编入服务端 `dictionary.mjs`。修改后运行 `npm run build:dsh`，不要手改生成文件。

运行 `npm run test:dom` 检查共用终端渲染器的折叠标题、正文可见性及刷新后的阅读位置；运行 `npm run test:hana-ui` 检查不同卡片高度下的提示区占位、重复提示去重、新版选择持续显示和普通反馈的三秒计时，以及原文／输出折叠与刷新状态。

Windows 上两项界面测试默认使用本机 Edge 和独立的临时用户目录。请在允许 Edge 启动子进程并访问本机回环地址的环境中运行。测试通过 Windows 作业对象管理本次浏览器进程树，启动保护失败时会终止测试。排查超时时先检查浏览器启动日志和本地页面请求。验收要求浏览器正常退出且页面返回通过标记，Hana 还须生成截图。

## 安装维护

[词典配置](DICTIONARY.md) · [安装步骤](../README.md#安装)

**恢复** 断网或限流后可手动重试。Windows 保留旧程序，在安装目录的 `.commandlens` 下校验新版并切换启动位置。写入失败或切换前中断时仍启动原版。启动异常时先关闭相关进程，备份整个安装目录，将 `.commandlens/active.json` 改名可回到初次解压的版本。需要指定版本时按上面的手动流程重新安装。DSH 安装异常请先检查当前 profile 下的版本，再按提示核对备份并重装原插件。Hana 可重新导入旧 ZIP 交给宿主确认。

Codex／Claude 卸载脚本保留本地记录与两份词典。DSH、Hana 数据的保留还取决于宿主的数据清理选项。

- Codex：先在设置中删除本插件 MCP，再运行 `node integrations/install.mjs uninstall codex`；同时移除备用面板登录任务。
- Claude：运行 `node integrations/install.mjs uninstall claude`，恢复原状态栏。
- DSH：退出桌面端后运行 `dsh plugin --profile desktop remove command-lens-dsh`。
- Hana：在 App Manager 卸载。
