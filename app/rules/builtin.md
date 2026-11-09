# CommandLens 内置规则

此文件随 App 发布，只读。规则为本地静态资料，不会执行脚本或调用模型。

```json
{
  "version": 1,
  "rules": [
    { "id": "ps-get-child-item", "shell": "powershell", "command": "Get-ChildItem", "summary": "列出目录内容", "parameters": { "-Path": "指定要列出的路径", "-LiteralPath": "按原样指定路径", "-Filter": "筛选名称", "-Depth": "限制递归层数" }, "switches": ["-Recurse", "-Force", "-File", "-Directory", "-Name"] },
    { "id": "ps-get-content", "shell": "powershell", "command": "Get-Content", "summary": "读取文件文本内容", "parameters": { "-Path": "指定文件路径", "-LiteralPath": "按原样指定文件路径", "-TotalCount": "限制读取的开头行数", "-Tail": "限制读取的末尾行数", "-Encoding": "选择文本编码" }, "switches": ["-Raw", "-Wait"] },
    { "id": "ps-set-content", "shell": "powershell", "command": "Set-Content", "summary": "把内容写入文件", "parameters": { "-Path": "指定目标文件路径", "-LiteralPath": "按原样指定目标路径", "-Value": "指定写入内容", "-Encoding": "选择写入编码" }, "switches": ["-NoNewline", "-Force"], "effects": ["写入或覆盖文件"] },
    { "id": "ps-out-file", "shell": "powershell", "command": "Out-File", "summary": "把管道内容写入文件", "parameters": { "-FilePath": "指定目标文件路径", "-LiteralPath": "按原样指定目标路径", "-Encoding": "选择写入编码", "-Width": "设置输出行宽" }, "switches": ["-Append", "-NoClobber", "-Force"], "effects": ["写入文件；未使用追加选项时可能覆盖原内容"] },
    { "id": "ps-copy-item", "shell": "powershell", "command": "Copy-Item", "summary": "复制文件或目录", "parameters": { "-Path": "指定来源路径", "-Destination": "指定目标路径", "-LiteralPath": "按原样指定来源路径" }, "switches": ["-Recurse", "-Force", "-Container"], "effects": ["在目标位置创建副本；目标同名项可能被覆盖"] },
    { "id": "ps-move-item", "shell": "powershell", "command": "Move-Item", "summary": "移动或重命名文件或目录", "parameters": { "-Path": "指定来源路径", "-Destination": "指定目标路径", "-LiteralPath": "按原样指定来源路径" }, "switches": ["-Force"], "effects": ["更改源项所在位置或名称"] },
    { "id": "ps-remove-item", "shell": "powershell", "command": "Remove-Item", "summary": "删除文件或目录", "parameters": { "-Path": "指定删除目标", "-LiteralPath": "按原样指定删除目标" }, "switches": ["-Recurse", "-Force", "-Confirm", "-WhatIf"], "effects": ["可能删除目标项；递归选项会扩大删除范围"] },
    { "id": "ps-test-path", "shell": "powershell", "command": "Test-Path", "summary": "检查路径或指定对象是否存在", "parameters": { "-Path": "指定待检查路径", "-LiteralPath": "按原样指定待检查路径", "-PathType": "限定检查对象类型" }, "switches": ["-IsValid", "-Include", "-Exclude"] },
    { "id": "ps-get-command", "shell": "powershell", "command": "Get-Command", "summary": "查询命令、程序或脚本的可用信息", "parameters": { "-Name": "指定命令名称", "-CommandType": "筛选命令类别", "-Module": "筛选模块来源" }, "switches": ["-All", "-ListImported"] },
    { "id": "ps-select-string", "shell": "powershell", "command": "Select-String", "summary": "在文本中查找匹配的行", "parameters": { "-Path": "指定要搜索的文件", "-Pattern": "指定搜索模式", "-LiteralPath": "按原样指定文件路径", "-Context": "显示匹配行前后的内容" }, "switches": ["-SimpleMatch", "-CaseSensitive", "-List", "-AllMatches"] },
    { "id": "ps-set-location", "shell": "powershell", "command": "Set-Location", "summary": "切换 PowerShell 当前工作目录", "parameters": { "-Path": "指定目标目录", "-LiteralPath": "按原样指定目标目录" }, "switches": ["-PassThru"], "effects": ["只改变当前 PowerShell 进程的目录状态"] },
    { "id": "ps-get-process", "shell": "powershell", "command": "Get-Process", "summary": "查询正在运行的进程", "parameters": { "-Name": "按进程名筛选", "-Id": "按进程 ID 筛选", "-ComputerName": "指定远程计算机" }, "switches": ["-IncludeUserName", "-Module"] },
    { "id": "ps-stop-process", "shell": "powershell", "command": "Stop-Process", "summary": "请求结束指定进程", "parameters": { "-Name": "按进程名指定目标", "-Id": "按进程 ID 指定目标", "-InputObject": "指定进程对象" }, "switches": ["-Force", "-PassThru", "-Confirm", "-WhatIf"], "effects": ["可能结束目标进程并丢失其未保存工作"] },
    { "id": "ps-new-item", "shell": "powershell", "command": "New-Item", "summary": "创建文件、目录或其他项目", "parameters": { "-Path": "指定创建位置", "-Name": "指定项目名称", "-ItemType": "指定项目类型", "-Value": "指定初始内容" }, "switches": ["-Force", "-WhatIf", "-Confirm"], "effects": ["在目标位置创建项目；已有同名项的结果取决于参数与提供方"] },
    { "id": "ps-get-item", "shell": "powershell", "command": "Get-Item", "summary": "查询一个文件、目录或其他项目的信息", "parameters": { "-Path": "指定目标路径", "-LiteralPath": "按原样指定目标路径" }, "switches": ["-Force"] },
    { "id": "ps-invoke-expression", "shell": "powershell", "command": "Invoke-Expression", "summary": "把字符串作为 PowerShell 表达式执行", "parameters": { "-Command": "指定要执行的字符串" }, "effects": ["动态执行文本中的 PowerShell 操作"] },
    { "id": "ps-interpreter", "shell": "powershell", "command": "powershell", "summary": "启动 PowerShell 子进程", "parameters": { "-File": "指定脚本文件", "-ExecutionPolicy": "设置本次进程策略参数" }, "switches": ["-NoProfile", "-NonInteractive", "-NoLogo"], "effects": ["启动另一个 PowerShell 进程；脚本正文不读取"] },
    { "id": "ps-pwsh", "shell": "powershell", "command": "pwsh", "summary": "启动 PowerShell 子进程", "parameters": { "-File": "指定脚本文件", "-ExecutionPolicy": "设置本次进程策略参数" }, "switches": ["-NoProfile", "-NonInteractive", "-NoLogo"], "effects": ["启动另一个 PowerShell 进程；脚本正文不读取"] },
    { "id": "git-status", "shell": "powershell", "command": "git", "subcommand": "status", "summary": "读取 Git 工作区与暂存区状态", "switches": ["--short", "--branch", "--porcelain"] },
    { "id": "git-diff", "shell": "powershell", "command": "git", "subcommand": "diff", "summary": "查看 Git 差异", "switches": ["--staged", "--stat", "--name-only", "--check"] },
    { "id": "git-log", "shell": "powershell", "command": "git", "subcommand": "log", "summary": "读取 Git 提交记录", "switches": ["--oneline", "--graph", "--decorate", "--all"] },
    { "id": "git-add", "shell": "powershell", "command": "git", "subcommand": "add", "summary": "把指定路径的当前内容加入 Git 暂存区", "switches": ["--all", "--update", "--intent-to-add"], "effects": ["更改暂存区；这还不是提交"] },
    { "id": "git-commit", "shell": "powershell", "command": "git", "subcommand": "commit", "summary": "创建一个 Git 本地提交", "parameters": { "-m": "指定提交说明" }, "switches": ["--amend", "--no-verify", "--allow-empty"], "effects": ["写入本地提交历史；不会自动推送到 GitHub"] },
    { "id": "git-push", "shell": "powershell", "command": "git", "subcommand": "push", "summary": "向远端仓库推送提交", "switches": ["--force", "--force-with-lease", "--tags", "--dry-run"], "effects": ["可能通过网络更改远端仓库内容"] },
    { "id": "git-pull", "shell": "powershell", "command": "git", "subcommand": "pull", "summary": "从远端获取并整合提交", "switches": ["--rebase", "--ff-only", "--no-commit", "--dry-run"], "effects": ["可能访问网络并更改本地分支与工作区"] },
    { "id": "git-checkout", "shell": "powershell", "command": "git", "subcommand": "checkout", "summary": "切换分支或恢复路径内容", "switches": ["--detach", "-b", "-B", "--"], "effects": ["可能更改当前分支或工作区文件"] },
    { "id": "python", "shell": "powershell", "command": "python", "summary": "启动 Python 解释器", "parameters": { "-m": "按模块名启动", "-c": "执行内嵌代码（正文不分析）" }, "effects": ["可能执行脚本或内嵌代码；业务行为未知"] },
    { "id": "python3", "shell": "powershell", "command": "python3", "summary": "启动 Python 解释器", "parameters": { "-m": "按模块名启动", "-c": "执行内嵌代码（正文不分析）" }, "effects": ["可能执行脚本或内嵌代码；业务行为未知"] },
    { "id": "python-launcher", "shell": "powershell", "command": "py", "summary": "启动 Python 解释器", "parameters": { "-m": "按模块名启动", "-c": "执行内嵌代码（正文不分析）" }, "effects": ["可能执行脚本或内嵌代码；业务行为未知"] },
    { "id": "node", "shell": "powershell", "command": "node", "summary": "启动 Node.js 解释器", "parameters": { "-e": "执行内嵌 JavaScript（正文不分析）", "--eval": "执行内嵌 JavaScript（正文不分析）", "--print": "执行并打印内嵌 JavaScript（正文不分析）" }, "effects": ["可能执行脚本或内嵌代码；业务行为未知"] },
    { "id": "npm-install", "shell": "powershell", "command": "npm", "subcommand": "install", "summary": "安装或更新 npm 依赖", "switches": ["--save-dev", "--global", "--ignore-scripts", "--package-lock-only"], "effects": ["可能联网下载包并更改 node_modules 或锁文件"] },
    { "id": "npm-test", "shell": "powershell", "command": "npm", "subcommand": "test", "summary": "执行项目声明的 npm 测试脚本", "effects": ["运行 package.json 中的脚本；不读取脚本内容"] },
    { "id": "npm-run", "shell": "powershell", "command": "npm", "subcommand": "run", "summary": "执行项目声明的 npm 脚本", "parameters": { "--workspace": "选择工作区" }, "effects": ["运行 package.json 中对应脚本；不读取脚本内容"] }
  ]
}
```
