# CommandLens 默认规则

程序更新时会覆盖这份默认词典。想修改某条解释，请将整条规则复制到自定义词典（`custom.md`）的 `rules` 数组中，保留相同的 `id`，修改后保存并点击「重新加载」。同 ID 的自定义规则会整条覆盖默认规则。

```json





{
  "version": 1,
  "rules": [
    {
      "id": "ps-get-child-item",
      "shell": "powershell",
      "command": "Get-ChildItem",
      "summary": "查看文件夹中的项目",
      "parameters": {
        "-Path": "指定要列出的路径",
        "-LiteralPath": "按原样指定路径",
        "-Filter": "筛选名称",
        "-Depth": "限制递归层数"
      },
      "switches": [
        "-Recurse",
        "-Force",
        "-File",
        "-Directory",
        "-Name"
      ]
    },
    {
      "id": "ps-get-content",
      "shell": "powershell",
      "command": "Get-Content",
      "summary": "读取指定文件的内容",
      "parameters": {
        "-Path": "指定文件路径",
        "-LiteralPath": "按原样指定文件路径",
        "-TotalCount": "限制读取的开头行数",
        "-Tail": "限制读取的末尾行数",
        "-Encoding": "选择文本编码",
        "-Head": "指定Head选项的值",
        "-First": "指定First选项的值"
      },
      "switches": [
        "-Raw",
        "-Wait"
      ]
    },
    {
      "id": "ps-set-content",
      "shell": "powershell",
      "command": "Set-Content",
      "summary": "写入指定文件，覆盖原内容",
      "parameters": {
        "-Path": "指定目标文件路径",
        "-LiteralPath": "按原样指定目标路径",
        "-Value": "指定写入内容",
        "-Encoding": "选择写入编码"
      },
      "switches": [
        "-NoNewline",
        "-Force",
        "-WhatIf"
      ],
      "effects": [
        "写入或覆盖文件"
      ]
    },
    {
      "id": "ps-out-file",
      "shell": "powershell",
      "command": "Out-File",
      "summary": "将格式化输出写入文件",
      "parameters": {
        "-FilePath": "指定目标文件路径",
        "-LiteralPath": "按原样指定目标路径",
        "-Encoding": "选择写入编码",
        "-Width": "设置输出行宽"
      },
      "switches": [
        "-Append",
        "-NoClobber",
        "-Force",
        "-WhatIf"
      ],
      "effects": [
        "写入文件，默认覆盖已有内容"
      ]
    },
    {
      "id": "ps-copy-item",
      "shell": "powershell",
      "command": "Copy-Item",
      "summary": "复制指定路径的内容",
      "parameters": {
        "-Path": "指定来源路径",
        "-Destination": "指定目标路径",
        "-LiteralPath": "按原样指定来源路径"
      },
      "switches": [
        "-Recurse",
        "-Force",
        "-Container",
        "-WhatIf"
      ],
      "effects": [
        "创建目标副本，同名项可能被覆盖"
      ]
    },
    {
      "id": "ps-move-item",
      "shell": "powershell",
      "command": "Move-Item",
      "summary": "移动指定路径的内容",
      "parameters": {
        "-Path": "指定来源路径",
        "-Destination": "指定目标路径",
        "-LiteralPath": "按原样指定来源路径"
      },
      "switches": [
        "-Force",
        "-WhatIf"
      ],
      "effects": [
        "更改源项所在位置或名称"
      ]
    },
    {
      "id": "ps-remove-item",
      "shell": "powershell",
      "command": "Remove-Item",
      "summary": "删除指定路径的项目",
      "parameters": {
        "-Path": "指定删除目标",
        "-LiteralPath": "按原样指定删除目标"
      },
      "switches": [
        "-Recurse",
        "-Force",
        "-Confirm",
        "-WhatIf"
      ],
      "effects": [
        "可能删除目标项；递归选项会扩大删除范围"
      ]
    },
    {
      "id": "ps-test-path",
      "shell": "powershell",
      "command": "Test-Path",
      "summary": "检查指定路径是否存在",
      "parameters": {
        "-Path": "指定待检查路径",
        "-LiteralPath": "按原样指定待检查路径",
        "-PathType": "限定检查对象类型",
        "-Include": "指定包含模式",
        "-Exclude": "指定排除模式"
      },
      "switches": [
        "-IsValid"
      ]
    },
    {
      "id": "ps-get-command",
      "shell": "powershell",
      "command": "Get-Command",
      "summary": "查看可用命令的信息",
      "parameters": {
        "-Name": "指定命令名称",
        "-CommandType": "筛选命令类别",
        "-Module": "筛选模块来源"
      },
      "switches": [
        "-All",
        "-ListImported"
      ]
    },
    {
      "id": "ps-select-string",
      "shell": "powershell",
      "command": "Select-String",
      "summary": "在输入文本中查找匹配内容",
      "parameters": {
        "-Path": "指定要搜索的文件",
        "-Pattern": "指定搜索模式",
        "-LiteralPath": "按原样指定文件路径",
        "-Context": "显示匹配行前后的内容"
      },
      "switches": [
        "-Quiet",
        "-NotMatch",
        "-SimpleMatch",
        "-CaseSensitive",
        "-List",
        "-AllMatches"
      ]
    },
    {
      "id": "ps-set-location",
      "shell": "powershell",
      "command": "Set-Location",
      "summary": "进入指定文件夹",
      "parameters": {
        "-Path": "指定目标目录",
        "-LiteralPath": "按原样指定目标目录"
      },
      "switches": [
        "-PassThru"
      ],
      "effects": [
        "改变当前 PowerShell 会话的目录状态"
      ]
    },
    {
      "id": "ps-get-process",
      "shell": "powershell",
      "command": "Get-Process",
      "summary": "查看正在运行的进程",
      "parameters": {
        "-Name": "按进程名筛选",
        "-Id": "按进程 ID 筛选",
        "-ComputerName": "指定远程计算机，仅 Windows PowerShell 5.1 支持"
      },
      "switches": [
        "-IncludeUserName",
        "-Module"
      ]
    },
    {
      "id": "ps-stop-process",
      "shell": "powershell",
      "command": "Stop-Process",
      "summary": "结束指定进程",
      "parameters": {
        "-Name": "按进程名指定目标",
        "-Id": "按进程 ID 指定目标",
        "-InputObject": "指定进程对象"
      },
      "switches": [
        "-Force",
        "-PassThru",
        "-Confirm",
        "-WhatIf"
      ],
      "effects": [
        "可能结束目标进程并丢失其未保存工作"
      ]
    },
    {
      "id": "ps-new-item",
      "shell": "powershell",
      "command": "New-Item",
      "summary": "新建指定路径的项目",
      "parameters": {
        "-Path": "指定创建位置",
        "-Name": "指定项目名称",
        "-ItemType": "指定项目类型",
        "-Value": "指定初始内容"
      },
      "switches": [
        "-Force",
        "-WhatIf",
        "-Confirm"
      ],
      "effects": [
        "在目标位置创建项目；已有同名项的结果取决于参数与提供方"
      ]
    },
    {
      "id": "ps-get-item",
      "shell": "powershell",
      "command": "Get-Item",
      "summary": "查看指定路径的属性",
      "parameters": {
        "-Path": "指定目标路径",
        "-LiteralPath": "按原样指定目标路径"
      },
      "switches": [
        "-Force"
      ]
    },
    {
      "id": "ps-invoke-expression",
      "shell": "powershell",
      "command": "Invoke-Expression",
      "summary": "执行输入的 PowerShell 表达式",
      "parameters": {
        "-Command": "指定要执行的字符串"
      },
      "effects": [
        "动态执行字符串中的操作"
      ]
    },
    {
      "id": "ps-interpreter",
      "shell": "powershell",
      "command": "powershell",
      "summary": "启动交互式 PowerShell 子进程",
      "parameters": {
        "-File": "指定脚本文件",
        "-ExecutionPolicy": "设置本次进程策略参数"
      },
      "switches": [
        "-NoProfile",
        "-NonInteractive",
        "-NoLogo"
      ],
      "effects": [
        "启动另一个 PowerShell 进程"
      ]
    },
    {
      "id": "ps-pwsh",
      "shell": "powershell",
      "command": "pwsh",
      "summary": "启动交互式 PowerShell 子进程",
      "parameters": {
        "-File": "指定脚本文件",
        "-ExecutionPolicy": "设置本次进程策略参数"
      },
      "switches": [
        "-NoProfile",
        "-NonInteractive",
        "-NoLogo"
      ],
      "effects": [
        "启动另一个 PowerShell 进程"
      ]
    },
    {
      "id": "ps-get-location",
      "shell": "powershell",
      "command": "Get-Location",
      "summary": "查看当前所在目录",
      "parameters": {
        "-StackName": "指定位置栈"
      },
      "switches": [
        "-Stack"
      ]
    },
    {
      "id": "ps-resolve-path",
      "shell": "powershell",
      "command": "Resolve-Path",
      "summary": "获取指定路径的完整路径",
      "parameters": {
        "-Path": "指定路径",
        "-LiteralPath": "按原样指定路径"
      },
      "switches": [
        "-Relative"
      ]
    },
    {
      "id": "ps-join-path",
      "shell": "powershell",
      "command": "Join-Path",
      "summary": "拼接父目录与子路径",
      "parameters": {
        "-Path": "指定基础路径",
        "-ChildPath": "指定子路径"
      },
      "switches": [
        "-Resolve"
      ]
    },
    {
      "id": "ps-split-path",
      "shell": "powershell",
      "command": "Split-Path",
      "summary": "提取指定路径的组成部分",
      "parameters": {
        "-Path": "指定路径",
        "-LiteralPath": "按原样指定路径"
      },
      "switches": [
        "-Parent",
        "-Leaf",
        "-Qualifier",
        "-NoQualifier",
        "-IsAbsolute",
        "-Resolve"
      ]
    },
    {
      "id": "ps-push-location",
      "shell": "powershell",
      "command": "Push-Location",
      "summary": "保存当前位置并进入指定文件夹",
      "parameters": {
        "-Path": "指定目录",
        "-LiteralPath": "按原样指定路径",
        "-StackName": "指定位置栈"
      },
      "switches": [
        "-PassThru"
      ],
      "effects": [
        "更改当前 PowerShell 会话的位置栈和目录"
      ]
    },
    {
      "id": "ps-pop-location",
      "shell": "powershell",
      "command": "Pop-Location",
      "summary": "返回先前保存的工作目录",
      "parameters": {
        "-StackName": "指定位置栈"
      },
      "switches": [
        "-PassThru"
      ],
      "effects": [
        "从位置栈移除最近保存的位置"
      ]
    },
    {
      "id": "ps-rename-item",
      "shell": "powershell",
      "command": "Rename-Item",
      "summary": "重命名指定路径的项目",
      "parameters": {
        "-Path": "指定目标路径",
        "-LiteralPath": "按原样指定路径",
        "-NewName": "指定新名称"
      },
      "switches": [
        "-Force",
        "-WhatIf",
        "-Confirm",
        "-PassThru"
      ],
      "effects": [
        "更改项目名称"
      ]
    },
    {
      "id": "ps-add-content",
      "shell": "powershell",
      "command": "Add-Content",
      "summary": "向指定文件末尾追加内容",
      "parameters": {
        "-Path": "指定路径",
        "-LiteralPath": "按原样指定路径",
        "-Value": "指定追加内容",
        "-Encoding": "选择文本编码"
      },
      "switches": [
        "-Force",
        "-WhatIf",
        "-Confirm",
        "-PassThru",
        "-NoNewline"
      ],
      "effects": [
        "可能创建文件或追加到已有文件"
      ]
    },
    {
      "id": "ps-clear-content",
      "shell": "powershell",
      "command": "Clear-Content",
      "summary": "清空指定文件的内容",
      "parameters": {
        "-Path": "指定路径",
        "-LiteralPath": "按原样指定路径"
      },
      "switches": [
        "-Force",
        "-WhatIf",
        "-Confirm"
      ],
      "effects": [
        "删除项目的内容"
      ]
    },
    {
      "id": "ps-get-itemproperty",
      "shell": "powershell",
      "command": "Get-ItemProperty",
      "summary": "查看指定项目的属性",
      "parameters": {
        "-Path": "指定路径",
        "-LiteralPath": "按原样指定路径",
        "-Name": "指定属性名"
      }
    },
    {
      "id": "ps-write-output",
      "shell": "powershell",
      "command": "Write-Output",
      "summary": "输出输入对象",
      "parameters": {
        "-InputObject": "指定输出对象"
      },
      "switches": [
        "-NoEnumerate"
      ]
    },
    {
      "id": "ps-write-host",
      "shell": "powershell",
      "command": "Write-Host",
      "summary": "显示输入文本",
      "parameters": {
        "-Object": "指定文本对象",
        "-Separator": "指定分隔符",
        "-ForegroundColor": "指定前景色",
        "-BackgroundColor": "指定背景色"
      },
      "switches": [
        "-NoNewline"
      ]
    },
    {
      "id": "ps-write-warning",
      "shell": "powershell",
      "command": "Write-Warning",
      "summary": "输出警告消息",
      "parameters": {
        "-Message": "指定警告消息"
      }
    },
    {
      "id": "ps-get-filehash",
      "shell": "powershell",
      "command": "Get-FileHash",
      "summary": "计算指定文件的校验值",
      "parameters": {
        "-Path": "指定路径",
        "-LiteralPath": "按原样指定路径",
        "-Algorithm": "选择哈希算法"
      }
    },
    {
      "id": "ps-compare-object",
      "shell": "powershell",
      "command": "Compare-Object",
      "summary": "比较参考对象与待比较对象",
      "parameters": {
        "-ReferenceObject": "指定参考对象",
        "-DifferenceObject": "指定待比较对象",
        "-Property": "指定比较属性"
      },
      "switches": [
        "-IncludeEqual",
        "-ExcludeDifferent",
        "-CaseSensitive"
      ]
    },
    {
      "id": "ps-select-object",
      "shell": "powershell",
      "command": "Select-Object",
      "summary": "选择输入对象或属性",
      "parameters": {
        "-Index": "按从零开始的索引选取项目",
        "-First": "选取开头对象数量",
        "-Last": "选取末尾对象数量",
        "-Skip": "指定跳过数量",
        "-Property": "选取属性",
        "-ExpandProperty": "展开指定属性"
      },
      "switches": [
        "-Unique"
      ]
    },
    {
      "id": "ps-where-object",
      "shell": "powershell",
      "command": "Where-Object",
      "summary": "筛选满足条件的输入对象",
      "parameters": {
        "-FilterScript": "指定过滤脚本块",
        "-Property": "指定比较属性",
        "-Value": "指定比较值"
      },
      "switches": [
        "-EQ",
        "-NE",
        "-GT",
        "-GE",
        "-LT",
        "-LE",
        "-Like",
        "-Match"
      ]
    },
    {
      "id": "ps-foreach-object",
      "shell": "powershell",
      "command": "ForEach-Object",
      "summary": "逐个处理输入对象",
      "parameters": {
        "-Process": "指定逐项处理脚本块",
        "-MemberName": "指定属性或方法"
      }
    },
    {
      "id": "ps-sort-object",
      "shell": "powershell",
      "command": "Sort-Object",
      "summary": "排序输入对象",
      "parameters": {
        "-Property": "指定排序属性"
      },
      "switches": [
        "-Descending",
        "-Unique",
        "-CaseSensitive"
      ]
    },
    {
      "id": "ps-group-object",
      "shell": "powershell",
      "command": "Group-Object",
      "summary": "按属性对输入对象分组",
      "parameters": {
        "-Property": "指定分组属性"
      },
      "switches": [
        "-NoElement",
        "-AsHashTable",
        "-AsString",
        "-CaseSensitive"
      ]
    },
    {
      "id": "ps-measure-object",
      "shell": "powershell",
      "command": "Measure-Object",
      "summary": "统计输入对象的数量或属性值",
      "parameters": {
        "-Property": "指定统计属性"
      },
      "switches": [
        "-Sum",
        "-Average",
        "-Minimum",
        "-Maximum",
        "-Line",
        "-Word",
        "-Character"
      ]
    },
    {
      "id": "ps-get-member",
      "shell": "powershell",
      "command": "Get-Member",
      "summary": "查看输入对象的类型与成员",
      "parameters": {
        "-Name": "筛选成员名",
        "-MemberType": "筛选成员类型"
      },
      "switches": [
        "-Force",
        "-Static"
      ]
    },
    {
      "id": "ps-format-table",
      "shell": "powershell",
      "command": "Format-Table",
      "summary": "将输入对象显示为表格",
      "parameters": {
        "-Property": "指定显示属性",
        "-GroupBy": "指定分组属性"
      },
      "switches": [
        "-AutoSize",
        "-Wrap",
        "-HideTableHeaders"
      ]
    },
    {
      "id": "ps-format-list",
      "shell": "powershell",
      "command": "Format-List",
      "summary": "将输入对象显示为属性列表",
      "parameters": {
        "-Property": "指定显示属性",
        "-GroupBy": "指定分组属性"
      },
      "switches": [
        "-Force"
      ]
    },
    {
      "id": "ps-tee-object",
      "shell": "powershell",
      "command": "Tee-Object",
      "summary": "输出输入对象，同时保存一份结果",
      "parameters": {
        "-FilePath": "指定目标文件",
        "-LiteralPath": "按原样指定文件",
        "-Variable": "指定目标变量"
      },
      "switches": [
        "-Append"
      ],
      "effects": [
        "写入文件或变量，默认覆盖目标文件"
      ]
    },
    {
      "id": "ps-out-string",
      "shell": "powershell",
      "command": "Out-String",
      "summary": "将显示结果转换为文本",
      "parameters": {
        "-Width": "设置输出行宽"
      },
      "switches": [
        "-Stream"
      ]
    },
    {
      "id": "ps-convertfrom-json",
      "shell": "powershell",
      "command": "ConvertFrom-Json",
      "summary": "解析输入的 JSON 文本",
      "parameters": {
        "-InputObject": "指定 JSON 文本"
      }
    },
    {
      "id": "ps-convertto-json",
      "shell": "powershell",
      "command": "ConvertTo-Json",
      "summary": "将输入对象转换为 JSON 文本",
      "parameters": {
        "-InputObject": "指定输入对象",
        "-Depth": "指定序列化深度"
      },
      "switches": [
        "-Compress"
      ]
    },
    {
      "id": "ps-import-csv",
      "shell": "powershell",
      "command": "Import-Csv",
      "summary": "读取指定 CSV 表格的各行",
      "parameters": {
        "-Path": "指定路径",
        "-LiteralPath": "按原样指定路径",
        "-Delimiter": "指定分隔符",
        "-Header": "指定列名",
        "-Encoding": "选择文本编码"
      },
      "switches": [
        "-UseCulture"
      ]
    },
    {
      "id": "ps-export-csv",
      "shell": "powershell",
      "command": "Export-Csv",
      "summary": "将输入对象写入 CSV 表格",
      "parameters": {
        "-Path": "指定路径",
        "-LiteralPath": "按原样指定路径",
        "-Delimiter": "指定分隔符",
        "-Encoding": "选择文本编码"
      },
      "switches": [
        "-Append",
        "-NoClobber",
        "-NoTypeInformation",
        "-Force",
        "-UseCulture",
        "-WhatIf"
      ],
      "effects": [
        "写入或覆盖 CSV 文件"
      ]
    },
    {
      "id": "ps-get-help",
      "shell": "powershell",
      "command": "Get-Help",
      "summary": "查看命令或主题的帮助",
      "parameters": {
        "-Name": "指定命令或主题"
      },
      "switches": [
        "-Examples",
        "-Detailed",
        "-Full",
        "-Online"
      ],
      "effects": [
        "使用 -Online 时可能打开浏览器"
      ]
    },
    {
      "id": "ps-get-alias",
      "shell": "powershell",
      "command": "Get-Alias",
      "summary": "查看 PowerShell 命令别名",
      "parameters": {
        "-Name": "指定别名",
        "-Definition": "按目标命令筛选"
      }
    },
    {
      "id": "ps-get-variable",
      "shell": "powershell",
      "command": "Get-Variable",
      "summary": "查看 PowerShell 变量及其值",
      "parameters": {
        "-Name": "指定变量名",
        "-Scope": "指定作用域"
      },
      "switches": [
        "-ValueOnly"
      ]
    },
    {
      "id": "ps-set-variable",
      "shell": "powershell",
      "command": "Set-Variable",
      "summary": "设置 PowerShell 变量的值",
      "parameters": {
        "-Name": "指定变量名",
        "-Value": "指定变量值",
        "-Scope": "指定作用域"
      },
      "switches": [
        "-Force",
        "-PassThru",
        "-WhatIf"
      ],
      "effects": [
        "更改指定作用域的变量"
      ]
    },
    {
      "id": "ps-get-date",
      "shell": "powershell",
      "command": "Get-Date",
      "summary": "查看当前日期时间",
      "parameters": {
        "-Date": "指定日期时间",
        "-Format": "指定格式",
        "-UFormat": "指定 Unix 风格格式"
      }
    },
    {
      "id": "ps-get-module",
      "shell": "powershell",
      "command": "Get-Module",
      "summary": "查看 PowerShell 模块",
      "parameters": {
        "-Name": "指定模块名"
      },
      "switches": [
        "-ListAvailable",
        "-All"
      ]
    },
    {
      "id": "ps-import-module",
      "shell": "powershell",
      "command": "Import-Module",
      "summary": "导入指定 PowerShell 模块",
      "parameters": {
        "-Name": "指定模块名或路径",
        "-RequiredVersion": "指定模块版本"
      },
      "switches": [
        "-Force",
        "-Global",
        "-PassThru"
      ],
      "effects": [
        "可能运行模块初始化代码"
      ]
    },
    {
      "id": "ps-start-process",
      "shell": "powershell",
      "command": "Start-Process",
      "summary": "启动指定程序",
      "parameters": {
        "-FilePath": "指定程序或文件",
        "-ArgumentList": "指定参数列表",
        "-WorkingDirectory": "指定工作目录",
        "-Verb": "指定启动操作"
      },
      "switches": [
        "-Wait",
        "-PassThru",
        "-NoNewWindow"
      ],
      "effects": [
        "可能启动程序或打开文件"
      ]
    },
    {
      "id": "ps-wait-process",
      "shell": "powershell",
      "command": "Wait-Process",
      "summary": "等待指定进程退出",
      "parameters": {
        "-Name": "指定进程名",
        "-Id": "指定进程 ID",
        "-Timeout": "指定等待秒数"
      }
    },
    {
      "id": "ps-start-sleep",
      "shell": "powershell",
      "command": "Start-Sleep",
      "summary": "等待指定时长",
      "parameters": {
        "-Seconds": "指定秒数",
        "-Milliseconds": "指定毫秒数"
      }
    },
    {
      "id": "ps-get-service",
      "shell": "powershell",
      "command": "Get-Service",
      "summary": "查看 Windows 服务的状态",
      "parameters": {
        "-Name": "指定服务名",
        "-DisplayName": "指定显示名称"
      },
      "switches": [
        "-DependentServices",
        "-RequiredServices"
      ]
    },
    {
      "id": "ps-test-connection",
      "shell": "powershell",
      "command": "Test-Connection",
      "summary": "检查指定目标的网络连通性",
      "parameters": {
        "-Count": "指定探测次数",
        "-TargetName": "指定TargetName选项的值"
      },
      "switches": [
        "-Quiet"
      ],
      "effects": [
        "通常发送 ICMP 回显请求"
      ]
    },
    {
      "id": "ps-invoke-webrequest",
      "shell": "powershell",
      "command": "Invoke-WebRequest",
      "summary": "请求指定网页或下载响应",
      "parameters": {
        "-Uri": "指定请求地址",
        "-Method": "指定 HTTP 方法",
        "-OutFile": "指定输出文件",
        "-ContentType": "指定内容类型"
      },
      "switches": [
        "-UseBasicParsing",
        "-PassThru"
      ],
      "effects": [
        "访问指定服务，使用 -OutFile 时可能写入文件"
      ]
    },
    {
      "id": "ps-invoke-restmethod",
      "shell": "powershell",
      "command": "Invoke-RestMethod",
      "summary": "请求指定接口并解析响应",
      "parameters": {
        "-Uri": "指定请求地址",
        "-Method": "指定 HTTP 方法",
        "-OutFile": "指定输出文件",
        "-ContentType": "指定内容类型"
      },
      "switches": [
        "-UseBasicParsing"
      ],
      "effects": [
        "访问指定服务，使用 -OutFile 时可能写入文件"
      ]
    },
    {
      "id": "windows-ping",
      "shell": "powershell",
      "command": "ping",
      "summary": "发送 ICMP 回显请求以检查连通性",
      "parameters": {
        "-n": "指定请求次数",
        "-w": "指定等待回复的毫秒数"
      },
      "switches": [
        "-t",
        "-4",
        "-6"
      ],
      "effects": [
        "向目标发送网络探测请求"
      ],
      "examples": [
        "ping -n 2 127.0.0.1"
      ]
    },
    {
      "id": "git-status",
      "shell": "any",
      "command": "git",
      "subcommand": "status",
      "summary": "查看当前项目的文件改动状态",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--short",
        "--branch",
        "--porcelain",
        "-s",
        "-b",
        "-sb",
        "-bs"
      ],
      "examples": [
        "git status -sb"
      ]
    },
    {
      "id": "git-diff",
      "shell": "any",
      "command": "git",
      "subcommand": "diff",
      "summary": "查看尚未暂存的修改",
      "parameters": {
        "-C": "指定工作目录",
        "-c": "指定配置或输出格式",
        "--git-dir": "指定 Git 数据目录",
        "--work-tree": "指定 Git 工作树目录"
      },
      "switches": [
        "--staged",
        "--stat",
        "--name-only",
        "--check",
        "--cached",
        "--no-index"
      ],
      "examples": [
        "git diff --cached"
      ]
    },
    {
      "id": "git-log",
      "shell": "any",
      "command": "git",
      "subcommand": "log",
      "summary": "查看 Git 提交历史",
      "parameters": {
        "-n": "指定数量上限",
        "--max-count": "限制提交记录条数",
        "-C": "指定工作目录",
        "-c": "指定配置或输出格式",
        "--git-dir": "指定 Git 数据目录",
        "--work-tree": "指定 Git 工作树目录"
      },
      "switches": [
        "--oneline",
        "--graph",
        "--decorate",
        "--all"
      ]
    },
    {
      "id": "git-add",
      "shell": "any",
      "command": "git",
      "subcommand": "add",
      "summary": "将指定文件的修改加入 Git 暂存区",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-A",
        "-u",
        "-n",
        "--all",
        "--update",
        "-N",
        "--intent-to-add",
        "--dry-run"
      ],
      "effects": [
        "更新 Git 暂存区"
      ]
    },
    {
      "id": "git-commit",
      "shell": "any",
      "command": "git",
      "subcommand": "commit",
      "summary": "新建 Git 本地提交",
      "parameters": {
        "-m": "指定提交说明",
        "--message": "指定提交说明",
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--dry-run",
        "--amend",
        "--no-edit",
        "--no-verify",
        "--allow-empty"
      ],
      "effects": [
        "更新本地提交历史"
      ]
    },
    {
      "id": "git-push",
      "shell": "any",
      "command": "git",
      "subcommand": "push",
      "summary": "向远端推送引用",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-n",
        "--force",
        "--mirror",
        "-u", "--set-upstream", "--atomic", "--all", "--branches", "--follow-tags", "--prune",
        "--force-with-lease",
        "--tags",
        "--dry-run",
        "--delete",
        "-d",
        "-f"
      ],
      "effects": [
        "可能通过网络更改远端仓库内容"
      ]
    },
    {
      "id": "git-pull",
      "shell": "any",
      "command": "git",
      "subcommand": "pull",
      "summary": "从默认远端获取并整合提交",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--rebase",
        "--ff-only",
        "--no-commit",
        "--dry-run"
      ],
      "effects": [
        "可能访问网络并更改本地分支与工作区"
      ]
    },
    {
      "id": "git-checkout",
      "shell": "any",
      "command": "git",
      "subcommand": "checkout",
      "summary": "切换 Git 分支或恢复指定路径",
      "parameters": {
        "-b": "创建并切换到新分支",
        "-B": "创建或重置分支后切换",
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-f",
        "--force",
        "--detach"
      ],
      "effects": [
        "可能更改当前分支或工作区文件"
      ]
    },
    {
      "id": "git-version",
      "shell": "any",
      "command": "git",
      "subcommand": "--version",
      "summary": "查看 Git 版本",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      }
    },
    {
      "id": "git-rev-parse-show-toplevel",
      "shell": "any",
      "command": "git",
      "subcommand": "rev-parse --show-toplevel",
      "summary": "查看 Git 工作树根目录",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      }
    },
    {
      "id": "git-ls-files",
      "shell": "any",
      "command": "git",
      "subcommand": "ls-files",
      "summary": "列出 Git 跟踪的文件",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--cached",
        "--others",
        "--exclude-standard",
        "--modified"
      ]
    },
    {
      "id": "git-check-ignore",
      "shell": "any",
      "command": "git",
      "subcommand": "check-ignore",
      "summary": "检查指定路径是否被 Git 忽略",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-v",
        "--verbose",
        "-q",
        "--quiet",
        "--no-index"
      ]
    },
    {
      "id": "git-grep",
      "shell": "any",
      "command": "git",
      "subcommand": "grep",
      "summary": "在 Git 跟踪文件中搜索文本",
      "parameters": {
        "-e": "指定e选项的值",
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-n",
        "--line-number",
        "-i",
        "--ignore-case",
        "-F",
        "--fixed-strings",
        "--cached"
      ]
    },
    {
      "id": "git-show",
      "shell": "any",
      "command": "git",
      "subcommand": "show",
      "summary": "查看 Git 对象的内容",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--stat",
        "--name-only"
      ]
    },
    {
      "id": "git-blame",
      "shell": "any",
      "command": "git",
      "subcommand": "blame",
      "summary": "查看指定文件每一行的最后修改提交",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-w",
        "--line-porcelain"
      ]
    },
    {
      "id": "git-reflog",
      "shell": "any",
      "command": "git",
      "subcommand": "reflog",
      "summary": "查看 Git 引用更新记录",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      }
    },
    {
      "id": "git-merge-base",
      "shell": "any",
      "command": "git",
      "subcommand": "merge-base",
      "summary": "查找指定提交的共同祖先",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--all",
        "--is-ancestor"
      ]
    },
    {
      "id": "git-describe",
      "shell": "any",
      "command": "git",
      "subcommand": "describe",
      "summary": "用附近的引用描述 Git 提交",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--tags",
        "--always",
        "--dirty"
      ]
    },
    {
      "id": "git-init",
      "shell": "any",
      "command": "git",
      "subcommand": "init",
      "summary": "初始化当前目录的 Git 仓库",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--bare",
        "--quiet"
      ],
      "effects": [
        "创建或重新初始化仓库元数据"
      ]
    },
    {
      "id": "git-clone",
      "shell": "any",
      "command": "git",
      "subcommand": "clone",
      "summary": "克隆指定 Git 仓库",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--bare",
        "--mirror",
        "--recursive",
        "--recurse-submodules"
      ],
      "effects": [
        "可能联网并创建本地仓库"
      ]
    },
    {
      "id": "git-remote-v",
      "shell": "any",
      "command": "git",
      "subcommand": "remote -v",
      "summary": "查看 Git 远端名称与地址",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      }
    },
    {
      "id": "git-fetch",
      "shell": "any",
      "command": "git",
      "subcommand": "fetch",
      "summary": "从默认远端获取分支和提交信息",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-n",
        "--all",
        "--prune",
        "--tags",
        "--dry-run"
      ],
      "effects": [
        "可能访问网络并更新本地远端跟踪引用"
      ]
    },
    {
      "id": "git-config",
      "shell": "any",
      "command": "git",
      "subcommand": "config",
      "summary": "查看或设置指定 Git 配置",
      "parameters": {
        "--file": "配置文件", "-f": "配置文件", "--default": "缺省值", "--type": "值类型",
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--list",
        "-l",
        "--get",
        "--global",
        "--local",
        "--system",
        "--unset", "--unset-all", "--add", "--replace-all", "--edit", "-e",
        "--rename-section", "--remove-section", "--get-all", "--get-regexp", "--get-urlmatch",
        "--bool", "--int", "--path", "--worktree"
      ],
      "effects": [
        "写入模式会更改配置"
      ]
    },
    {
      "id": "git-branch",
      "shell": "any",
      "command": "git",
      "subcommand": "branch",
      "summary": "查看本地 Git 分支",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--show-current",
        "--list",
        "-a",
        "--all",
        "-r",
        "--remotes",
        "-d",
        "-D",
        "--delete",
        "-m",
        "-M"
      ],
      "effects": [
        "创建、移动或删除模式会修改分支引用"
      ]
    },
    {
      "id": "git-switch",
      "shell": "any",
      "command": "git",
      "subcommand": "switch",
      "summary": "切换到指定 Git 分支",
      "parameters": {
        "-c": "新建分支并切换",
        "--create": "新建分支并切换",
        "-C": "新建或重置分支并切换",
        "--force-create": "新建或重置分支并切换",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--detach",
        "--discard-changes"
      ],
      "effects": [
        "可能更改工作区，丢弃选项可能覆盖未提交修改"
      ]
    },
    {
      "id": "git-merge",
      "shell": "any",
      "command": "git",
      "subcommand": "merge",
      "summary": "合并指定 Git 分支或提交",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--ff-only",
        "--no-commit",
        "--abort"
      ],
      "effects": [
        "可能更新分支、暂存区和工作区"
      ]
    },
    {
      "id": "git-rebase",
      "shell": "any",
      "command": "git",
      "subcommand": "rebase",
      "summary": "将当前提交变基到指定基点",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--continue",
        "--abort",
        "--skip",
        "--interactive"
      ],
      "effects": [
        "可能重写本地提交并更改工作区"
      ]
    },
    {
      "id": "git-cherry-pick",
      "shell": "any",
      "command": "git",
      "subcommand": "cherry-pick",
      "summary": "应用指定提交的改动",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-n",
        "--skip",
        "--no-commit",
        "--continue",
        "--abort"
      ],
      "effects": [
        "可能更新暂存区、工作区及提交历史"
      ]
    },
    {
      "id": "git-revert",
      "shell": "any",
      "command": "git",
      "subcommand": "revert",
      "summary": "创建反转指定改动的提交",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-n",
        "--skip",
        "--no-commit",
        "--continue",
        "--abort"
      ],
      "effects": [
        "可能更新暂存区、工作区及提交历史"
      ]
    },
    {
      "id": "git-tag",
      "shell": "any",
      "command": "git",
      "subcommand": "tag",
      "summary": "查看或创建 Git 标签",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--list",
        "-l",
        "--delete",
        "-d",
        "-f",
        "--force"
      ],
      "effects": [
        "创建或删除模式会更改标签引用"
      ]
    },
    {
      "id": "git-restore",
      "shell": "any",
      "command": "git",
      "subcommand": "restore",
      "summary": "恢复指定路径的工作区内容",
      "parameters": {
        "-s": "指定恢复来源",
        "--source": "指定恢复来源",
        "-C": "指定工作目录",
        "-c": "指定配置或输出格式",
        "--git-dir": "指定 Git 数据目录",
        "--work-tree": "指定 Git 工作树目录"
      },
      "switches": [
        "-p",
        "-W",
        "-S",
        "--staged",
        "--worktree",
        "--patch"
      ],
      "effects": [
        "可能覆盖工作区内容或暂存内容"
      ]
    },
    {
      "id": "git-reset",
      "shell": "any",
      "command": "git",
      "subcommand": "reset",
      "summary": "重置指定 Git 提交位置或暂存区",
      "parameters": {
        "-C": "指定工作目录",
        "-c": "指定配置或输出格式",
        "--git-dir": "指定 Git 数据目录",
        "--work-tree": "指定 Git 工作树目录"
      },
      "switches": [
        "--soft",
        "--mixed",
        "--hard"
      ],
      "effects": [
        "硬重置可能丢弃已跟踪文件的本地改动"
      ]
    },
    {
      "id": "git-clean",
      "shell": "any",
      "command": "git",
      "subcommand": "clean",
      "summary": "清理 Git 未跟踪文件",
      "parameters": {
        "--exclude": "排除匹配模式",
        "-e": "排除匹配模式",
        "-C": "指定工作目录",
        "-c": "指定配置或输出格式",
        "--git-dir": "指定 Git 数据目录",
        "--work-tree": "指定 Git 工作树目录"
      },
      "switches": [
        "-n",
        "--dry-run",
        "-f",
        "--force",
        "-d",
        "-x",
        "-X"
      ],
      "effects": [
        "删除模式可能移除未跟踪文件"
      ]
    },
    {
      "id": "git-rm",
      "shell": "any",
      "command": "git",
      "subcommand": "rm",
      "summary": "从 Git 暂存区与工作区移除指定文件",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-n",
        "--dry-run",
        "--cached",
        "-f",
        "--force",
        "-r"
      ],
      "effects": [
        "通常从暂存区和工作树移除文件，使用 --cached 时仅处理暂存区"
      ]
    },
    {
      "id": "git-mv",
      "shell": "any",
      "command": "git",
      "subcommand": "mv",
      "summary": "移动或重命名 Git 跟踪路径",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-n",
        "--dry-run",
        "-f",
        "--force"
      ],
      "effects": [
        "可能移动工作区文件并更新暂存区"
      ]
    },
    {
      "id": "git-stash-list",
      "shell": "any",
      "command": "git",
      "subcommand": "stash list",
      "summary": "查看已保存的 Git 工作进度",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      }
    },
    {
      "id": "git-stash-show",
      "shell": "any",
      "command": "git",
      "subcommand": "stash show",
      "summary": "查看已保存工作进度的修改",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--stat",
        "-p",
        "--patch"
      ]
    },
    {
      "id": "git-stash-push",
      "shell": "any",
      "command": "git",
      "subcommand": "stash push",
      "summary": "保存当前 Git 工作进度",
      "parameters": {
        "-m": "指定m选项的值",
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-u",
        "--include-untracked",
        "-a",
        "--all",
        "--keep-index"
      ],
      "effects": [
        "保存工作进度后可能回退工作区及暂存区"
      ]
    },
    {
      "id": "git-stash-pop",
      "shell": "any",
      "command": "git",
      "subcommand": "stash pop",
      "summary": "恢复已保存工作进度，成功后移除该记录",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--index"
      ],
      "effects": [
        "可能更新工作区和暂存区，应用成功后移除该条目"
      ]
    },
    {
      "id": "git-worktree-list",
      "shell": "any",
      "command": "git",
      "subcommand": "worktree list",
      "summary": "查看 Git 工作树及其分支",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--porcelain",
        "-v",
        "--verbose"
      ]
    },
    {
      "id": "git-worktree-add",
      "shell": "any",
      "command": "git",
      "subcommand": "worktree add",
      "summary": "新建指定路径的 Git 工作树",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--detach",
        "--force"
      ],
      "effects": [
        "创建关联工作树，选项可能创建分支"
      ]
    },
    {
      "id": "git-worktree-remove",
      "shell": "any",
      "command": "git",
      "subcommand": "worktree remove",
      "summary": "移除指定 Git 工作树",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-f",
        "--force"
      ],
      "effects": [
        "删除关联工作树，强制模式可能删除未提交内容"
      ]
    },
    {
      "id": "git-ls-remote",
      "shell": "any",
      "command": "git",
      "subcommand": "ls-remote",
      "summary": "查看远端 Git 分支与标签引用",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--heads",
        "--tags",
        "--refs"
      ],
      "effects": [
        "可能访问远端仓库"
      ]
    },
    {
      "id": "git-show-ref",
      "shell": "any",
      "command": "git",
      "subcommand": "show-ref",
      "summary": "查看或验证本地 Git 引用",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--head",
        "--verify",
        "--quiet"
      ]
    },
    {
      "id": "git-ls-tree",
      "shell": "any",
      "command": "git",
      "subcommand": "ls-tree",
      "summary": "列出指定 Git 树对象的条目",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-r",
        "--name-only",
        "--full-tree"
      ]
    },
    {
      "id": "git-submodule-status",
      "shell": "any",
      "command": "git",
      "subcommand": "submodule status",
      "summary": "查看 Git 子模块的提交与状态",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--cached",
        "--recursive"
      ]
    },
    {
      "id": "git-apply",
      "shell": "any",
      "command": "git",
      "subcommand": "apply",
      "summary": "应用指定 Git 补丁",
      "parameters": {
        "-C": "指定C选项的值",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--apply",
        "--summary",
        "--numstat",
        "--stat",
        "--check",
        "--index",
        "--cached",
        "--reverse",
        "-R"
      ],
      "effects": [
        "可能更改工作区或暂存区"
      ],
      "examples": [
        "git apply --check example.patch"
      ]
    },
    {
      "id": "bash-cd",
      "shell": "bash",
      "command": "cd",
      "summary": "进入指定文件夹",
      "switches": [
        "-L",
        "-P"
      ],
      "effects": [
        "更改当前 Bash 会话的目录"
      ]
    },
    {
      "id": "bash-pwd",
      "shell": "bash",
      "command": "pwd",
      "summary": "查看当前所在目录",
      "switches": [
        "-L",
        "-P"
      ]
    },
    {
      "id": "bash-printf",
      "shell": "bash",
      "command": "printf",
      "summary": "输出格式化文本",
      "parameters": {
        "-v": "指定保存输出的变量"
      },
      "effects": [
        "使用 -v 时写入变量"
      ]
    },
    {
      "id": "bash-echo",
      "shell": "bash",
      "command": "echo",
      "summary": "输出指定文本",
      "switches": [
        "-n",
        "-e",
        "-E"
      ]
    },
    {
      "id": "bash-exit",
      "shell": "bash",
      "command": "exit",
      "summary": "退出当前 Bash 进程"
    },
    {
      "id": "bash-export",
      "shell": "bash",
      "command": "export",
      "summary": "设置并导出环境变量",
      "switches": [
        "-n",
        "-p",
        "-f"
      ]
    },
    {
      "id": "bash-test",
      "shell": "bash",
      "command": "test",
      "summary": "检查指定条件是否成立",
      "switches": [
        "-e",
        "-f",
        "-d",
        "-s",
        "-r",
        "-w",
        "-x",
        "-z",
        "-n"
      ]
    },
    {
      "id": "bash-command-v",
      "shell": "bash",
      "command": "command",
      "subcommand": "-v",
      "summary": "查找命令的实际调用位置"
    },
    {
      "id": "bash-ls",
      "shell": "bash",
      "command": "ls",
      "summary": "查看文件夹中的项目",
      "switches": [
        "-a",
        "--all",
        "-l",
        "-h",
        "--human-readable"
      ]
    },
    {
      "id": "bash-cat",
      "shell": "bash",
      "command": "cat",
      "summary": "读取文件或标准输入",
      "switches": [
        "-n",
        "--number",
        "-b",
        "--number-nonblank"
      ]
    },
    {
      "id": "bash-head",
      "shell": "bash",
      "command": "head",
      "summary": "读取输入的前 10 行",
      "parameters": {
        "-n": "指定行数",
        "--lines": "指定行数",
        "-c": "指定字节数",
        "--bytes": "指定字节数"
      },
      "switches": [
        "-q",
        "--quiet",
        "-v",
        "--verbose"
      ]
    },
    {
      "id": "bash-tail",
      "shell": "bash",
      "command": "tail",
      "summary": "读取输入的最后 10 行",
      "parameters": {
        "-n": "指定行数",
        "--lines": "指定行数",
        "-c": "指定字节数",
        "--bytes": "指定字节数"
      },
      "switches": [
        "-f",
        "--follow",
        "-F"
      ]
    },
    {
      "id": "bash-find",
      "shell": "bash",
      "command": "find",
      "summary": "在指定目录及子目录中查找路径",
      "parameters": {
        "-maxdepth": "指定maxdepth选项的值",
        "-type": "指定type条件",
        "-name": "指定name条件",
        "-iname": "指定iname条件",
        "-path": "指定path条件",
        "-mindepth": "指定mindepth条件"
      },
      "switches": [
        "-empty",
        "-delete"
      ],
      "effects": [
        "使用动作表达式时可能执行命令或删除文件"
      ]
    },
    {
      "id": "bash-grep",
      "shell": "bash",
      "command": "grep",
      "summary": "在输入文本中搜索匹配行",
      "parameters": {
        "-e": "指定搜索或编辑表达式",
        "--regexp": "指定搜索表达式",
        "-f": "从文件读取搜索模式",
        "--file": "从文件读取搜索模式"
      },
      "switches": [
        "-q",
        "-c",
        "-n",
        "--line-number",
        "-i",
        "--ignore-case",
        "-F",
        "--fixed-strings",
        "-r",
        "--recursive",
        "-v",
        "--invert-match",
        "-l",
        "--files-with-matches",
        "-R"
      ]
    },
    {
      "id": "bash-sed",
      "shell": "bash",
      "command": "sed",
      "summary": "按编辑指令处理输入文本",
      "parameters": {
        "-e": "添加编辑指令",
        "-f": "从文件读取编辑指令"
      },
      "switches": [
        "-n",
        "--quiet",
        "-E",
        "-i",
        "--in-place"
      ]
    },
    {
      "id": "bash-awk",
      "shell": "bash",
      "command": "awk",
      "summary": "按字段规则处理输入文本",
      "parameters": {
        "-F": "指定字段分隔符"
      },
      "effects": [
        "执行指定的 awk 程序"
      ]
    },
    {
      "id": "bash-wc",
      "shell": "bash",
      "command": "wc",
      "summary": "统计输入的行数、单词数与字节数",
      "switches": [
        "-l",
        "--lines",
        "-w",
        "--words",
        "-c",
        "--bytes",
        "-m",
        "--chars"
      ]
    },
    {
      "id": "bash-sort",
      "shell": "bash",
      "command": "sort",
      "summary": "排序输入文本行",
      "parameters": {
        "-o": "指定输出文件",
        "--output": "指定输出文件"
      },
      "switches": [
        "-n",
        "--numeric-sort",
        "-r",
        "--reverse",
        "-u",
        "--unique"
      ],
      "effects": [
        "使用输出文件选项时写入指定文件"
      ]
    },
    {
      "id": "bash-uniq",
      "shell": "bash",
      "command": "uniq",
      "summary": "合并相邻重复文本行",
      "switches": [
        "-c",
        "--count",
        "-d",
        "--repeated",
        "-u",
        "--unique"
      ]
    },
    {
      "id": "bash-cut",
      "shell": "bash",
      "command": "cut",
      "summary": "提取输入的指定字段或位置",
      "parameters": {
        "-d": "指定分隔符或请求数据",
        "--delimiter": "指定字段分隔符",
        "-f": "指定要提取的字段",
        "--fields": "指定要提取的字段"
      },
      "switches": [
        "-s",
        "--only-delimited"
      ]
    },
    {
      "id": "bash-tr",
      "shell": "bash",
      "command": "tr",
      "summary": "转换或删除输入字符",
      "switches": [
        "-d",
        "--delete",
        "-s",
        "--squeeze-repeats"
      ]
    },
    {
      "id": "bash-tee",
      "shell": "bash",
      "command": "tee",
      "summary": "输出输入文本，同时写入指定文件",
      "switches": [
        "-a",
        "--append"
      ],
      "effects": [
        "写入或追加到文件"
      ]
    },
    {
      "id": "bash-diff",
      "shell": "bash",
      "command": "diff",
      "summary": "比较两个输入的内容",
      "switches": [
        "-u",
        "-q",
        "--brief",
        "-r",
        "--recursive"
      ]
    },
    {
      "id": "bash-mkdir",
      "shell": "bash",
      "command": "mkdir",
      "summary": "新建指定文件夹",
      "switches": [
        "-p",
        "--parents",
        "-v",
        "--verbose"
      ],
      "effects": [
        "创建指定目录"
      ]
    },
    {
      "id": "bash-touch",
      "shell": "bash",
      "command": "touch",
      "summary": "更新指定文件的时间戳，文件不存在时新建",
      "switches": [
        "-a",
        "-m",
        "-c",
        "--no-create"
      ],
      "effects": [
        "默认创建不存在的文件"
      ]
    },
    {
      "id": "bash-cp",
      "shell": "bash",
      "command": "cp",
      "summary": "复制指定文件或目录",
      "switches": [
        "-r",
        "-R",
        "--recursive",
        "-a",
        "--archive",
        "-n",
        "--no-clobber",
        "-i",
        "--interactive"
      ],
      "effects": [
        "可能覆盖已有文件"
      ]
    },
    {
      "id": "bash-mv",
      "shell": "bash",
      "command": "mv",
      "summary": "移动或重命名指定路径",
      "switches": [
        "-f",
        "--force",
        "-i",
        "--interactive",
        "-n",
        "--no-clobber"
      ],
      "effects": [
        "可能覆盖已有文件"
      ]
    },
    {
      "id": "bash-rm",
      "shell": "bash",
      "command": "rm",
      "summary": "删除指定文件或目录",
      "switches": [
        "-r",
        "-R",
        "--recursive",
        "-f",
        "--force",
        "-i",
        "--interactive"
      ],
      "effects": [
        "删除指定文件或目录"
      ]
    },
    {
      "id": "bash-xargs",
      "shell": "bash",
      "command": "xargs",
      "summary": "用输入构建参数并运行指定命令",
      "parameters": {
        "-n": "指定数量上限",
        "--max-args": "限制每次调用的参数个数"
      },
      "switches": [
        "-0",
        "--null",
        "-r",
        "--no-run-if-empty",
        "-t",
        "--verbose"
      ],
      "effects": [
        "可能多次调用指定命令"
      ]
    },
    {
      "id": "bash-basename",
      "shell": "bash",
      "command": "basename",
      "summary": "提取路径末尾的名称",
      "switches": [
        "-a",
        "--multiple"
      ]
    },
    {
      "id": "bash-dirname",
      "shell": "bash",
      "command": "dirname",
      "summary": "提取路径的父目录",
      "switches": [
        "-z",
        "--zero"
      ]
    },
    {
      "id": "bash-realpath",
      "shell": "bash",
      "command": "realpath",
      "summary": "获取指定路径的完整路径",
      "switches": [
        "-e",
        "--canonicalize-existing",
        "-m",
        "--canonicalize-missing"
      ]
    },
    {
      "id": "bash-readlink",
      "shell": "bash",
      "command": "readlink",
      "summary": "读取符号链接的目标路径",
      "switches": [
        "-f",
        "--canonicalize",
        "-e",
        "--canonicalize-existing"
      ]
    },
    {
      "id": "bash-mktemp",
      "shell": "bash",
      "command": "mktemp",
      "summary": "新建临时文件",
      "parameters": {
        "-p": "指定p选项的值",
        "--tmpdir": "指定tmpdir选项的值"
      },
      "switches": [
        "-d",
        "--directory",
        "-t"
      ],
      "effects": [
        "默认创建临时文件"
      ]
    },
    {
      "id": "bash-du",
      "shell": "bash",
      "command": "du",
      "summary": "统计指定路径的磁盘占用",
      "switches": [
        "-h",
        "--human-readable",
        "-s",
        "--summarize"
      ]
    },
    {
      "id": "bash-df",
      "shell": "bash",
      "command": "df",
      "summary": "查看文件系统可用空间",
      "switches": [
        "-h",
        "--human-readable",
        "-T",
        "--print-type"
      ]
    },
    {
      "id": "bash-printenv",
      "shell": "bash",
      "command": "printenv",
      "summary": "查看环境变量及其值",
      "switches": [
        "-0",
        "--null"
      ]
    },
    {
      "id": "bash-gzip",
      "shell": "bash",
      "command": "gzip",
      "summary": "将输入文件压缩为 gzip",
      "switches": [
        "--test",
        "-t",
        "-k",
        "--keep",
        "-c",
        "--stdout",
        "-d",
        "--decompress",
        "-r",
        "--recursive"
      ],
      "effects": [
        "默认可能用压缩文件替换原文件"
      ]
    },
    {
      "id": "bash-gunzip",
      "shell": "bash",
      "command": "gunzip",
      "summary": "解压指定 gzip 文件",
      "switches": [
        "--test",
        "-t",
        "-k",
        "--keep",
        "-c",
        "--stdout",
        "-r",
        "--recursive"
      ],
      "effects": [
        "默认可能用解压结果替换原文件"
      ]
    },
    {
      "id": "bash-unzip",
      "shell": "bash",
      "command": "unzip",
      "summary": "解压指定 ZIP 压缩包",
      "parameters": {
        "-d": "指定d条件"
      },
      "switches": [
        "-l",
        "-t",
        "-o",
        "-n"
      ],
      "effects": [
        "解包时可能创建或覆盖文件"
      ]
    },
    {
      "id": "bash-sha256sum",
      "shell": "bash",
      "command": "sha256sum",
      "summary": "计算输入文件的 SHA-256 校验值",
      "switches": [
        "-c",
        "--check"
      ]
    },
    {
      "id": "bash-chmod",
      "shell": "bash",
      "command": "chmod",
      "summary": "设置指定路径的权限",
      "switches": [
        "-R",
        "--recursive",
        "-v",
        "--verbose"
      ],
      "effects": [
        "修改访问权限，实际效果取决于文件系统"
      ]
    },
    {
      "id": "python",
      "shell": "any",
      "command": "python",
      "summary": "启动交互式 Python 解释器",
      "parameters": {
        "-m": "按模块名启动",
        "-c": "执行内嵌代码（正文不分析）"
      },
      "effects": [
        "可能执行脚本或内嵌代码；业务行为未知"
      ]
    },
    {
      "id": "python3",
      "shell": "any",
      "command": "python3",
      "summary": "启动交互式 Python 解释器",
      "parameters": {
        "-m": "按模块名启动",
        "-c": "执行内嵌代码（正文不分析）"
      },
      "effects": [
        "可能执行脚本或内嵌代码；业务行为未知"
      ]
    },
    {
      "id": "python-launcher",
      "shell": "any",
      "command": "py",
      "summary": "启动交互式 Python 解释器",
      "parameters": {
        "-m": "按模块名启动",
        "-c": "执行内嵌代码（正文不分析）"
      },
      "effects": [
        "可能执行脚本或内嵌代码；业务行为未知"
      ]
    },
    {
      "id": "node",
      "shell": "any",
      "command": "node",
      "summary": "启动交互式 JavaScript 解释器",
      "parameters": {
        "-e": "执行内嵌 JavaScript（正文不分析）",
        "--eval": "执行内嵌 JavaScript（正文不分析）",
        "--print": "执行并打印内嵌 JavaScript（正文不分析）",
        "-p": "执行并打印内嵌 JavaScript"
      },
      "effects": [
        "可能执行脚本或内嵌代码；业务行为未知"
      ]
    },
    {
      "id": "npm-install",
      "shell": "any",
      "command": "npm",
      "subcommand": "install",
      "summary": "安装当前项目的依赖",
      "parameters": {
        "--prefix": "指定 npm 项目目录",
        "--workspace": "选择工作区",
        "-w": "选择工作区"
      },
      "switches": [
        "--no-save",
        "--save-dev",
        "--global",
        "--ignore-scripts",
        "--package-lock-only",
        "-D",
        "--dry-run",
        "-g",
        "--offline"
      ],
      "effects": [
        "可能联网下载包并更改 node_modules 或锁文件"
      ]
    },
    {
      "id": "npm-test",
      "shell": "any",
      "command": "npm",
      "subcommand": "test",
      "summary": "运行项目定义的测试命令",
      "parameters": {
        "--prefix": "指定 npm 项目目录",
        "--workspace": "选择工作区",
        "-w": "选择工作区"
      },
      "switches": [
        "--ignore-scripts"
      ],
      "effects": [
        "运行 package.json 中声明的脚本，可能触发关联的生命周期脚本"
      ]
    },
    {
      "id": "npm-run",
      "shell": "any",
      "command": "npm",
      "subcommand": "run",
      "summary": "查看或运行项目定义的命令",
      "parameters": {
        "--workspace": "选择工作区",
        "--prefix": "指定 npm 项目目录",
        "-w": "选择工作区"
      },
      "switches": [
        "--ignore-scripts"
      ],
      "effects": [
        "运行 package.json 中声明的脚本，可能触发关联的生命周期脚本"
      ]
    },
    {
      "id": "rg",
      "shell": "any",
      "command": "rg",
      "summary": "在当前目录及子目录中搜索文本",
      "parameters": {
        "-C": "匹配行前后的行数",
        "-A": "匹配行之后的行数",
        "-B": "匹配行之前的行数",
        "--context": "匹配行前后的行数",
        "--max-columns": "每行最多显示的字符数",
        "-g": "筛选路径模式",
        "--glob": "筛选路径模式",
        "-t": "筛选文件类型",
        "--type": "筛选文件类型",
        "-e": "指定搜索或编辑表达式",
        "--regexp": "指定搜索表达式"
      },
      "switches": [
        "--count",
        "--max-columns-preview",
        "-n",
        "--line-number",
        "-i",
        "--ignore-case",
        "-F",
        "--fixed-strings",
        "--files",
        "--hidden",
        "-l",
        "--files-with-matches",
        "-r",
        "-R",
        "--recursive",
        "-v",
        "--invert-match"
      ]
    },
    {
      "id": "fd",
      "shell": "any",
      "command": "fd",
      "summary": "在当前目录及子目录中查找名称匹配的路径",
      "parameters": {
        "-t": "筛选条目类型",
        "--type": "筛选条目类型",
        "-e": "筛选扩展名",
        "--extension": "筛选扩展名"
      },
      "switches": [
        "-g",
        "--glob",
        "-H",
        "--hidden",
        "-I",
        "--no-ignore",
        "-a",
        "--absolute-path"
      ]
    },
    {
      "id": "npm-ci",
      "shell": "any",
      "command": "npm",
      "subcommand": "ci",
      "summary": "按锁文件重新安装项目依赖",
      "parameters": {
        "--omit": "排除指定依赖类型",
        "--prefix": "指定 npm 项目目录",
        "--workspace": "选择工作区",
        "-w": "选择工作区"
      },
      "switches": [
        "--dry-run",
        "--ignore-scripts"
      ],
      "effects": [
        "安装前移除已有 node_modules，可能联网下载依赖"
      ]
    },
    {
      "id": "npm-exec",
      "shell": "any",
      "command": "npm",
      "subcommand": "exec",
      "summary": "通过 npm 运行指定工具",
      "parameters": {
        "--package": "指定提供命令的包",
        "--prefix": "指定 npm 项目目录",
        "--workspace": "选择工作区",
        "-w": "选择工作区"
      },
      "switches": [
        "--yes",
        "--ignore-scripts"
      ],
      "effects": [
        "可能下载并执行 npm 包"
      ]
    },
    {
      "id": "npm-list",
      "shell": "any",
      "command": "npm",
      "subcommand": "list",
      "summary": "查看当前项目已安装的依赖",
      "parameters": {
        "-w": "指定工作区",
        "--workspace": "指定工作区",
        "--depth": "指定依赖深度"
      },
      "switches": [
        "--all",
        "--json",
        "--global",
        "-g"
      ]
    },
    {
      "id": "npx",
      "shell": "any",
      "command": "npx",
      "summary": "通过 npx 运行指定工具",
      "parameters": {
        "--package": "指定提供命令的包"
      },
      "switches": [
        "--yes"
      ],
      "effects": [
        "可能下载并执行 npm 包"
      ]
    },
    {
      "id": "pnpm-install",
      "shell": "any",
      "command": "pnpm",
      "subcommand": "install",
      "summary": "安装当前项目的依赖",
      "parameters": {
        "--dir": "指定项目目录",
        "-C": "指定工作目录",
        "--filter": "选择工作区项目"
      },
      "switches": [
        "--frozen-lockfile",
        "--offline",
        "--ignore-scripts",
        "--prod",
        "-D",
        "--save-dev",
        "--lockfile-only"
      ],
      "effects": [
        "可能更新依赖目录或锁文件"
      ]
    },
    {
      "id": "pnpm-run",
      "shell": "any",
      "command": "pnpm",
      "subcommand": "run",
      "summary": "查看或运行项目定义的命令",
      "parameters": {
        "--dir": "指定项目目录",
        "-C": "指定工作目录",
        "--filter": "选择工作区项目"
      },
      "switches": [
        "--offline",
        "--ignore-scripts"
      ],
      "effects": [
        "运行 package.json 中声明的脚本"
      ]
    },
    {
      "id": "pip-install",
      "shell": "any",
      "command": "pip",
      "subcommand": "install",
      "summary": "向当前 Python 环境安装软件包",
      "parameters": {
        "--prefix": "安装前缀",
        "--target": "安装目录",
        "-t": "安装目录",
        "-r": "指定依赖清单",
        "--requirement": "指定依赖清单",
        "-e": "指定e选项的值",
        "--editable": "指定editable选项的值"
      },
      "switches": [
        "--upgrade",
        "--no-deps",
        "--dry-run",
        "--user",
        "-U"
      ],
      "effects": [
        "可能访问软件包索引并更改 Python 环境"
      ]
    },
    {
      "id": "pip-show",
      "shell": "any",
      "command": "pip",
      "subcommand": "show",
      "summary": "查看已安装 Python 包的信息",
      "switches": [
        "-f",
        "--files"
      ]
    },
    {
      "id": "uv-sync",
      "shell": "any",
      "command": "uv",
      "subcommand": "sync",
      "summary": "同步当前 Python 项目环境",
      "parameters": {
        "--project": "指定 Python 项目目录",
        "--directory": "切换工作目录"
      },
      "switches": [
        "--check",
        "--locked",
        "--frozen",
        "--offline",
        "--dry-run"
      ],
      "effects": [
        "可能更新项目环境和锁文件"
      ]
    },
    {
      "id": "uv-run",
      "shell": "any",
      "command": "uv",
      "subcommand": "run",
      "summary": "在 Python 项目环境中运行指定命令",
      "parameters": {
        "--project": "指定 Python 项目目录",
        "--directory": "切换工作目录"
      },
      "switches": [
        "--no-sync",
        "--locked",
        "--frozen",
        "--offline"
      ],
      "effects": [
        "可能在运行前同步项目环境"
      ]
    },
    {
      "id": "python-venv",
      "shell": "any",
      "command": "python",
      "subcommand": "-m venv",
      "summary": "新建指定目录的 Python 虚拟环境",
      "switches": [
        "--clear",
        "--upgrade",
        "--system-site-packages",
        "--without-pip"
      ],
      "effects": [
        "使用 --clear 时可能清除现有环境目录的内容"
      ]
    },
    {
      "id": "python-pytest",
      "shell": "any",
      "command": "python",
      "subcommand": "-m pytest",
      "summary": "运行当前项目的 pytest 测试",
      "parameters": {
        "-k": "按表达式选择测试"
      },
      "switches": [
        "-q",
        "--quiet",
        "-x",
        "--exitfirst",
        "--collect-only"
      ],
      "effects": [
        "可能加载项目配置和插件并执行测试代码"
      ]
    },
    {
      "id": "curl",
      "shell": "any",
      "command": "curl",
      "summary": "向指定地址请求或传输数据",
      "parameters": {
        "-o": "指定输出文件",
        "--output": "指定输出文件",
        "-X": "指定请求方法",
        "--request": "指定请求方法",
        "-d": "指定分隔符或请求数据",
        "--data": "提交请求数据",
        "--data-raw": "提交文本请求数据",
        "--data-binary": "按原样提交请求数据",
        "--json": "提交 JSON 请求数据",
        "-H": "添加请求头",
        "--header": "添加请求头",
        "-T": "上传文件",
        "--upload-file": "上传文件",
        "-F": "上传表单",
        "--form": "上传表单"
      },
      "switches": [
        "-I",
        "--head",
        "-L",
        "--location",
        "-s",
        "--silent",
        "-S",
        "--show-error",
        "-f",
        "--fail"
      ],
      "effects": [
        "访问网络"
      ]
    },
    {
      "id": "tar",
      "shell": "any",
      "command": "tar",
      "summary": "压缩、查看或解压指定 tar 归档",
      "parameters": {
        "-f": "指定归档文件",
        "-C": "切换操作目录",
        "--directory": "指定directory选项的值"
      },
      "switches": [
        "-c",
        "-t",
        "-x",
        "-O",
        "--to-stdout",
        "--wildcards",
        "-v",
        "-z"
      ],
      "effects": [
        "创建或解包模式可能写入文件"
      ]
    },
    {
      "id": "ps-compress-archive",
      "shell": "powershell",
      "command": "Compress-Archive",
      "summary": "将指定文件或目录压缩为 ZIP 文件",
      "parameters": {
        "-Path": "指定来源路径",
        "-LiteralPath": "按原样指定来源路径",
        "-DestinationPath": "指定目标路径",
        "-CompressionLevel": "指定压缩程度"
      },
      "switches": [
        "-Force",
        "-Update",
        "-WhatIf"
      ],
      "effects": [
        "写入 ZIP 压缩文件"
      ],
      "examples": [
        "Compress-Archive a.txt a.zip"
      ]
    },
    {
      "id": "ps-expand-archive",
      "shell": "powershell",
      "command": "Expand-Archive",
      "summary": "将 ZIP 压缩包解压到指定位置",
      "parameters": {
        "-Path": "指定来源路径",
        "-LiteralPath": "按原样指定来源路径",
        "-DestinationPath": "指定目标路径"
      },
      "switches": [
        "-Force",
        "-WhatIf"
      ],
      "effects": [
        "创建解压后的文件"
      ],
      "examples": [
        "Expand-Archive a.zip out"
      ]
    },
    {
      "id": "ps-get-nettcpconnection",
      "shell": "powershell",
      "command": "Get-NetTCPConnection",
      "summary": "查看当前 TCP 连接",
      "parameters": {
        "-LocalPort": "筛选本地端口",
        "-RemotePort": "筛选远程端口",
        "-State": "筛选连接状态",
        "-OwningProcess": "筛选所属进程 ID"
      },
      "examples": [
        "Get-NetTCPConnection -LocalPort 443"
      ]
    },
    {
      "id": "ps-test-netconnection",
      "shell": "powershell",
      "command": "Test-NetConnection",
      "summary": "检查主机或端口的网络连通性",
      "parameters": {
        "-ComputerName": "指定要检查的主机",
        "-Port": "指定要检查的 TCP 端口",
        "-InformationLevel": "选择显示信息的详细程度"
      },
      "switches": [
        "-TraceRoute"
      ],
      "effects": [
        "访问网络进行连通性检查"
      ],
      "examples": [
        "Test-NetConnection example.com -Port 443"
      ]
    },
    {
      "id": "bash-jq",
      "shell": "bash",
      "command": "jq",
      "summary": "读取并提取 JSON 数据",
      "switches": [
        "-r",
        "--raw-output",
        "-c",
        "--compact-output"
      ],
      "examples": [
        "jq -r '.name' data.json"
      ]
    },
    {
      "id": "bash-stat",
      "shell": "bash",
      "command": "stat",
      "summary": "查看文件属性",
      "parameters": {
        "-c": "指定配置或输出格式",
        "--format": "指定输出格式"
      },
      "switches": [
        "-L",
        "--dereference"
      ],
      "examples": [
        "stat a.txt"
      ]
    },
    {
      "id": "bash-file",
      "shell": "bash",
      "command": "file",
      "summary": "识别文件类型",
      "switches": [
        "-b",
        "--brief",
        "-i",
        "--mime",
        "-L",
        "--dereference"
      ],
      "examples": [
        "file a.txt"
      ]
    },
    {
      "id": "bash-ps",
      "shell": "bash",
      "command": "ps",
      "summary": "查看进程信息",
      "parameters": {
        "-p": "指定进程 ID",
        "--pid": "指定进程 ID",
        "-o": "指定显示的进程字段",
        "--format": "指定输出格式"
      },
      "switches": [
        "-e",
        "-A",
        "-f"
      ],
      "examples": [
        "ps -ef"
      ]
    },
    {
      "id": "pnpm-exec",
      "shell": "any",
      "command": "pnpm",
      "subcommand": "exec",
      "summary": "在项目环境中执行工具",
      "parameters": {
        "--dir": "指定项目目录",
        "-C": "指定工作目录",
        "--filter": "选择工作区项目"
      },
      "switches": [
        "-r",
        "--recursive"
      ],
      "effects": [
        "执行指定工具，影响取决于工具本身"
      ],
      "examples": [
        "pnpm exec eslint src"
      ]
    },
    {
      "id": "npm-uninstall",
      "shell": "any",
      "command": "npm",
      "subcommand": "uninstall",
      "summary": "移除 npm 依赖",
      "parameters": {
        "--prefix": "指定 npm 项目目录",
        "--workspace": "选择工作区",
        "-w": "选择工作区"
      },
      "switches": [
        "--global",
        "-g",
        "--ignore-scripts",
        "--no-save",
        "--dry-run"
      ],
      "effects": [
        "更改依赖目录、依赖声明或锁文件"
      ],
      "examples": [
        "npm uninstall lodash"
      ]
    },
    {
      "id": "pip-list",
      "shell": "any",
      "command": "pip",
      "subcommand": "list",
      "summary": "列出已安装的 Python 包",
      "parameters": {
        "--format": "指定输出格式",
        "--path": "查看指定路径中的 Python 包"
      },
      "switches": [
        "--outdated",
        "--uptodate",
        "--local",
        "--user"
      ],
      "examples": [
        "pip list --format=json"
      ]
    },
    {
      "id": "uv-add",
      "shell": "any",
      "command": "uv",
      "subcommand": "add",
      "summary": "为 Python 项目添加依赖",
      "parameters": {
        "--project": "指定 Python 项目目录",
        "--directory": "切换工作目录",
        "--group": "选择项目依赖组",
        "--optional": "指定可选依赖组"
      },
      "switches": [
        "--dev",
        "--offline",
        "--no-sync",
        "--frozen",
        "--locked"
      ],
      "effects": [
        "更改项目依赖声明、锁文件或环境"
      ],
      "examples": [
        "uv add requests --dev"
      ]
    },
    {
      "id": "ps-get-clipboard",
      "shell": "powershell",
      "command": "Get-Clipboard",
      "summary": "读取剪贴板中的文本并输出",
      "parameters": {},
      "switches": [
        "-Raw"
      ],
      "examples": [
        "Get-Clipboard -Raw"
      ]
    },
    {
      "id": "ps-set-clipboard",
      "shell": "powershell",
      "command": "Set-Clipboard",
      "summary": "将文本写入剪贴板",
      "parameters": {
        "-Value": "写入的文本"
      },
      "switches": [
        "-Append",
        "-PassThru",
        "-WhatIf"
      ],
      "effects": [
        "更改剪贴板中的文本"
      ],
      "examples": [
        "Set-Clipboard -Value hello"
      ]
    },
    {
      "id": "ps-get-computerinfo",
      "shell": "powershell",
      "command": "Get-ComputerInfo",
      "summary": "查看本机操作系统与硬件信息",
      "parameters": {
        "-Property": "选择信息字段"
      },
      "switches": [],
      "examples": [
        "Get-ComputerInfo -Property OsName,OsVersion"
      ]
    },
    {
      "id": "ps-get-ciminstance",
      "shell": "powershell",
      "command": "Get-CimInstance",
      "summary": "查询系统管理信息并输出对象",
      "parameters": {
        "-ClassName": "查询的 CIM 类",
        "-Namespace": "CIM 命名空间",
        "-Filter": "筛选条件",
        "-ComputerName": "目标计算机",
        "-Query": "查询语句",
        "-Property": "选择字段"
      },
      "switches": [
        "-KeyOnly"
      ],
      "examples": [
        "Get-CimInstance Win32_OperatingSystem"
      ]
    },
    {
      "id": "ps-get-psdrive",
      "shell": "powershell",
      "command": "Get-PSDrive",
      "summary": "列出 PowerShell 驱动器及其根路径",
      "parameters": {
        "-Name": "驱动器名称",
        "-PSProvider": "提供程序",
        "-Scope": "查询作用域"
      },
      "switches": [],
      "examples": [
        "Get-PSDrive -PSProvider FileSystem"
      ]
    },
    {
      "id": "ps-get-executionpolicy",
      "shell": "powershell",
      "command": "Get-ExecutionPolicy",
      "summary": "查看 PowerShell 脚本执行策略",
      "parameters": {
        "-Scope": "查询作用域"
      },
      "switches": [
        "-List"
      ],
      "examples": [
        "Get-ExecutionPolicy -List"
      ]
    },
    {
      "id": "ps-resolve-dnsname",
      "shell": "powershell",
      "command": "Resolve-DnsName",
      "summary": "查询名称对应的 DNS 记录",
      "parameters": {
        "-Name": "查询名称",
        "-Type": "记录类型",
        "-Server": "DNS 服务器"
      },
      "switches": [
        "-DnsOnly",
        "-NoHostsFile",
        "-QuickTimeout",
        "-TcpOnly",
        "-CacheOnly"
      ],
      "effects": [
        "可能向 DNS 服务器发送查询"
      ],
      "examples": [
        "Resolve-DnsName example.com -Type A"
      ]
    },
    {
      "id": "ps-get-netipaddress",
      "shell": "powershell",
      "command": "Get-NetIPAddress",
      "summary": "查看网络接口上的 IP 地址与前缀信息",
      "parameters": {
        "-InterfaceAlias": "接口名称",
        "-InterfaceIndex": "接口编号",
        "-AddressFamily": "地址族",
        "-IPAddress": "IP 地址",
        "-Type": "地址类型",
        "-AddressState": "地址状态"
      },
      "switches": [],
      "examples": [
        "Get-NetIPAddress -AddressFamily IPv4"
      ]
    },
    {
      "id": "npm-outdated",
      "shell": "any",
      "command": "npm",
      "subcommand": "outdated",
      "summary": "查询依赖的当前版本、允许更新版本和最新版本",
      "parameters": {
        "--prefix": "指定项目目录",
        "--workspace": "选择工作区",
        "-w": "选择工作区"
      },
      "switches": [
        "--global",
        "-g",
        "--json",
        "--long",
        "--all",
        "--offline"
      ],
      "effects": [
        "访问软件包索引查询版本"
      ],
      "examples": [
        "npm outdated --json"
      ]
    },
    {
      "id": "npm-update",
      "shell": "any",
      "command": "npm",
      "subcommand": "update",
      "summary": "在版本约束内更新依赖",
      "parameters": {
        "--prefix": "指定项目目录",
        "--workspace": "选择工作区",
        "-w": "选择工作区"
      },
      "switches": [
        "--global",
        "-g",
        "--dry-run",
        "--ignore-scripts",
        "--no-save",
        "--save",
        "--offline",
        "--package-lock-only"
      ],
      "effects": [
        "可能访问软件包索引并更新依赖"
      ],
      "examples": [
        "npm update lodash --dry-run"
      ]
    },
    {
      "id": "pnpm-add",
      "shell": "any",
      "command": "pnpm",
      "subcommand": "add",
      "summary": "为项目添加依赖",
      "parameters": {
        "--dir": "指定项目目录",
        "-C": "指定项目目录",
        "--filter": "选择工作区"
      },
      "switches": [
        "--save-dev",
        "-D",
        "--save-prod",
        "-P",
        "--save-optional",
        "-O",
        "--global",
        "-g",
        "--offline",
        "--ignore-scripts",
        "--lockfile-only",
        "--save-exact",
        "-E"
      ],
      "effects": [
        "更改项目依赖声明和锁文件"
      ],
      "examples": [
        "pnpm add -D typescript"
      ]
    },
    {
      "id": "pnpm-remove",
      "shell": "any",
      "command": "pnpm",
      "subcommand": "remove",
      "summary": "移除项目依赖",
      "parameters": {
        "--dir": "指定项目目录",
        "-C": "指定项目目录",
        "--filter": "选择工作区"
      },
      "switches": [
        "--global",
        "-g",
        "--save-dev",
        "-D",
        "--save-prod",
        "-P",
        "--save-optional",
        "-O",
        "--ignore-scripts"
      ],
      "effects": [
        "更改依赖目录、依赖声明和锁文件"
      ],
      "examples": [
        "pnpm remove lodash"
      ]
    },
    {
      "id": "pnpm-list",
      "shell": "any",
      "command": "pnpm",
      "subcommand": "list",
      "summary": "列出已安装依赖的版本与依赖树",
      "parameters": {
        "--dir": "指定项目目录",
        "-C": "指定项目目录",
        "--filter": "选择工作区",
        "--depth": "依赖树深度"
      },
      "switches": [
        "--json",
        "--long",
        "--global",
        "-g",
        "--recursive",
        "-r",
        "--prod",
        "-P",
        "--dev",
        "-D"
      ],
      "examples": [
        "pnpm list --depth 1"
      ]
    },
    {
      "id": "pnpm-why",
      "shell": "any",
      "command": "pnpm",
      "subcommand": "why",
      "summary": "显示哪些包依赖指定的包",
      "parameters": {
        "--dir": "指定项目目录",
        "-C": "指定项目目录",
        "--filter": "选择工作区"
      },
      "switches": [
        "--json",
        "--recursive",
        "-r",
        "--long"
      ],
      "examples": [
        "pnpm why lodash"
      ]
    },
    {
      "id": "pip-uninstall",
      "shell": "any",
      "command": "pip",
      "subcommand": "uninstall",
      "summary": "从 Python 环境卸载软件包",
      "parameters": {
        "-r": "从文件读取包名",
        "--requirement": "从文件读取包名"
      },
      "switches": [
        "-y",
        "--yes"
      ],
      "effects": [
        "移除 Python 环境中已安装的软件包"
      ],
      "examples": [
        "pip uninstall -y requests"
      ]
    },
    {
      "id": "pip-freeze",
      "shell": "any",
      "command": "pip",
      "subcommand": "freeze",
      "summary": "按 requirements 格式输出已安装 Python 包及版本",
      "parameters": {
        "--exclude": "排除指定包",
        "--path": "查看指定安装路径",
        "-r": "沿用文件中的顺序与注释",
        "--requirement": "沿用文件中的顺序与注释"
      },
      "switches": [
        "--all",
        "--local",
        "--user",
        "--exclude-editable"
      ],
      "examples": [
        "pip freeze --all"
      ]
    },
    {
      "id": "pip-check",
      "shell": "any",
      "command": "pip",
      "subcommand": "check",
      "summary": "检查已安装 Python 包的依赖是否缺失或版本冲突",
      "parameters": {},
      "switches": [],
      "examples": [
        "pip check"
      ]
    },
    {
      "id": "uv-remove",
      "shell": "any",
      "command": "uv",
      "subcommand": "remove",
      "summary": "从 Python 项目移除依赖",
      "parameters": {
        "--project": "指定项目目录",
        "--directory": "切换工作目录",
        "--group": "选择依赖组",
        "--optional": "选择可选依赖组"
      },
      "switches": [
        "--dev",
        "--no-sync",
        "--offline",
        "--frozen",
        "--locked"
      ],
      "effects": [
        "更改项目依赖声明、锁文件或环境"
      ],
      "examples": [
        "uv remove requests --no-sync"
      ]
    },
    {
      "id": "uv-lock",
      "shell": "any",
      "command": "uv",
      "subcommand": "lock",
      "summary": "解析项目依赖并生成或更新 uv.lock",
      "parameters": {
        "--project": "指定项目目录",
        "--directory": "切换工作目录",
        "--upgrade-package": "更新指定包"
      },
      "switches": [
        "--check",
        "--check-exists",
        "--upgrade",
        "-U",
        "--locked",
        "--offline"
      ],
      "effects": [
        "可能访问软件包索引并更新锁文件"
      ],
      "examples": [
        "uv lock --check"
      ]
    },
    {
      "id": "uv-tree",
      "shell": "any",
      "command": "uv",
      "subcommand": "tree",
      "summary": "显示 Python 项目的依赖树",
      "parameters": {
        "--project": "指定项目目录",
        "--directory": "切换工作目录",
        "--depth": "依赖树深度",
        "--package": "选择包",
        "--group": "选择依赖组"
      },
      "switches": [
        "--locked",
        "--frozen",
        "--offline",
        "--invert",
        "--no-dedupe"
      ],
      "effects": [
        "可能解析依赖并更新锁文件"
      ],
      "examples": [
        "uv tree --frozen"
      ]
    },
    {
      "id": "git-bisect",
      "shell": "any",
      "command": "git",
      "subcommand": "bisect",
      "summary": "用二分查找定位引入问题的 Git 提交",
      "parameters": {
        "-C": "指定仓库目录",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--no-checkout",
        "--first-parent"
      ],
      "effects": [
        "可能切换检出的提交并更改二分查找状态"
      ],
      "examples": [
        "git bisect start HEAD v1.0"
      ]
    },
    {
      "id": "git-archive",
      "shell": "any",
      "command": "git",
      "subcommand": "archive",
      "summary": "将指定 Git 提交中的文件导出为归档",
      "parameters": {
        "-C": "指定仓库目录",
        "-o": "归档输出文件",
        "--output": "归档输出文件",
        "--format": "归档格式",
        "--prefix": "归档内路径前缀",
        "--remote": "远程仓库",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--list",
        "-l",
        "--verbose",
        "-v"
      ],
      "examples": [
        "git archive --format=zip -o source.zip HEAD"
      ]
    },
    {
      "id": "git-shortlog",
      "shell": "any",
      "command": "git",
      "subcommand": "shortlog",
      "summary": "按作者汇总 Git 提交记录",
      "parameters": {
        "-C": "指定仓库目录",
        "--author": "筛选作者",
        "--since": "开始时间",
        "--group": "分组方式",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-s",
        "--summary",
        "-n",
        "--numbered",
        "-e",
        "--email",
        "--all",
        "--no-merges"
      ],
      "examples": [
        "git shortlog -sn HEAD"
      ]
    },
    {
      "id": "git-submodule-update",
      "shell": "any",
      "command": "git",
      "subcommand": "submodule update",
      "summary": "将 Git 子模块更新到记录的提交",
      "parameters": {
        "-C": "指定仓库目录",
        "--depth": "克隆深度",
        "--jobs": "并行任务数",
        "-j": "并行任务数",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--init",
        "--recursive",
        "--remote",
        "--checkout",
        "--merge",
        "--rebase",
        "--force",
        "--no-fetch"
      ],
      "effects": [
        "更改子模块工作树，必要时克隆或获取提交"
      ],
      "examples": [
        "git submodule update --init --recursive"
      ]
    },
    {
      "id": "git-rev-list",
      "shell": "any",
      "command": "git",
      "subcommand": "rev-list",
      "summary": "列出 Git 提交历史中的提交对象",
      "parameters": {
        "-C": "仓库目录",
        "-n": "最多提交数",
        "--max-count": "最多提交数",
        "--since": "开始时间",
        "--until": "结束时间",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "--count",
        "--all",
        "--objects",
        "--reverse",
        "--first-parent",
        "--no-merges"
      ],
      "effects": [],
      "examples": [
        "git rev-list --count HEAD"
      ]
    },
    {
      "id": "git-cat-file",
      "shell": "any",
      "command": "git",
      "subcommand": "cat-file",
      "summary": "查看 Git 对象的内容或属性",
      "parameters": {
        "-C": "仓库目录",
        "-c": "指定c选项的值",
        "--git-dir": "指定git-dir选项的值",
        "--work-tree": "指定work-tree选项的值"
      },
      "switches": [
        "-p",
        "-t",
        "-s",
        "-e",
        "--batch",
        "--batch-check",
        "--batch-all-objects"
      ],
      "effects": [],
      "examples": [
        "git cat-file -p HEAD"
      ]
    },
    {
      "id": "npm-view",
      "shell": "any",
      "command": "npm",
      "subcommand": "view",
      "summary": "查询 npm 包的发布信息",
      "parameters": {
        "--registry": "软件包索引",
        "--prefix": "项目目录",
        "--workspace": "工作区",
        "-w": "工作区"
      },
      "switches": [
        "--json",
        "--offline"
      ],
      "effects": [
        "访问软件包索引查询信息"
      ],
      "examples": [
        "npm view react version"
      ]
    },
    {
      "id": "npm-pack",
      "shell": "any",
      "command": "npm",
      "subcommand": "pack",
      "summary": "将 npm 包打包为归档",
      "parameters": {
        "--pack-destination": "归档输出目录",
        "--prefix": "项目目录",
        "--workspace": "工作区",
        "-w": "工作区"
      },
      "switches": [
        "--dry-run",
        "--json",
        "--ignore-scripts",
        "--offline"
      ],
      "effects": [],
      "examples": [
        "npm pack --dry-run"
      ]
    },
    {
      "id": "npm-audit",
      "shell": "any",
      "command": "npm",
      "subcommand": "audit",
      "summary": "检查 npm 项目依赖的已知安全漏洞",
      "parameters": {
        "--audit-level": "失败阈值",
        "--omit": "排除依赖类型",
        "--registry": "软件包索引",
        "--prefix": "项目目录"
      },
      "switches": [
        "--json",
        "--force",
        "--dry-run",
        "--package-lock-only",
        "--ignore-scripts"
      ],
      "effects": [
        "向软件包索引发送依赖信息并查询漏洞报告"
      ],
      "examples": [
        "npm audit --json"
      ]
    },
    {
      "id": "uv-venv",
      "shell": "any",
      "command": "uv",
      "subcommand": "venv",
      "summary": "创建 Python 虚拟环境",
      "parameters": {
        "--python": "Python 解释器",
        "-p": "Python 解释器",
        "--prompt": "环境提示名称",
        "--project": "项目目录",
        "--directory": "工作目录"
      },
      "switches": [
        "--seed",
        "--clear",
        "--allow-existing",
        "--system-site-packages",
        "--offline"
      ],
      "effects": [],
      "examples": [
        "uv venv .venv"
      ]
    },
    {
      "id": "uv-pip-install",
      "shell": "any",
      "command": "uv",
      "subcommand": "pip install",
      "summary": "向 Python 环境安装软件包",
      "parameters": {
        "-r": "依赖清单",
        "--requirement": "依赖清单",
        "-e": "可编辑安装项目",
        "--editable": "可编辑安装项目",
        "--python": "Python 解释器",
        "-p": "Python 解释器",
        "--target": "安装目录",
        "--prefix": "安装前缀",
        "--project": "项目目录",
        "--directory": "工作目录"
      },
      "switches": [
        "--upgrade",
        "-U",
        "--system",
        "--offline",
        "--dry-run",
        "--no-deps"
      ],
      "effects": [],
      "examples": [
        "uv pip install -r requirements.txt"
      ]
    },
    {
      "id": "uv-pip-show",
      "shell": "any",
      "command": "uv",
      "subcommand": "pip show",
      "summary": "显示已安装 Python 包的版本、位置与依赖信息",
      "parameters": {
        "--python": "Python 解释器",
        "-p": "Python 解释器",
        "--project": "项目目录",
        "--directory": "工作目录"
      },
      "switches": [
        "--files",
        "-f",
        "--system"
      ],
      "effects": [],
      "examples": [
        "uv pip show requests"
      ]
    },
    {
      "id": "python-compileall",
      "shell": "any",
      "command": "python",
      "subcommand": "-m compileall",
      "summary": "编译 Python 源码并生成字节码缓存",
      "parameters": {
        "-j": "并行任务数",
        "-x": "排除路径正则",
        "-d": "字节码记录路径",
        "-s": "移除记录路径前缀",
        "-p": "添加记录路径前缀",
        "-o": "优化级别",
        "-i": "文件清单"
      },
      "switches": [
        "-q",
        "-f",
        "-l",
        "-b"
      ],
      "effects": [
        "创建或更新 .pyc 字节码缓存文件"
      ],
      "examples": [
        "python -m compileall -q src"
      ]
    },
    {
      "id": "tsc",
      "shell": "any",
      "command": "tsc",
      "summary": "编译 TypeScript 项目",
      "parameters": {
        "--project": "项目配置",
        "-p": "项目配置",
        "--outDir": "输出目录",
        "--target": "输出语言版本",
        "--module": "模块格式"
      },
      "switches": [
        "--noEmit",
        "--emitDeclarationOnly",
        "--declaration",
        "--build",
        "-b",
        "--watch",
        "-w",
        "--noEmitOnError",
        "--listFiles",
        "--pretty",
        "--incremental",
        "--version",
        "-v",
        "--help",
        "-h"
      ],
      "effects": [],
      "examples": [
        "tsc --noEmit -p tsconfig.json"
      ]
    },
    {
      "id": "ruff-check",
      "shell": "any",
      "command": "ruff",
      "subcommand": "check",
      "summary": "检查 Python 代码中的规则问题",
      "parameters": {
        "--select": "选择规则",
        "--ignore": "忽略规则",
        "--config": "配置文件",
        "--output-format": "输出格式",
        "--exclude": "排除路径"
      },
      "switches": [
        "--fix",
        "--no-fix",
        "--fix-only",
        "--unsafe-fixes",
        "--diff",
        "--watch",
        "-w",
        "--no-cache",
        "--exit-zero"
      ],
      "effects": [],
      "examples": [
        "ruff check src --fix"
      ]
    },
    {
      "id": "ruff-format",
      "shell": "any",
      "command": "ruff",
      "subcommand": "format",
      "summary": "格式化 Python 代码",
      "parameters": {
        "--config": "配置文件",
        "--line-length": "行长度",
        "--exclude": "排除路径"
      },
      "switches": [
        "--check",
        "--diff",
        "--no-cache"
      ],
      "effects": [],
      "examples": [
        "ruff format --check src"
      ]
    }
  ]
}
```
