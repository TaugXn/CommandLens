# DSH 词典

在“命令透镜”侧栏点“打开规则文件”，选择“打开默认规则文件”或“打开自定义规则文件”。DSH 在宿主电脑上调用文本编辑器。保存后点旁边的“重新加载”，当前会话中可重算的已有命令也会更新。

文件位于 `<DSH_HOME>/profiles/<profile>/command-lens/`。Windows 默认桌面目录是 `%USERPROFILE%\.dsh\profiles\desktop\command-lens\`。web 等 profile 各自独立。首次初始化且没有 `custom.md` 时，程序会保留旧 `rules.md`，将其中的规则和笔记迁入 `custom.md`。

- `builtin.md` 是可编辑的默认副本，允许删除任意条目。设为 `"rules": []` 可清空默认词典。整份文件删除后按空词典处理，再次打开会创建空模板。
- `custom.md` 初始为空，示例不生效。跨文件同 ID 整条覆盖，删除覆盖后恢复默认文件中仍存在的条目。文件丢失时请在原路径恢复后重新加载。

两份文件都只保留一个 JSON 围栏块，笔记写在外面。以下内容用于自定义文件，已有规则时只追加所需对象。

```json
{
  "version": 1,
  "rules": [
    {
      "id": "user-project-check",
      "shell": "any",
      "command": "project-check",
      "summary": "运行项目自定义检查"
    },
    {
      "id": "git-status",
      "shell": "any",
      "command": "git",
      "subcommand": "status",
      "summary": "查看项目当前改动"
    }
  ]
}
```

保存并重新加载后，`project-check` 显示“运行项目自定义检查”，`git status` 显示“查看项目当前改动”。同一文件内重复 ID、空白文件或格式错误都会阻止切换，修正后重试。重启后仍可读取上次有效结果。

升级后首次加载会完整覆盖 `builtin.md`，已有 `custom.md` 保持原样。要长期修改默认解释，请把整条规则复制到自定义文件的 `rules` 数组，保留同一个 `id`。
