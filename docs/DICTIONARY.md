# 添加和修改词典

程序升级后的第一次加载会完整替换 `builtin.md`。同版本重新加载会保留本地编辑、删除和清空。长期修改放在 `custom.md`，同 ID 的自定义规则整条优先。

## 词典在哪里

| 宿主 | 打开方式 | 词典目录 |
| --- | --- | --- |
| Hana | 卡头“···”直接选“打开默认规则文件”或“打开自定义规则文件”。菜单不可用时用卡内按钮。 | `<HANA_HOME>/app-data/command-lens/rules/` |
| DSH | 右侧栏点“打开规则文件”，选择默认或自定义。 | `<DSH_HOME>/profiles/<profile>/command-lens/`，默认桌面位置为 `%USERPROFILE%\.dsh\profiles\desktop\command-lens\` |
| Codex | 原生面板和备用浏览器面板点“打开规则文件”，选择默认或自定义。 | `%LOCALAPPDATA%\CommandLens\rules\` |
| Claude Code | 浏览器面板操作同 Codex。终端状态栏只显示文本，下次输出时读取生效词典。 | 与使用同一数据根的 Codex 共用 |

Windows 面板会把解析后的实际文件路径交给记事本。Codex 的路径可能位于应用包的 `LocalCache` 下。启动失败时可复制提示中的路径打开文件。

Codex 和 Claude 设置 `COMMANDLENS_DATA_DIR` 时使用其下的 `rules` 目录。没有 `LOCALAPPDATA` 时默认根目录为用户主目录下的 `CommandLens`。DSH 的 desktop、web 等 profile 各自独立，详见 [DSH 词典说明](../integrations/dsh/README.md)。

- `builtin.md` 是默认副本，首次新装有 223 条。允许修改、增加、删除，或把 `rules` 改成 `[]` 清空全部默认规则。
- `custom.md` 是长期保留个人修改的地方。初始数组为空，块外有一条默认不参与匹配的完整示例。
- 每份文件使用 UTF-8。只保留一个 `json` 围栏块，包含 `"version": 1` 和 `"rules"` 数组。笔记放在围栏外。每份最多 256 KiB。程序维护 `rules-state.json` 保存上次有效规则，`builtin.version` 记录已交付的默认词典版本，无需手动编辑。

## 添加与覆盖规则

两条规则的 ID 不同且都能匹配时，子命令更具体的规则优先。匹配程度相同则优先使用自定义规则。

打开 `custom.md`，把空的 `rules` 数组替换为下方数组。已有规则时只追加需要的对象，保留原有内容，用逗号分隔，最后一条不加逗号。同一文件内不能重复使用 ID。

```json
[
  { "id": "user-project-check", "shell": "any", "command": "project-check", "summary": "运行项目自定义检查" },
  { "id": "git-status", "shell": "any", "command": "git", "subcommand": "status", "summary": "查看项目当前改动" },
  { "id": "ps-get-content", "shell": "powershell", "command": "Get-Content", "summary": "读取项目文本", "parameters": { "-Path": "文件路径", "-Tail": "末尾行数" } }
]
```

保存后点一次“重新加载”，核对以下说明。

- `project-check` → “运行项目自定义检查”
- `git status` → “查看项目当前改动”
- `Get-Content -Path notes.txt -Tail 5` → “读取项目文本，路径「notes.txt」，读取末尾 5 行”。

**用户规则可以使用相同 `id` 覆盖内置规则，覆盖方式是整条规则替换。** 原规则的 `parameters`、`switches` 等字段不会自动逐项补回；如果还需要它们，要在覆盖规则里保留。删除自定义覆盖并重新加载，即可恢复当前默认文件中的同 ID 规则。默认文件里也已删除的规则不会恢复。

## 规则字段

| 字段 | 是否必填 | 写法与作用 |
| --- | --- | --- |
| `id` | 必填 | 规则的唯一编号，用于区分和覆盖规则，例如 `ps-get-content`。1～64 个字母、数字、点、下划线、连字符，首位为字母或数字；同一规则数组内唯一。新增建议用 `user-` 前缀。 |
| `shell` | 必填 | 适用的 Shell：`powershell`、`pwsh`、`bash` 或 `any`；`any` 表示不限家族。`pwsh`／`powershell` 归入同一家族，不筛选 5.1／7。 |
| `command` | 必填 | 要匹配的单个命令名，例如 `Get-Content`、`git`；不填写整条命令、参数或正则。 |
| `subcommand` | 选填 | 命令下更具体的动作或序列，例如 `status`、`worktree list`；更具体的子命令优先。省略时按命令名匹配。 |
| `summary` | 必填 | 动作的基本中文说明，1～240 字符，例如“读取文件文本内容”。 |
| `parameters` | 选填 | 需要携带值的参数及说明，写成对象，例如 `{"-Tail":"末尾行数"}`。登记后使用引擎已有的参数解释能力；这里的说明文字不会自动成为任意输出模板。 |
| `switches` | 选填 | 通常只表示开启某种行为的无值开关，写成字符串数组，例如 `["-Raw", "-Recurse"]`，按已有开关解释能力显示。 |
| `effects` | 选填 | 操作可能产生的影响，写成说明数组，例如 `["写入或覆盖文件"]`，显示在“可能导致”中；不支持任意条件表达式。 |
| `examples` | 选填 | 留给人或测试参考的命令例子，写成字符串数组，例如 `["git status --short"]`；不自动执行或参与匹配。 |

PowerShell 命令匹配忽略大小写，Bash 保留大小写语义。新增命令规则不改变赋值、here-string 等语法解析能力。

## 改完后怎样确认

重新加载成功后，检查已有和新记录是否显示预期说明。原文完整、Shell 已知的终端命令可以重算。截断、未知 Shell 和原生文件操作保留原有处理方式。默认规则经过手工改写后，部分专门的解释逻辑会让位于你的说明。

两份文件校验通过后才一起生效。任何一份为空白、JSON 损坏、ID 重复或字段错误，都会提示位置和原因。按提示修复后再点“重新加载”。上次有效结果可跨进程保留，首次就出错时会提示暂无有效规则。

初始化后删除整个 `builtin.md` 相当于零条默认规则，再次打开只创建空模板。`custom.md` 丢失会报错，可在原路径恢复文件。如需从空词典开始，在原位置新建 `custom.md`，仅写入以下三行。

```json
{"version": 1, "rules": []}
```
