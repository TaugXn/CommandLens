# Codex PowerShell 规则

```json
{
  "version": 1,
  "rules": [
    { "id": "codex-get-location", "shell": "powershell", "command": "Get-Location", "summary": "查看当前工作目录" },
    { "id": "codex-select-object", "shell": "powershell", "command": "Select-Object", "summary": "选取管道中的对象或其属性" },
    { "id": "codex-exit", "shell": "powershell", "command": "exit", "summary": "退出当前 PowerShell 进程" }
  ]
}
```
