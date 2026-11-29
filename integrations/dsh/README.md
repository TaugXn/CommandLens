# DSH 用户规则

在会话右侧的“命令透镜”中点击“规则文件”，在 DSH 所在电脑上打开规则文件进行编辑。
在唯一的 JSON 围栏块中编辑 `rules` 数组，保存后点击“重新加载”。当前会话中的已有命令也会重新解释。

文件保存在 DSH 当前 profile 的 `command-lens/rules.md`，与插件安装目录分开。
desktop、web 等 profile 各自保存规则。重新安装或升级插件保留这个文件，随包词典正常更新。
Windows 桌面端默认路径为 `%USERPROFILE%\.dsh\profiles\desktop\command-lens\rules.md`；使用 web profile 时将 `desktop` 换为 `web`。设置了 `DSH_HOME` 时，路径位于该目录的 `profiles/<profile>/command-lens/rules.md`。

初始文件的规则数组为空。以下内容演示新增一个命令，以及按相同 ID 覆盖随包的 `git-status` 规则：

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

规则字段和匹配方式见仓库 README 的规则字段表。用户文件只保存自己的规则；相同 ID 优先使用用户规则，删除覆盖规则后重新加载即可恢复随包说明。
文件有格式错误时显示文件位置和错误，本次运行继续使用上次成功加载的规则；重启后首次加载失败则使用随包词典。修正并保存后再次重新加载即可。
