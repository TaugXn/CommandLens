import { tarToOutput } from "./command-specific.mjs";
import { scriptOperation } from "./script-input.mjs";
import { findBalancedExpression, powerShellSubstitutions, powerShellStructure, powerShellAssignment, tokenizePowerShell } from "./powershell.mjs";

const leafName = value => value?.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || value;
const line = (label, title, detail, effects = [], priority = 0) => ({
  label, title: title.trim(), summary: `${label} ${title.trim()}`, summaryLines: Array.isArray(detail) ? detail : [detail || `${label} ${title}`], effects, priority,
});

function readOperation(step, select) {
  const a = step.options;
  const path = a.get("-literalpath", "-path") || a.positions[0];
  if (!path || a.unknown || a.positions.length > 1 || select?.unknown || select?.positions.length || a.has("-raw") && select) return;
  if (select?.has("-first") && select.has("-last")) return;
  const head = a.get("-totalcount", "-head", "-first") ?? select?.get("-first");
  const tail = a.get("-tail") ?? select?.get("-last");
  const skip = select?.get("-skip");
  const range = /^\d+$/.test(skip) && /^[1-9]\d*$/.test(head) && Number.isSafeInteger(+skip + +head) && !a.has("-readcount","-asbytestream","-tail","-totalcount") && !select.has("-last")
    ? ' 第 ' + (+skip+1) + ' 至 ' + (+skip + +head) + ' 行' : (skip ? ` 跳过前 ${skip} 行后` : "") + (head ? ` 前 ${head} 行` : tail ? ` 末尾 ${tail} 行` : "");
  const extra = [a.has("-wait") && "等待新增内容", a.has("-raw") && "整体读取", a.get("-encoding") && `使用 ${a.get("-encoding")} 编码`].filter(Boolean);
  const target = !a.has("-literalpath") && /[*?[]/.test(path) ? `匹配 ${path} 的文件` : path;
  return { ...line("读取", leafName(path) + range, [`读取 ${target}${range}`, ...extra].join("，")), path, range, step };
}

// Keep the short action independent of the detailed sentence, including for aliases.
function searchWords(patterns, fixed) {
  if (patterns.some(p=>!p)) return "";
  const parts = fixed ? patterns : patterns.flatMap(p=>p.split("|"));
  if (parts.length > 3) return "";
  const words = parts.map(p=>{
    if (fixed) return "“" + p + "”";
    if (p === "^## ") return "二级标题";
    if (p === "^\\d\\. ") return "以一位数字、英文句点和空格开头的行";
    const heading = /^\^## ([\p{L}\d -]+)$/u.exec(p);
    if (heading) return "以“" + heading[1] + "”开头的二级标题";
    if (/^\^[\p{L}\d _-]+$/u.test(p)) return "以“" + p.slice(1) + "”开头的行";
    if (/^[\p{L}\d_； /:-]+(?:\\\.[\w-]+)*$/u.test(p)) return "“" + p.replaceAll("\\.",".") + "”";
  });
  return words.every(Boolean) ? words.join("或") : "";
}

function single(step, result, source, ctx) {
  const { options: a, ruleId: id } = step;
  if (!a) return { ...result, label: "终端", title: result.summary, priority: result.effects.length ? 3 : 0 };
  const { positions: p, get, has } = a;
  const [x, y] = p;
  const name = get("-literalpath", "-path", "-filepath") ?? x;
  const file = leafName(name);
  const where = file || "当前文件夹";
  const all = p.join("、");
  const names = p.map(leafName).join("、");
  const recursive = has("-recurse", "-r", "-R", "--recursive");
  const preview = has("-whatif", "--dry-run") || id.startsWith("ps-") && step.args.some(t => !t.quoted && /^-whatif(?::\$true)?$/i.test(t.raw)) || ["git-rm", "git-mv", "git-clean", "git-add", "git-push"].includes(id) && has("-n");
  const show = (label, title, rank = 1, detail = result.summaryLines, effects = result.effects) => {
    detail = Array.isArray(detail) ? detail.slice() : [detail || `${label} ${title}`];
    if (["ps-remove-item","ps-set-content"].includes(id) && get("-literalpath") && /[*?\[]/.test(name)) {
      title += "（按原名）";
      detail.push("按原名处理，不展开通配符");
    }
    if (a.dynamic.has("-whatif")) {
      title += "（是否仅预演取决于参数）";
      detail = detail.map(t => "仅在未启用预演时，" + t);
      effects = effects.map(t => "未启用预演时，" + t);
    }
    if ((id === "git-rm" && has("--cached")) || (id === "bash-touch" && has("-c","--no-create"))) effects = [];
    if (id === "git-tag" && has("-f","--force") && label === "新建") title += "（覆盖同名标签）";
    if (id === "git-pull" && has("--no-commit")) detail = [...detail, "需要合并提交时先停下，不自动提交"];
    if (id === "git-clone" && has("--bare","--mirror")) detail = [...detail, has("--mirror") ? "镜像克隆，不创建工作区" : "不创建工作区"];
    if (id === "git-clone" && has("--recursive","--recurse-submodules") && !has("--bare","--mirror")) detail = [...detail, "同时获取子模块"];
    if (id === "git-commit" && has("--allow-empty")) detail = [...detail, "允许没有文件改动的提交"];
    if (id === "git-ls-tree" && has("--name-only")) detail = [...detail, "只显示路径"];
    if (id === "git-mv" && has("-f","--force")) title += "（可能覆盖）";
    if (id === "git-checkout" && has("-f","--force") && !a.paths.length) title += "（丢弃冲突改动）";
    if (id === "git-worktree-remove" && has("-f","--force")) title += "（可能删除未提交内容）";
    if (id === "git-merge" && has("--ff-only")) detail = [...detail, "仅在可以快进时合并"];
    if (id === "git-restore" && has("--patch","-p")) title += "（逐段选择）";
    if (id === "ps-get-child-item" && has("-force") && has("-file","-directory")) detail = [...detail, "包含隐藏项"];
    if (id === "ps-get-command" && get("-module")) detail = [...detail, "仅在模块 " + get("-module") + " 中查找"];
    if (id === "ps-get-command" && get("-commandtype")) detail = [...detail, "仅查找 " + get("-commandtype") + " 类型"];
    if (["ps-get-variable","ps-set-variable"].includes(id) && get("-scope")) detail = [...detail, "范围 " + get("-scope")];
    if (id === "ps-push-location" && get("-stackname")) detail = [...detail, "将当前位置保存到 " + get("-stackname")];
    if (id === "ps-wait-process" && get("-timeout")) detail = [...detail, `最多等待 ${get("-timeout")} 秒`];
    if (id === "ps-import-module" && has("-force")) detail = [...detail, "已加载时重新加载"];
    if (id === "ps-convertto-json" && has("-compress")) detail = [...detail, "输出紧凑格式"];
    if (id === "ps-out-string" && has("-stream")) detail = [...detail, "逐行输出文本"];
    if ((id === "ps-write-host" && has("-nonewline")) || (id === "bash-echo" && has("-n"))) detail = [...detail, "末尾不换行"];
    if (id === "ps-compare-object" && has("-includeequal","-excludedifferent")) detail = [...detail, has("-excludedifferent") ? "排除不同的条目" : "也列出相同的条目"];
    if (id === "bash-rm" && has("-i","--interactive")) detail = [...detail, "删除前询问是否确认"];
    if (id === "git-blame" && has("-w")) detail = [...detail, "忽略空白差异"];
    if (id === "git-describe" && has("--always")) detail = [...detail, "找不到合适的名称时显示简短提交编号"];
    if (id === "uv-add" && has("--no-sync")) detail = [...detail, "不更新项目环境"];
    if (id === "uv-run" && has("--no-sync")) detail = [...detail, "不先同步项目环境"];
    if (id === "ps-start-process" && get("-workingdirectory")) detail = [...detail, "工作目录 " + get("-workingdirectory")];
    if (id === "ps-start-process" && get("-verb")?.toLowerCase() === "runas") {
      title += "（请求管理员权限）";
      detail = [...detail, "请求以管理员身份运行"];
    }
    if (id === "ps-get-help" && has("-examples")) detail = [...detail, "只显示用法示例"];
    if (id === "ps-get-child-item" && get("-depth")) detail = [...detail, `最多向下查看 ${get("-depth")} 层`];
    if (id === "git-diff" && has("--check") && has("--cached","--staged")) detail = ["检查准备提交的改动中的空白错误 " + all];
    if (id === "git-apply" && has("--apply") && has("--check","--stat","--numstat","--summary")) {
      detail = [`检查并尝试应用补丁 ${all}`];
      effects = ["可能修改文件"];
    }
    if (id === "git-apply" && has("--cached") && rank > 2) effects = ["只修改暂存区"];
    if (id === "git-push" && has("--force","-f","--force-with-lease")) title += "（可能覆盖远程改动）";
    if (id === "git-clean" && has("-x","-X")) title += has("-X") ? "（仅忽略项）" : "（含忽略项）";
    if (id === "git-fetch" && has("--prune")) title += "（清理已失效的远程分支记录）";
    if (id === "git-stash-push" && has("-u","--include-untracked","-a","--all")) detail = [...detail, has("-a","--all") ? "包括未跟踪和已忽略的文件" : "包括未跟踪的文件"];
    if (id === "git-stash-push" && has("--keep-index")) detail = [...detail, "保留已暂存的改动"];
    if (id === "ps-set-clipboard" && !has("-append")) title += "（替换原内容）";
    if (id === "bash-rm" && has("-i","--interactive")) title += "（确认后删除）";
    if (!preview && a.dynamic.has("-confirm")) {
      title += "（是否需要确认取决于参数）";
      detail.push("是否要求确认取决于参数");
    }
    if (!preview && id.startsWith("ps-") && has("-confirm")) {
      title += "（需确认）";
      detail = detail.map(t => "经确认后，" + t);
    }
    if (id === "ps-new-item" && has("-force") && get("-itemtype")?.toLowerCase() === "file") {
      title += "（可能覆盖）";
      detail = [...detail, "同名文件可能被覆盖"];
    }
    if (["ps-copy-item","ps-move-item"].includes(id) && has("-force")) title += "（可能覆盖）";
    if (id === "ps-compress-archive" && has("-update")) title += "（更新压缩包）";
    if (id === "bash-gzip" || id === "bash-gunzip") {
      if (has("-k","--keep","-c","--stdout")) {
        effects = [];
        detail = [`${label} ${all}，${has("-c","--stdout") ? "输出处理结果，" : ""}保留原文件`];
      }
    }
    if (id === "python-venv" && !has("--clear")) effects = [];
    if (id === "bash-mktemp" && has("-d")) effects = [];
    if (preview) title = title.replace(/（可能覆盖(?:远程改动)?）$/, "");
    if (id === "ps-rename-item") effects = [];
    if (["uv-venv","python-venv"].includes(id) && has("--clear")) title += "（清空原环境）";
    if (id === "git-switch" && has("--discard-changes")) title += "（丢弃本地改动）";
    const op = line((preview ? "模拟" : "") + label, title, detail, effects, rank);
    if (id.startsWith("git-") && id !== "git-version") {
      for (const override of a.overrides) op.summaryLines.push("仅本次 Git 调用使用临时配置 " + override);
      const scopes = [["仓库目录", a.globalDirectory], ["Git 数据目录", get("--git-dir")], ["工作目录", get("--work-tree")]];
      for (const [scope, dir] of scopes) {
        if (dir && !op.summaryLines.some(s => s.includes(scope + " " + dir) || s.includes(scope + "「" + dir + "」"))) {
          op.summaryLines = [...op.summaryLines, scope + " " + dir];
        }
      }
    }
    if (preview) {
      op.effects = effects.filter(e => /访问|联系|发送依赖信息/.test(e));
      op.summaryLines = op.summaryLines.map(t => `仅预演：${t.replace(/^仅预演：|，仅预演/g, "")}，不会实际${label}`);
    }
    return op;
  };
  const target = file || "指定文件";
  const obj = all || "当前项目";
  const value = get("-name", "-id") || all;
  const output = get("-outfile", "-o", "--output");
  const pack = all || (get("-r", "--requirement") ? `${get("-r", "--requirement")} 中的依赖` : "项目依赖");
  const git = a.globalDirectory ? leafName(a.globalDirectory) : "项目";
  const fixed = {
    "ps-get-location": ["查看", "当前所在文件夹"], "bash-pwd": ["查看", "当前所在文件夹"],
    "ps-pop-location": ["返回", "上次保存的位置"], "ps-get-member": ["查看", "数据类型、属性和可用操作"],
    "ps-out-string": ["转换", "显示结果为文本"], "ps-convertfrom-json": ["解析", "JSON 文本"],
    "ps-convertto-json": ["生成", "JSON 文本"], "ps-get-clipboard": ["读取", "剪贴板内容"],
    "ps-set-clipboard": [has("-append") ? "追加" : "写入", "剪贴板内容", 3],
    "ps-get-computerinfo": ["查看", get("-property") || all || "本机系统和硬件信息"],
    "ps-get-executionpolicy": ["查看", "PowerShell 脚本执行限制"], "git-version": ["查看", "Git 版本"],
    "git-rev-parse-show-toplevel": ["查看", "Git 项目所在文件夹"], "git-remote-v": ["查看", "远程仓库地址"],
    "git-worktree-list": ["查看", "Git 工作目录和分支"], "git-stash-list": ["查看", "临时保存的改动"],
    "bash-mktemp": ["新建", has("-d", "--directory") ? "临时文件夹" : "临时文件", 3],
    "bash-ps": ["查看", has("-e", "-A") ? "所有进程" : "进程信息"],
    "pip-check": ["检查", "Python 包之间的依赖冲突"], "pip-freeze": ["列出", "Python 包及版本"],
    "pip-list": ["查看", "已安装的 Python 包"], "npm-outdated": ["检查", "哪些依赖有新版本"],
    "npm-test": ["运行", "项目测试"], "npm-audit": [x === "fix" ? "修复" : "检查", "项目依赖中的安全漏洞", x === "fix" ? 4 : 1],
    "uv-tree": ["查看", "Python 项目依赖关系"],
  };
  if (id === "tsc" && has("--version","-v","--help","-h")) return show("查看", has("--version","-v") ? "TypeScript 版本" : "TypeScript 帮助");
  if (id === "ps-get-location" && has("-stack","-stackname")) return show("查看", (get("-stackname") || "当前") + " 保存的文件夹列表", 1, null);
  if (fixed[id]) return show(...fixed[id]);
  switch (id) {
    case "ps-get-child-item": case "bash-ls":
      if (id==="ps-get-child-item" && /^[\w-]{2,}:/.test(name)) {
        const items = /^env:/i.test(name) ? "环境变量" : /^(HKCU|HKLM):/i.test(name) ? "注册表子项" : "子项";
        return show("查看",name+" 中的"+items,1,null);
      }
      return show("查看", where + (recursive ? " 及子文件夹" : "") + (has("-file") ? "中的文件" : has("-directory") ? "中的文件夹" : "中的内容") + (get("-filter") ? `（${get("-filter")}）` : ""));
    case "bash-cat":
      if (has("-n","-b","--number","--number-nonblank")) return show("读取", (names || "输入文本") + "（显示行号）", 1, `读取 ${all || "输入文本"}，${has("-b","--number-nonblank") ? "只给非空行编号" : "给每行编号"}`);
      return show("读取", names || "输入内容", 1, "读取 " + (all || "输入内容"));
    case "ps-get-content":
      return readOperation(step) ?? show("读取", names || file || "输入内容");
    case "ps-set-content": case "ps-add-content": case "ps-out-file": case "ps-export-csv": case "ps-tee-object": case "bash-tee": {
      if (id === "ps-tee-object" && get("-variable")) return show("保存", `结果到变量 ${get("-variable")}`);
      const append = id === "ps-add-content" || has("-append", "-a", "--append");
      const protect = has("-noclobber");
      const suffix = append ? "" : protect ? "（仅新建）" : "（同名时覆盖）";
      const format = id === "ps-export-csv" ? "CSV " : "";
      const to = id === "bash-tee" ? all : name;
      if (!to) return show(append ? "追加" : "写入", "指定文件" + suffix, 5);
      const from = source ? ` ${source} 中的数据` : get("-value") || y ? `文本“${get("-value") || y}”` : "输入内容";
      const detail = `将${from}${append ? "追加到" : "写入"}${format ? " " + format : ""}文件 ${to}${append ? " 的末尾" : protect ? "，保留已有文件" : "，同名时覆盖原内容"}`;
      const extra = [get("-delimiter") && `分隔符 ${get("-delimiter")}`, get("-encoding") && `编码 ${get("-encoding")}`, has("-nonewline") && "不加换行", /tee/.test(id) && "同时输出结果"].filter(Boolean);
      const op = show(append ? "追加" : "写入", (id === "bash-tee" ? names : target) + suffix, 5, [detail, ...extra].join("，"), []);
      if (!preview) op.fileEffect = (a.dynamic.has("-whatif") ? "未启用预演时，" : "") +
        (append ? "可能追加到 " : protect ? "可能创建 " : "可能写入或覆盖 ") + to;
      return op;
    }
    case "ps-remove-item": case "bash-rm":
      return show("删除", (p.length > 1 ? names : target) + (recursive ? " 及全部内容" : ""), 7, result.summaryLines, []);
    case "ps-clear-content": return show("清空", target + " 的内容", 6);
    case "ps-copy-item": case "ps-move-item": case "ps-rename-item": case "bash-mv": case "bash-cp": case "git-mv": {
      const copy = id === "ps-copy-item" || id === "bash-cp";
      const rename = id === "ps-rename-item";
      const dest = get("-destination", "-newname", "-t", "--target-directory") || p.at(-1);
      if (!name || !dest || name === dest) break;
      const from = p.length > 2 ? p.slice(0,-1).join("、") : name;
      const same = leafName(from) === leafName(dest);
      const title = `${same ? from : leafName(from)} ${rename ? "为" : "到"} ${same ? dest : leafName(dest)}`;
      return show(copy ? "复制" : rename ? "重命名" : "移动", title + (recursive ? "（含子文件夹）" : ""), 5, result.summaryLines,
        id === "ps-move-item" && !has("-force") ? [] : result.effects);
    }
    case "ps-test-path": return show("检查", `${target} ${has("-isvalid") ? "路径格式是否有效" : "是否存在"}`);
    case "ps-get-command": case "bash-command-v": return show("查找", `${value || "可用命令"} 的位置`, 1, `查找 ${value || "可用命令"} 的位置和命令信息`);
    case "ps-select-string": case "rg": case "bash-grep": case "git-grep": {
      const list = has("--files");
      let patterns = a.all("-pattern", "-e", "--regexp");
      if (id === "ps-select-string" && patterns.length === 1) {
        const start = step.args.findIndex(t=>!t.quoted && /^-pattern$/i.test(t.raw));
        const raw = step.args.slice(start+1).map(t=>t.raw).join(" ");
        const array = start >= 0 && /^((?:'[^']*'|"[^"$\x60]*"|\w+)(?:\s*,\s*(?:'[^']*'|"[^"$\x60]*"|\w+))+)(?=\s+-|$)/.exec(raw);
        if (array) patterns = [...array[1].matchAll(/'([^']*)'|"([^"]*)"|(\w+)/g)].map(m=>m[1] ?? m[2] ?? m[3]);
      }
      const pattern = patterns.join("、") || x;
      const targets = p.slice(list || has("-pattern", "-e", "--regexp") ? 0 : 1);
      const paths = get("-path", "-literalpath") || (id === "ps-select-string" && patterns.length > 1 ? null : targets.join("、")) || source;
      const scope = paths || (["ps-select-string","bash-grep"].includes(id) ? "输入内容" : "项目");
      const globs = a.all("-g", "--glob");
      const shortScope = !get("-path","-literalpath") && targets.length > 1 ? targets.length + " 个路径" : leafName(scope);
      const fixed = has("-simplematch","-F","--fixed-strings");
      const words = searchWords(patterns.length ? patterns : [pattern],fixed);
      const invert = has("-v","--invert-match","-notmatch");
      const mode = has("-q","-quiet") ? "检查" : has("-c","--count") && id !== "git-grep" && !has("-l","--files-with-matches") ? "统计" : "搜索";
      const suffix = mode === "统计" ? "的匹配行数" : mode === "检查" ? "（静默）" : "";
      const detail = [list ? "列出 " + scope + " 中可搜索的文件" : "在 " + scope + " 中" + (words ? "查找" + words : "搜索")];
      for (const exclude of [true,false]) {
        const rules = globs.filter(g=>g.startsWith("!") === exclude).map(g=>{
          const file = g.replace(/^!?(?:\*\*\/)?/,"");
          return /^\*\.[\w-]+$/.test(file) ? "以 " + file.slice(1) + " 结尾的文件" : /[*?[\]/]/.test(file) ? "匹配「" + file + "」的路径" : "名为 " + file + " 的文件";
        });
        if (rules.length) detail.push((exclude ? "排除" : "只搜索") + rules.join("和"));
      }
      if (id === "git-grep" && has("--cached")) detail.push("仅搜索准备提交的内容");
      if (get("-context")) detail.push("同时显示匹配位置附近的行，范围 " + get("-context"));
      if (has("-list")) detail.push("每个文件只取第一次匹配");
      if (fixed) detail.push("按字面文本匹配");
      if (invert) detail.push("仅保留不匹配的行");
      if (has("-i","--ignore-case") || !fixed && pattern?.startsWith("(?i)")) detail.push("忽略大小写");
      if (has("-casesensitive")) detail.push("区分大小写");
      if (mode === "检查") detail.push("静默判断是否匹配");
      else if (has("-l","--files-with-matches")) detail.push("只显示匹配的文件名");
      else if (mode === "统计") detail.push("按文件统计匹配行数");
      else if (!list && !invert && ["rg","bash-grep"].includes(id)) detail.push("显示匹配的行");
      if (has("-n","--line-number")) detail.push("显示行号");
      if (recursive) detail.push("包含子目录");
      for (const [flag, meaning] of [["-C","前后"],["--context","前后"],["-B","前"],["-A","后"]]) {
        if (get(flag)) detail.push("同时显示匹配行" + meaning + " " + get(flag) + " 行");
      }
      if (get("--max-columns","-M")) detail.push("超过 " + get("--max-columns","-M") + " 字节的行省略正文");
      if (list) return show("列出", shortScope + " 中的可搜索文件" + (globs.length ? "，" + detail[1] : ""), 2, [detail.join("，")]);
      if (!pattern) break;
      const op = show(mode, shortScope + (invert ? words ? " 中不含" + words : " 中未匹配的行" : words ? " 中的" + words : "") + suffix, 2, [detail.join("，")]);
      const focus = { name:shortScope, path:paths, words, suffix };
      return { ...op, search: true, focus };
    }
    case "ps-set-location": case "ps-push-location": case "bash-cd":
      if (id === "ps-push-location" && !name) return show("保存","当前位置",1,null);
      if (id === "bash-cd" && step.args[0]?.value === "-") return show("返回","上一次所在目录",1,null);
      if (!name && !step.args.length && id === "ps-set-location" && ctx.variant !== "pwsh") return show("切换","位置（未指定路径，行为取决于 PowerShell 版本）",1,null);
      if (!name && !step.args.length) return show("返回","用户主目录",1,null);
      if (id.startsWith("ps-") && /^env:/i.test(name)) return show("切换","到环境变量位置 " + name,1,null);
      if (id.startsWith("ps-") && /^(?:HKCU:|HKLM:|Registry::)/i.test(name)) return show("切换","到注册表位置 " + name,1,null);
      if (id.startsWith("ps-") && /^[\w-]{2,}:/i.test(name)) return show("切换","到位置 " + name,1,null);
      return show("进入",where);
    case "ps-get-process": case "ps-stop-process": case "ps-wait-process":
      if (id!=="ps-wait-process" && get("-id")) return show(id==="ps-stop-process" ? "结束" : "查看","ID 为 " + get("-id") + " 的进程",id==="ps-stop-process"?6:1,null);
      if (id==="ps-get-process" && ctx.variant==="pwsh" && step.args.some(t=>/^-computername$/i.test(t.value))) return show("查看","远程进程（此版本不支持 ComputerName）",1,null);
      return show(id === "ps-stop-process" ? "结束" : id === "ps-wait-process" ? "等待" : "查看", `${value || "正在运行的"} 进程`, id === "ps-stop-process" ? 6 : 1);
    case "ps-new-item": return show("新建", (get("-itemtype")?.toLowerCase() === "directory" ? "文件夹 " : "") + (get("-name") || target), 4);
    case "ps-get-item": case "ps-get-itemproperty": case "bash-stat":
      if (id === "ps-get-itemproperty" && get("-name")) return show("查看", target + " 的属性 " + get("-name"), 1, `查看 ${name || "指定对象"} 的属性 ${get("-name")}`);
      return show("查看", target + " 的属性");
    case "ps-invoke-expression": return show("执行", "PowerShell 表达式", 3);
    case "ps-interpreter": case "ps-pwsh": return show("运行", leafName(get("-file", "-f")) || "PowerShell 命令", 3);
    case "ps-resolve-path": case "bash-realpath": return show("查看", target + (has("-relative") ? " 的相对路径" : " 的完整路径"));
    case "ps-join-path": return show("拼接", `${name || "指定路径"} 和 ${get("-childpath") || p[name === x ? 1 : 0] || "子路径"}`);
    case "ps-split-path":
      if (has("-isabsolute")) return show("检查", target + " 是否为绝对路径", 1, `检查 ${name || "指定路径"} 是否为绝对路径`);
      if (has("-qualifier","-noqualifier")) return show("提取", `${name || "路径"} 的${has("-qualifier") ? "盘符或驱动器名" : "去除驱动器名后的部分"}`, 1, null);
      return show("提取", `${name || "指定路径"} 的${has("-leaf") ? "末尾名称" : "上级文件夹"}`);
    case "bash-basename": case "bash-dirname": return show("提取", `${name || "指定路径"} 的${id === "bash-basename" || has("-leaf") ? "末尾名称" : has("-extension") ? "扩展名" : "上级文件夹"}`);
    case "ps-write-host": case "ps-write-output": case "ps-write-warning": case "bash-echo": case "bash-printf":
      if (id==="ps-write-host" && x) return show("显示","文本",0,"在终端显示“" + p.join(" ") + "”");
      if (id === "bash-printf" && get("-v")) return show("保存", "格式化文本到变量 " + get("-v"), 3);
      return show("显示", id === "ps-write-warning" ? "警告信息" : "文本", 0);
    case "ps-get-filehash": case "bash-sha256sum": return show(has("-c","--check") ? "核对" : "计算", `${target} 的 ${get("-algorithm") || "SHA256"} 校验值`);
    case "ps-compare-object": case "bash-diff": return show("比较", `${get("-referenceobject") || x || "原内容"} 与 ${get("-differenceobject") || y || "新内容"}`);
    case "ps-select-object": {
      if (get("-last") && (get("-first") || get("-skip"))) {
        const range = [get("-skip") && "跳过 " + get("-skip") + " 项", get("-first") && "取前 " + get("-first") + " 项", "取末尾 " + get("-last") + " 项"].filter(Boolean).join("，");
        return show(get("-skip") ? "跳过" : "选取",range.replace(/^(?:跳过 |取)/,""),2,range);
      }
      if (get("-skip") && get("-first")) {
        const range = get("-skip") + " 项，再取前 " + get("-first") + " 项";
        return show("跳过",range,2,"先跳过 " + range);
      }
      const range = /^-index\s+\((\d+)\.\.(\d+)\)$/i.exec(step.args.map(t=>t.raw).join(" "));
      const index = get("-index") || range && range[1] + " 至 " + range[2];
      if (index) return show("选取", "索引 " + index, 1, "按从零开始的索引选取 " + index);
      const fields = get("-property") || p.join("");
      if (fields && !get("-expandproperty")) {
        const names = /^LineNumber,Line$/i.test(fields) ? "行号和行内容" : /^[\w.,]+$/.test(fields) ? fields.replaceAll(",", "、") : "指定字段";
        const range = get("-first") ? "，只取前 " + get("-first") + " 项" : "";
        return show("选取", names + range, 1, "保留" + names + range);
      }
      return show("选取", get("-first") ? `前 ${get("-first")} 项` : get("-last") ? `末尾 ${get("-last")} 项` : get("-property","-expandproperty") || all || "指定内容");
    }
    case "ps-where-object": return show("筛选", `${get("-property") || x || ""} 符合条件的条目`);
    case "ps-foreach-object": return show("处理", "每一项");
    case "ps-sort-object":
      if (has("-unique")) return show("排列", (get("-property") || all || "输入内容") + "（去重）", 1, `按 ${get("-property") || all || "内容"} ${has("-descending") ? "从大到小" : "从小到大"}排列，去掉重复项`);
      return show("排列", `${get("-property") || all || "输入内容"}（${has("-descending") ? "从大到小" : "从小到大"}）`);
    case "ps-group-object":
      if (has("-noelement")) return show("分组", `按 ${get("-property") || all || "相同值"} 计数`, 1, `按 ${get("-property") || all || "相同值"} 分组，不列出组内各项`);
      return show("按", (get("-property") || all || "相同值") + " 分组",1,null);
    case "ps-measure-object": {
      const kinds = [["-line","行数"],["-word","词数"],["-character","字符数"],["-sum","合计"],["-average","平均值"],["-minimum","最小值"],["-maximum","最大值"]];
      const metrics = kinds.filter(([flag]) => has(flag)).map(([,noun]) => noun);
      const title = (get("-property") || all || (has("-line","-word","-character") ? "文本" : "条目")) + (metrics.join("、") || "数量");
      return show("统计", title, 1, metrics.length > 1 || has("-line","-word","-character","-minimum","-maximum") ? null : result.summaryLines);
    }
    case "ps-format-table": case "ps-format-list": return show("显示", `${get("-property") || all || "数据"}${id.endsWith("table") ? " 表格" : " 列表"}`);
    case "ps-import-csv": return show("读取", target + " 表格");
    case "ps-get-help":
      if (has("-online")) return show("打开", value + " 的在线帮助", 2, "用浏览器打开 " + value + " 的帮助页面", ["访问网络"]);
      return show("查看", value + " 的帮助");
    case "ps-get-alias":
      if (get("-definition")) return show("查看", get("-definition") + " 的别名", 1, null);
      return show("查看", value + " 对应的命令", 1, `查看别名 ${value} 对应的命令`);
    case "ps-get-variable": return show("查看", "变量 " + value + " 的值",1,null);
    case "ps-set-variable": return show("设置", "变量 " + value);
    case "ps-get-date": return show("查看", get("-date") || x || "当前日期和时间");
    case "ps-get-module": return show("查看", (has("-listavailable") ? "可用的" : "已加载的") + " PowerShell 模块 " + value);
    case "ps-import-module": return show("加载", value + " 模块", 3);
    case "ps-start-process": return show("启动", target, 3);
    case "ps-start-sleep": return show("等待", get("-milliseconds") ? `${get("-milliseconds")} 毫秒` : `${get("-seconds") || x || "指定的"} 秒`);
    case "ps-get-service":
      if (get("-displayname")) return show("查看", "显示名称为 " + get("-displayname") + " 的服务", 1, null);
      return show("查看", (value || "系统") + " 服务的状态",1,null);
    case "ps-test-connection": case "windows-ping": case "ps-test-netconnection":
      return show("检查", `能否连接 ${get("-computername","-targetname") || x || "目标"}${get("-port") ? ":" + get("-port") : ""}`);
    case "ps-invoke-webrequest": case "ps-invoke-restmethod": case "curl": {
      const url = get("-uri","--url") || x || "指定网址";
      const upload = get("-T","--upload-file","-infile");
      if (id === "curl" && has("-I","--head") && !output) return show("查看", url + " 的响应头");
      if (upload) return show("上传", `${leafName(upload)} 到 ${url}`, 6);
      const method = get("-method","-X","--request") || (has("-d","--data","-body","--data-binary","--data-raw","--json","-F","--form") ? "POST" : "GET");
      if (output && output !== "-") {
        if (method.toUpperCase() !== "GET") return show("发送", `${method.toUpperCase()} 请求并写入 ${leafName(output)}（可能覆盖）`, 5);
        return show("下载", `到 ${leafName(output)}（可能覆盖）`, 5);
      }
      return show(method === "GET" ? "访问" : "发送", method === "GET" ? url : `${method} 请求到 ${url}`, method === "GET" ? 2 : 4);
    }
    case "ps-expand-archive": case "ps-compress-archive": return show(id.includes("expand") ? "解压" : "压缩", `${target} 到 ${leafName(get("-destinationpath") || y) || "目标位置"}${has("-force") ? "（允许覆盖）" : ""}`, 4);
    case "ps-get-nettcpconnection": {
      const scope = [get("-localport") && "本地端口 " + get("-localport"), get("-remoteport") && "远程端口 " + get("-remoteport"), get("-state")].filter(Boolean).join("、");
      return show("查看", (scope ? scope + " 的 " : "") + "TCP 连接");
    }
    case "ps-get-ciminstance": return show("查询", get("-classname") || all || "系统信息");
    case "ps-get-psdrive": return show("列出", `${get("-psprovider") || value} 驱动器`);
    case "ps-resolve-dnsname": return show("查询", value + " 的 DNS 记录");
    case "ps-get-netipaddress": return show("查看", `本机 ${get("-addressfamily") || "IP"} 地址`);
    case "git-status": return show("查看", git + (has("-b","-sb","-bs","--branch") ? "分支和文件改动" : "中哪些文件有改动"));
    case "git-diff": {
      const refs = p.slice(0, p.length - a.paths.length);
      const scope = a.paths.length > 1 ? `${a.paths.length} 个路径` : leafName(a.paths[0]);
      if (a.paths.length && refs.length && !has("--check")) return show("查看", `${scope} ${has("--cached","--staged") ? "暂存区" : ""}与 ${refs.join("、")} 的差异`, 2);
      const title = has("--check") ? "改动中的空白错误" : has("--no-index") ? "两个路径的差异" :
        has("--staged","--cached") ? "准备提交的改动" : a.paths.length ? "尚未暂存的改动" : x ? "Git 改动" : "尚未暂存的改动";
      return show(has("--check") ? "检查" : has("--no-index") ? "比较" : "查看", a.paths.length > 1 ? title + "（" + scope + "）" : (a.paths.length ? scope : all) + (x ? " " : "") + title, 2, has("--check") ? "检查改动中的空白错误 " + all : result.summaryLines);
    }
    case "git-log": return show("查看", `${get("-n","--max-count") ? "最近 " + get("-n","--max-count") + " 次" : ""}提交记录${all ? " " + all : ""}`);
    case "git-add":
      if (has("-N","--intent-to-add")) return show("标记", obj + " 为待添加文件", 3, `标记 ${obj} 为待添加文件，不暂存文件内容`);
      return show("暂存", obj + (has("-u","--update") ? " 已跟踪文件的改动" : " 的改动"), 3);
    case "git-commit": return show(has("--amend") ? "修改上次提交" : "提交", get("-m","--message") || (has("--amend") && has("--no-edit") ? "（沿用提交说明）" : "本地改动"), 4);
    case "git-push": return show(...a.action, 6);
    case "git-pull": return show("从", (x || "默认远端") + " 拉取 " + (y || "跟踪分支") + (has("--rebase") ? " 并变基本地提交" : " 并整合到当前分支"),3);
    case "git-fetch": return show("获取", (has("--all") ? "所有远程仓库" : all || "远程仓库") + " 的更新" + (id.endsWith("pull") ? has("--rebase") ? "并变基本地提交" : "并整合到本地" : ""), 3);
    case "git-checkout": case "git-switch": {
      if (a.paths.length) return show("恢复", a.paths.join("、") + "（覆盖本地改动）", 5);
      if (has("--detach")) return show("切换", "到提交 " + (all || "HEAD") + "（脱离分支）", 4);
      const branch = id === "git-switch" ? get("-c","-C","--create","--force-create") : get("-b","-B");
      if (branch && has("-B","-C","--force-create")) return show("切换", `分支 ${branch}（已有时重置）`, 5, `新建或重置分支 ${branch} 后切换${all ? "，起点 " + all : ""}`);
      if (!branch && id==="git-checkout") return show("切换","到 " + (all || "指定目标"),4);
      return show(branch ? "新建并切换" : "切换", `分支 ${branch || all || "指定目标"}`, 4);
    }
    case "git-ls-files": return show("列出", obj + (has("-o","--others") ? " 中未跟踪的文件" : has("-m","--modified") ? " 中已修改的文件" : " 中 Git 跟踪的文件"));
    case "git-check-ignore": return show("检查", obj + " 是否被 Git 忽略");
    case "git-show": return show("查看", (all || "最新提交") + (has("--name-only") ? " 的改动文件名" : has("--stat") ? " 的变更统计" : " 的内容"));
    case "git-blame": return show("查看", names + " 各行的修改记录");
    case "git-reflog":
      if (["delete","expire","drop"].includes(x)) return show("清理", "Git 引用记录 " + p.slice(1).join("、"), 5, `清理 Git 引用记录 ${all}`);
      return show("查看", (x === "show" ? y || "HEAD" : x || "HEAD") + " 的引用变动记录",1,null);
    case "git-merge-base":
      if (has("--is-ancestor") && !y) return show("判断","提交祖先关系（参数不足）",1,null);
      if (has("--is-ancestor")) return show("判断", x + " 是否为 " + y + " 的祖先", 1, `判断 ${x || "前一提交"} 是否为 ${y || "后一提交"} 的祖先`);
      return show("查找", all + " 的最佳共同祖先",1,null);
    case "git-describe": return show("查看", (all || "当前提交") + " 附近的版本标签");
    case "git-init": return show("初始化", obj + " 仓库", 4);
    case "git-clone": return show("下载", `仓库 ${file || "未指定"}${y ? " 到 " + leafName(y) : ""}`, 4);
    case "git-config": return show(...a.action, result.effects.length ? 4 : 1);
    case "git-branch": {
      const [verb, subject] = a.branch;
      if (verb === "查看" && has("--show-current") || verb === "重命名" && y) return show(verb, subject, verb === "查看" ? 1 : 4, null);
      return show(verb, subject, verb === "查看" ? 1 : 5);
    }
    case "git-tag": {
      if (has("--show-current")) return show("查看","当前分支名",1,null,[]);
      if (has("-m","-M") && y) return show("重命名","分支 " + x + " 为 " + y + (has("-M") ? "（允许覆盖同名分支）" : ""),4,null);
      const verb = has("-d","-D","--delete") ? "删除" : !x || has("--list","-l","-r","--remotes","--all","-a") ? "查看" : "新建";
      const scope = id === "git-tag" ? "标签" : has("-a","--all") ? "本地和远程跟踪分支" : has("-r","--remotes") ? "远程跟踪分支" : "分支";
      return show(verb, `Git ${scope} ${all}${has("-M") ? "（允许覆盖同名分支）" : ""}`, verb === "删除" ? 6 : verb === "查看" ? 1 : 4);
    }
    case "git-merge": case "git-rebase": case "git-cherry-pick": case "git-revert": {
      const action = {"git-merge":"合并","git-rebase":"变基","git-cherry-pick":"应用提交","git-revert":"撤销提交"}[id];
      if (has("--abort","--continue")) return show(has("--abort") ? "中止" : "继续", "当前的" + action + "操作", 4, null);
      if (has("--skip")) return show("跳过", "当前提交", 4, action + "时跳过当前提交的改动");
      if (id==="git-rebase" && p.length===1) return show("变基","到 "+x+" 之后",4,"在 "+x+" 之后重新应用当前分支的提交");
      if (id==="git-revert" && !has("-n","--no-commit") && x) return show("撤销",all,4,"新建提交来撤销 "+all+" 的改动");
      return show(action.replace(/提交$/, ""), (all || "当前操作") + (has("-n","--no-commit") ? "（暂不提交）" : ""), 4);
    }
    case "git-restore": return show("恢复", `${names || "指定文件"}${has("--staged","-S") && !has("--worktree","-W") ? "（仅暂存区）" : "（覆盖本地改动）"}`, 5);
    case "git-reset":
      if (a.paths.length) return show("重置", "暂存区中的 " + a.paths.map(leafName).join("、"), 4);
      return show("重置", `到 ${all || "当前提交"}${has("--hard") ? "（丢弃本地改动）" : has("--soft") ? "（保留已暂存改动）" : ""}`, 6);
    case "git-clean": if (get("--exclude","-e")) return show("删除","未跟踪文件" + (has("-d") ? "和目录" : "") + "（排除 " + get("--exclude","-e") + "）",7,null);
      return show("删除", `未跟踪的文件${has("-d") ? "和文件夹" : ""}${all ? " " + all : ""}`, 7);
    case "git-rm": return show(has("--cached") ? "停止跟踪" : "删除", (names || "指定文件") + (has("-r") ? " 及其跟踪的文件" : ""), 7);
    case "git-stash-show": {
      const what = (all || "最近一次") + " 临时保存的改动" + (has("-p","--patch") ? "详情" : has("--stat") ? "统计" : "");
      return show("查看", what, 1, "查看 " + what);
    }
    case "git-stash-push": return show("临时保存", "工作进度 " + (get("-m","--message") || ""), 4);
    case "git-stash-pop": return show("恢复", (all || "最近一次") + " 临时保存的改动", 4);
    case "git-worktree-add": case "git-worktree-remove": return show(id.endsWith("add") ? "新建" : "移除", `Git 工作目录 ${x || "未指定"}`, 5);
    case "git-ls-remote": return show("查看", (x || "远程仓库") + (has("--heads") && !has("--tags") ? " 的分支" : has("--tags") && !has("--heads") ? " 的标签" : " 的分支和标签"));
    case "git-show-ref": return show(has("--verify") ? "检查" : "查看", all || "Git 分支和标签");
    case "git-ls-tree": return show("列出", (x || "指定提交") + " 中的" + (y ? " " + p.slice(1).join("、") + " " : "") + "条目");
    case "git-submodule-status": case "git-submodule-update": return show(id.endsWith("status") ? "查看" : "更新", "Git 子模块 " + all, id.endsWith("update") ? 4 : 1);
    case "git-apply": {
      const check = has("--check","--stat","--numstat","--summary") && !has("--apply");
      const label = check ? has("--check") ? "检查" : "查看" : has("-R","--reverse") ? "反向应用" : "应用";
      const scope = has("--cached") ? "（仅暂存区）" : has("--index") ? check ? "（同时检查暂存区）" : "（同时更新暂存区）" : "";
      return show(label, `补丁 ${file || "内容"}${scope}`, check ? 2 : 5,
        check ? `${has("--check") ? "检查能否应用" : "查看统计"}：${all || "输入的补丁"}${scope}，不修改文件` : result.summaryLines, check ? [] : result.effects);
    }
    case "git-bisect":
      if (x==="start" && !has("--no-checkout")) return show("开始","Git 二分查找",4,"开始 Git 二分查找" + (y ? "，坏版本 " + y : "") + (p[2] ? "，好版本 " + p.slice(2).join("、") : ""));
      if (x === "reset") return show("结束", "Git 二分查找", 4);
      if (x === "run") return show("运行", p.slice(1).join(" ") + " 定位出问题的提交", 4);
      return show("定位", "引入问题的提交 " + all);
    case "git-archive":
      if (has("--list","-l")) return show("查看", "Git 支持的归档格式");
      return show("导出", `${obj}${output ? " 到 " + leafName(output) + "（同名时覆盖）" : " 的归档"}`, output ? 5 : 1);
    case "git-shortlog": return show("汇总", obj + " 各作者的提交");
    case "git-rev-list": return show(has("--count") ? "统计" : "列出", obj + " 的提交");
    case "git-cat-file": return show(has("-e") ? "检查" : "查看", obj + (has("-t") ? " 的类型" : has("-s") ? " 的大小" : has("-e") ? " 是否存在" : " 的内容"));
    case "bash-exit": return show("退出", `当前 Shell ${x || ""}`, 1, `退出当前 Shell${x ? "，退出码 " + x : ""}`);
    case "bash-export": {
      const settings = step.args.map(bashSetting);
      if (settings.length && settings.every(Boolean))
        return show("设置", "环境变量 " + settings.map(s=>s.name).join("、"), 1,
          settings.map(s=>s.detail + "，供后续子进程使用"), ["更改当前 Bash 会话导出的环境变量"]);
      break;
    }
    case "bash-test": return show("检查", all + (has("-f") ? " 是否为文件" : has("-d") ? " 是否为文件夹" : " 是否符合条件"));
    case "bash-head": case "bash-tail": {
      const n = get("-n","--lines","-c","--bytes") || "10";
      const unit = has("-c","--bytes") ? "字节" : "行";
      if (id==="bash-head" && /^-\d+$/.test(n)) return show("读取",(all || "输入内容") + " 除末尾 " + n.slice(1) + " " + unit + "外的内容",1,null);
      const range = n.startsWith("+") && id.endsWith("tail") ? `从第 ${n.slice(1)} ${unit}起` : `${id.endsWith("head") ? "前" : "末尾"} ${n} ${unit}`;
      const follow = id === "bash-tail" && has("-f","--follow","-F");
      const detail = unit === "字节" || follow || n.startsWith("+") ? `读取 ${all || "输入内容"} ${range}${follow ? "，持续显示新增内容" : ""}` : result.summaryLines;
      return show("读取", `${names || "输入内容"} ${range}${follow ? "（持续读取）" : ""}`, 1, detail);
    }
    case "bash-find": {
      const terms = step.args.map(t=>t.value);
      const simple = !a.unknown && !terms.some(t=>["!","-not","-o","-or",",","(",")"].includes(t));
      if (has("-delete") && (!simple || terms.indexOf("-delete") !== terms.length - 1)) {
        return show("删除",(x||".")+" 中的匹配路径",7,"根据表达式尝试删除匹配路径",["可能删除匹配路径"]);
      }
      if (has("-delete") && has("-empty") && get("-type")==="d") return show("删除",(x||".")+" 中的空目录",7,"在 "+(x||".")+" 下查找并尝试删除空目录",["可能删除空目录"]);
      if (has("-delete")) return show("删除", `${x || "当前文件夹"} 中的${get("-name","-iname") || "匹配项"}`, 7);
    }
    case "fd": if (has("-g","--glob")) return show("查找",(y || "当前文件夹")+" 中匹配通配符 "+x+" 的路径",1,null);
      return show(has("-delete") ? "删除" : "查找", `${id === "fd" ? y || "当前文件夹" : x || "当前文件夹"} 中的 ${get("-name","-iname") || (id === "fd" ? x : null) || "匹配项"}`);
    case "bash-sed": return show(has("-i","--in-place") ? "改写" : "处理", (has("-e","-f") ? names : p.slice(1).join("、")) || "输入文本", has("-i","--in-place") ? 5 : 1);
    case "bash-awk": return show("提取", `${y || "输入文本"} 的${/^\{print \$\d+\}$/.test(x) ? "第 " + x.match(/\d+/)[0] + " 列" : "指定内容"}`);
    case "bash-jq": if (/^\.\w+\s*\|\s*map\(\s*\.\w+\s*\)$/.test(x)) return show("提取", (y || "输入内容") + " 中的数组字段");
      return show("提取", `${y || "输入内容"} 中的 ${x || "指定字段"}`);
    case "bash-wc": {
      const counts = [has("-l","--lines") && "行数", has("-w","--words") && "词数", has("-m","--chars") && "字符数", has("-c","--bytes") && "字节数"].filter(Boolean).join("、") || "行数、词数、字节数";
      return show("统计", `${names || "输入文本"} 的${counts}`, 1, `统计${all ? "「" + all + "」" : "输入文本"}的${counts}`);
    }
    case "bash-sort": return output ? show("写入", `${leafName(output)}（排序后覆盖）`, 5, `将 ${all || "输入内容"} 排序后写入 ${output}，同名时覆盖`) : show("排序", names || "输入文本");
    case "bash-uniq": if (y) return show("写入", leafName(y) + "（同名时覆盖）", 5, `处理 ${x} 的相邻重复行，写入 ${y}，同名时覆盖`); return show(has("-u","-d") ? "筛选" : "合并", `${file || "输入文本"} 中相邻的重复行`);
    case "bash-cut": return show("提取", `${file || "输入文本"} 的第 ${get("-f","--fields","-b","-c") || "指定"} 列`);
    case "bash-tr": return show(has("-d","--delete") ? "删除" : "转换", "输入文本中的字符 " + all);
    case "bash-mkdir": return show("新建", "文件夹 " + names, 4);
    case "bash-touch": return show("更新", `${names} 的时间${has("-c","--no-create") ? "" : "（不存在时新建）"}`, 4);
    case "bash-xargs": return show("运行", (all || "echo") + "（使用输入内容作为参数）", 3);
    case "bash-readlink": return show("查看", target + " 指向的位置");
    case "bash-du": case "bash-df": return show("查看", (names || "磁盘") + (id === "bash-du" ? " 占用的空间" : " 剩余空间"));
    case "bash-printenv": return show("查看", "环境变量 " + all);
    case "bash-gzip": case "bash-gunzip":
      if (has("-t","--test")) return show("检查", names + " 的完整性", 1, `检查 ${all} 的完整性，不解压到文件`, []);
      return show(has("-t","--test") ? "检查" : id.endsWith("gunzip") || has("-d","--decompress") ? "解压" : "压缩", names + (has("-c","-k","-t","--stdout","--keep","--test") ? "" : "（替换原文件）"), 4);
    case "bash-unzip": case "tar": {
      const list = id === "tar" ? has("-t","--list") : has("-l","-Z");
      const create = id === "tar" && has("-c","--create");
      const archive = get("-f","--file") || x || "压缩包";
      if (id === "tar" && tarToOutput(a)) return show("读取", leafName(archive) + " 中的内容", 1, result.summaryLines, []);
      const dest = get("-d","-C","--directory");
      const title = (create ? `${names} 到 ` : "") + leafName(archive) + (dest ? ` 到 ${dest}` : "");
      if (id === "bash-unzip" && has("-t")) return show("检查", leafName(archive) + " 的完整性", 1, `检查 ${archive} 的完整性，不解压到文件`, []);
      if (id === "bash-unzip" && !list && has("-n","-o")) {
        const preserve = has("-n");
        return show("解压", title + (preserve ? "（保留已有文件）" : "（同名时覆盖）"), 5, result.summaryLines, preserve ? ["只创建不存在的文件"] : result.effects);
      }
      return show(list ? "查看" : create ? "压缩" : "解压", title, list ? 1 : 4);
    }
    case "bash-chmod": {
      const mode = /^([ugo])([+-])([rwx]+)$/.exec(x);
      if (mode) {
        const who = {u:"所有者",g:"所属组",o:"其他用户"}[mode[1]];
        const what = [...mode[3]].map(k=>({r:"读",w:"写",x:"执行"})[k]).join("");
        const change = who + (mode[2]==="+"?"增加":"移除") + what + "权限";
        return show("修改",p.slice(1).join("、")+" 的权限（"+change+"）",4,(recursive?"递归":"")+"为 "+p.slice(1).join("、")+" 的"+change);
      }
      return show("修改", `${p.slice(1).join("、") || "指定文件"} 的权限为 ${x || "指定模式"}`, 4);
    }
    case "bash-file": return show("识别", target + " 的文件类型");
    case "npm-install": case "pnpm-install": case "pip-install": case "uv-pip-install": case "pnpm-add": case "uv-add":
      if (id==="pip-install" && get("--target","-t","--prefix")) return show("安装",pack + (get("--prefix") ? "，安装前缀 " + get("--prefix") : " 到目录 " + get("--target","-t")),4,null);
      if (id==="npm-install" && has("--package-lock-only")) return show("更新","项目锁文件",4,"只更新锁文件，不安装到依赖目录");
      return show(has("--package-lock-only","--lockfile-only") ? "更新" : "安装", has("--package-lock-only","--lockfile-only") ? "项目锁文件" : (has("-g","--global") ? "全局依赖 " : has("-D","--dev","--save-dev") ? "开发依赖 " : "") + pack, 4);
    case "npm-ci": return show("重装", "项目依赖（移除原依赖目录）", 5);
    case "npm-run": case "pnpm-run": case "npm-exec": case "pnpm-exec": case "npx": case "uv-run": {
      if (id==="npm-run" && !x) return show("列出","项目脚本",1,null,[]);
      const script = id === "npm-run" || id === "pnpm-run";
      const forwarded = p.slice(script && y === "--" ? 2 : 1);
      if (!forwarded.length) return show("运行", x || "指定工具", 3);
      const note = "向" + (script ? "项目脚本 " : "工具 ") + x + " 转发参数 " + forwarded.join(" ");
      const effects = [...result.effects];
      const lines = [...result.summaryLines, note];
      if (!script && x === "eslint" && !ctx.rules.some(r=>r.command === x && (r.source !== "built-in" || r.edited)) && forwarded.every(arg=>!arg.startsWith("-") || ["--fix","--fix-dry-run"].includes(arg))) {
        const fix = forwarded.includes("--fix") && !forwarded.includes("--fix-dry-run");
        const target = forwarded.filter(arg=>!arg.startsWith("-")).join("、");
        lines.push("用 ESLint 检查 " + (target || "指定文件") + (fix ? "，尝试自动修复" : ""));
        if (fix) effects.push("可能改写源文件");
      }
      return show("运行", x, 3, lines, effects);
    }
    case "npm-list": case "pnpm-list": return show("查看", (has("-g","--global") ? "全局" : obj) + " 已安装的依赖");
    case "pip-show": case "uv-pip-show": case "npm-view": if (id==="npm-view" && y) return show("查询",x+" 的 "+p.slice(1).join("、")+" 字段");
      return show("查看", all + " 的软件包信息");
    case "uv-sync": return has("--check") ? show("检查", "Python 项目依赖", 1, "检查环境与项目依赖是否一致，不进行同步", []) : show("同步", "Python 项目依赖", 4);
    case "python-venv": case "uv-venv": return show("创建", "Python 环境 " + (file || ".venv"), 4);
    case "python-pytest":
      if (has("--collect-only")) return show("列出", `${names || "项目"} 中的测试（不执行）`, 2, `只收集 ${all || "当前项目"} 中的测试${get("-k") ? "，名称匹配 " + get("-k") : ""}，不运行测试用例`, ["收集时可能加载项目模块和插件"]);
      return show("运行", `${names || "项目"} 中的测试`, 3);
    case "npm-uninstall": case "pip-uninstall": case "pnpm-remove": case "uv-remove": if (id==="uv-remove" && has("--no-sync")) return show("移除","项目依赖声明 "+pack+"（不同步环境）",4);
      return show("卸载", (has("-g","--global") ? "全局依赖 " : "") + pack, 5);
    case "pnpm-why": return show("查看", "哪些包依赖 " + all);
    case "npm-update": return show("更新", pack, 4);
    case "uv-lock": return show(has("--check","--check-exists","--locked") ? "检查" : "更新", "uv.lock", has("--check","--check-exists","--locked") ? 1 : 4);
    case "npm-pack": return show("打包", obj, 4);
    case "python-compileall": return show("编译", obj + " 的 Python 文件（生成缓存）", 4);
    case "tsc": return show(has("--noEmit") ? "检查" : "编译", (get("-p","--project") || obj) + " 的 TypeScript 代码", has("--noEmit") ? 1 : 4);
    case "ruff-check": case "ruff-format": return show(has("--fix","--fix-only") && !has("--no-fix","--diff") ? "修复" : id === "ruff-format" && !has("--check","--diff") ? "格式化" : "检查", obj + (id === "ruff-format" ? " 的 Python 格式" : " 的 Python 代码"), result.effects.length ? 4 : 1);
  }
  return { ...result, label: "终端", title: result.summary, priority: 0 };
}

function documentChecks(groups,ctx,raw,assignments,nodes) {
  const [doc,matches] = assignments;
  if (!doc || !matches || !/^\[regex\]::Matches\(/i.test(matches.value)) return;
  if ([doc,matches].some(a=>a.operator !== "=" || a.member || !/^\$\w+$/.test(a.variable))) return;
  const source = ctx.stage(doc.value);
  const read = source?.ruleId === "ps-get-content" && source.options?.has("-raw") && readOperation(source);
  const extract = /^\[regex\]::Matches\((\$\w+),\s*'([^']+)'\)$/i.exec(matches.value);
  const loop = nodes[2];
  const each = loop?.type === "foreach" && /^(\$\w+)\s+in\s+(\$\w+)$/i.exec(loop.condition.trim());
  const test = each && powerShellStructure(loop.body);
  const branch = test?.type === "if" && test.branches.length === 1 && test.branches[0];
  const missing = branch && /^-not\s+\(Test-Path\s+-(?:Literal)?Path\s+(\$\w+)\.Groups\[1\]\.Value\s+-PathType\s+Leaf\)$/i.exec(branch.condition.trim());
  if (!read || source.outputs.length || !extract || extract[1] !== doc.variable || !missing || missing[1] !== each[1] || each[2] !== matches.variable ||
      branch.body.trim() !== "throw " + each[1] + ".Value" || !/^"[^"$]*\$\((\$\w+)\.Count\)"$/i.test(raw[3]) ||
      !raw[3].includes(matches.variable + ".Count") || new Set([doc.variable,matches.variable,each[1]].map(v=>v.toLowerCase())).size !== 3) return;
  const links = extract[2].startsWith("\\]\\((") && extract[2].endsWith("\\)");
  const noun = links ? "链接" : "路径";
  const lines = ["读取 " + read.path + " 的全部内容，提取文档中的" + noun,
    "逐个检查" + (links ? "链接指向的文件" : "提取出的路径") + "，找不到对应文件时报错并停止","输出检查的" + noun + "数量"];
  let i = 4;
  const slice = assignments[i];
  let section;
  if (slice) {
    const part = /^\((\$\w+) -split '([^']+)'\)\[1\]\.Split\('([^']+)',\s*\[System\.StringSplitOptions\]::None\)\[0\]$/i.exec(slice.value);
    if (!part || part[1] !== doc.variable || slice.variable === doc.variable || slice.member || slice.operator !== "=" || !/^\$\w+$/.test(slice.variable)) return;
    section = /示例|阅读效果/.test(part[2]) ? "示例" : "截取的内容";
    lines.push("从「" + part[2] + "」一节截取" + (section === "示例" ? "示例" : "内容") + "，到「" + part[3].replace(/^\*\*/,"") + "」之前");
    i++;
  }
  const guard = nodes[i];
  const stop = guard?.type === "if" && guard.branches.length === 1 && guard.branches[0];
  const message = stop && /^throw\s+'([^']+)'$/i.exec(stop.body.trim())?.[1];
  if (!message) return;
  const checks = stop.condition.split(/\s+-or\s+/i).map(s=>/^(\$\w+)\s+-match\s+'([^']+)'$/i.exec(s.trim()));
  if (!checks.every(m=>m && (m[1] === doc.variable || m[1] === slice?.variable))) return;
  const old = message.includes("旧方案");
  const targets = checks.map(m=>m[1] === doc.variable ? "全文" : section);
  lines.push("检查" + targets.join("和") + "中是否有" + (old ? "旧方案的" : "") + "指定文字，发现任意一处就报错「" + message + "」并停止");
  const tail = groups.slice(i+1);
  const follow = tail.length && sequence(tail,ctx,new Map(),1);
  if (follow) lines.push("检查通过后，" + follow.summaryLines[0],...follow.summaryLines.slice(1));
  if (follow && (follow.priority > 2 || follow.effects.length)) return line(follow.label,follow.title + "（检查通过后）",lines,follow.effects.map(e=>"检查通过后，" + e),follow.priority);
  return line("检查",leafName(read.path) + " 中的" + noun + "和" + (!slice && old ? "旧方案残留" : "文档内容"), lines);
}

function jsonOutputs(raw,assignments) {
  const [file,json,entry] = assignments;
  if (!entry || !file || !json || raw.length < 4 || !json.value.includes("ConvertFrom-Json")) return;
  if ([file,json,entry].some(a=>a.operator !== "=" || a.member || !/^\$\w+$/.test(a.variable))) return;
  const path = scriptText(file.value);
  const read = /^Get-Content (\$\w+) -Raw \| ConvertFrom-Json(?: -AsHashtable)?$/i.exec(json.value);
  const select = /^(\$\w+)\.entries\['([^']+)'\]$/.exec(entry.value);
  if (!path || read?.[1] !== file.variable || select?.[1] !== json.variable) return;
  const lens = select[2].startsWith("commandlens.");
  const names = lens ? {"records.source":"记录来源","bindings.Count":"已绑定的会话数量","records.Count":"命令记录数量",trackingNotice:"会话关联提示",activeRootId:"当前主会话 ID",blockedSessionIds:"因读取权限受限而暂停记录的会话 ID"} : {};
  const outputs = [];
  for (const text of raw.slice(3)) {
    const field = /^"([^"$]+):\s*\$\((.*)\)"\\?$/.exec(text);
    if (!field) return;
    if (field[2] === "(Get-Item " + file.variable + ").LastWriteTime") { outputs.push("文件修改时间"); continue; }
    const count = /^@\((\$\w+)\.records\.source( \| Sort-Object -Unique)?\)\.Count$/.exec(field[2]);
    if (lens && count && count[1] === entry.variable) {
      outputs.push(count[2] ? "不同记录来源的数量" : "记录来源条目的数量");
      continue;
    }
    const member = /^(?:\(@\()?(\$\w+)\.([\w.]+)(\) \| Sort-Object -Unique\))?(?: -join '[^']*')?$/.exec(field[2]);
    if (!member || member[1] !== entry.variable) return;
    const key = member[2];
    outputs.push((member[3] ? "排序去重后的" : "") + (Object.hasOwn(names,key) ? names[key] : key));
  }
  const lines = ["读取 " + path + "，解析 JSON" + (outputs[0] === "文件修改时间" ? "，查看" + outputs.shift() : "")];
  for (let i=0;i<outputs.length;i+=2) lines.push("显示" + outputs.slice(i,i+2).join("和"));
  return line("查看",lens && outputs.some(s=>s.includes("记录来源")) && outputs.some(s=>s.includes("会话")) ? "命令透镜的记录来源和会话状态" : leafName(path) + " 中的字段",lines);
}

function archiveSearch(groups,ctx,raw,assignments) {
  const i = raw.findIndex(s=>/^tar\s/.test(s));
  if (i < 1) return;
  const [tar,search,trim,take,...rest] = groups[i].stages;
  const step = ctx.stage(tar);
  if (rest.length || step?.ruleId !== "tar" || !step.options || !tarToOutput(step.options) || step.outputs.length) return;
  const root = assignments[0];
  const process = root && /^Split-Path \(Get-Process ([\w.-]+)(?: \| Select-Object -First 1)?\)\.Path$/i.exec(root.value);
  if (!process || root.member || root.operator !== "=" || !/^\$\w+$/.test(root.variable)) return;
  const paths = new Map();
  for (const a of assignments.slice(1,i)) {
    if (!a || a.operator !== "=" || a.member || !/^\$\w+$/.test(a.variable)) return;
    const join = a && /^Join-Path (\$\w+) '([^']+)'$/.exec(a.value);
    if (!join || join[1] !== root.variable || a.variable === root.variable) return;
    paths.set(a.variable,join[2]);
  }
  const path = paths.get(step.options.get("-f","--file"));
  const pattern = /^Select-String -Pattern '([^']+)'$/i.exec(search)?.[1];
  const width = /^ForEach-Object \{ \$_\.Line\.Substring\(0,\[Math\]::Min\((\d+),\$_\.Line\.Length\)\) \}$/i.exec(trim)?.[1];
  const count = /^Select-Object -First (\d+)$/i.exec(take)?.[1];
  if (!path || !pattern || !width || !count) return;
  const files = step.options.positions.map(p=>p.startsWith("*.") ? "以 " + p.slice(1) + " 结尾的文件" : p).join("、");
  const lines = ["根据 " + process[1] + " 进程位置找到 " + path + "，在压缩包内的" + files + "中搜索" + searchWords([pattern],false) +
    "，忽略大小写，每行最多显示前 " + width + " 个字符，只取前 " + count + " 条匹配行"];
  const tail = groups.slice(i+1);
  const follow = tail.length && sequence(tail,ctx,new Map(),1);
  if (follow && (follow.priority > 2 || follow.effects.length)) return;
  if (follow) lines.push(...follow.summaryLines);
  return line("搜索",leafName(path) + " 压缩包内的" + files + (follow ? "并查阅其他文件" : ""),lines);
}

function copyValidation(raw,assignments) {
  if (!raw.some(s=>s.includes("::WriteAllText(")) || !raw.some(s=>s.includes("validate-app.mjs"))) return;
  const lines = [], env = [], paths = new Map(), edits = new Map();
  let temp, copy, source, report, validated, changed = false, malformed = false;
  for (const [i,text] of raw.entries()) {
    const a = assignments[i];
    if (text === "\\") { malformed = true; continue; }
    if (a && (a.operator !== "=" || a.member)) return;
    if (a && /^\$env:/i.test(a.variable) && /^(?:Split-Path \(Get-Process [\w.-]+\)\[0\]\.Path|\(Resolve-Path [\w./-]+\)\.Path|"\$\(Split-Path \$env:\w+\);\$env:PATH"|"--import=[^"$]+")$/.test(a.value)) {
      env.push(a.variable.slice(5));
      continue;
    }
    if (env.length) lines.push("设置当前进程和子进程的环境变量 " + env.splice(0).join("、"));
    if (text === "node -v") { lines.push("查看 Node.js 版本"); continue; }
    const guid = a && /^Join-Path \(Resolve-Path ([\w./-]+)\) \("[\w-]+"\+\[guid\]\\?::NewGuid\(\)\.ToString\(\)\)$/.exec(a.value);
    if (guid) { temp = {name:a.variable,root:guid[1]}; continue; }
    if (temp && text === "New-Item -ItemType Directory " + temp.name + " | Out-Null") {
      lines.push("在 " + temp.root + " 下新建名称带随机标识的临时目录");
      paths.set(temp.name,"");
      continue;
    }
    const join = a && /^Join-Path (\$\w+) (['"])([\w./-]+)\2$/.exec(a.value);
    if (join && paths.has(join[1]) && !join[3].split("/").includes("..")) {
      paths.set(a.variable,[paths.get(join[1]),join[3]].filter(Boolean).join("/"));
      continue;
    }
    const cp = /^Copy-Item ([\w./-]+) (\$\w+) -Recurse$/.exec(text);
    if (cp && paths.get(cp[2])) {
      copy = paths.get(cp[2]);
      source = cp[1];
      lines.push("将 " + source + " 连同子目录复制到临时目录中的 " + copy);
      continue;
    }
    const read = a && /^\[IO\.File\]\\?::ReadAllText\((\$\w+)\)((?:\.Replace\('(?:[^']|'')*',\s*'(?:[^']|'')*'\))+)$/i.exec(a.value);
    if (read && paths.get(read[1])?.startsWith(copy + "/")) {
      edits.set(a.variable,{path:paths.get(read[1]),changes:read[2]});
      continue;
    }
    const write = /^\[IO\.File\]\\?::WriteAllText\((\$\w+),\s*(\$\w+)\)$/i.exec(text);
    const edit = write && edits.get(write[2]);
    if (edit && edit.path === paths.get(write[1])) {
      const version = /Response\.json\(\{ tag_name: "(v[\d.]+)"/.exec(edit.changes)?.[1];
      const purpose = version ? "尝试用模拟的 " + version + " 发布信息替换请求" + (edit.changes.includes('"auto"') && edit.changes.includes('"check"') ? "，加入自动和手动更新检查逻辑" : "")
        : /catch\s*\(err\).*err\.message/.test(edit.changes) ? "加入保存失败时记录错误的逻辑" : "替换指定文本";
      lines.push("读取并改写副本中的 " + edit.path.slice(copy.length+1) + "，" + purpose);
      changed = true;
      edits.delete(write[2]);
      continue;
    }
    const run = /^node "\$env:(\w+)\/scripts\/validate-app\.mjs" --dir "(\$\w+)" --smoke --json(?: > "(\$\w+)(\.\w+)")?$/.exec(text);
    if (run && copy && paths.get(run[2]) === copy) {
      validated = run[1].startsWith("HANA_") ? "Hana 启动验证" : "启动验证";
      report = run[3] && paths.get(run[3]) && paths.get(run[3]) + run[4];
      if (run[3] && !report) return;
      lines.push("对副本运行 " + validated + (report ? "，将输出写入 " + report + "，同名时覆盖" : ""));
      continue;
    }
    const output = /^\(Get-Content "(\$\w+)(\.\w+)" -Raw \| ConvertFrom-Json\)\.smoke \| ConvertTo-Json -Depth (\d+)$/.exec(text);
    if (!output || !paths.has(output[1])) return;
    lines.push("读取 " + paths.get(output[1]) + output[2] + "，提取启动验证结果并以 JSON 格式输出，展开深度为 " + output[3]);
  }
  if (!validated || edits.size || env.length || !changed) return;
  if (malformed) lines.unshift("原文含异常转义，以下按可辨认的副本验证意图说明");
  const op = line("修改",(leafName(source) === "command-lens" ? "命令透镜" : leafName(source)) + "副本并运行 " + validated + (report ? "，写入报告（同名覆盖）" : ""),lines,
    ["更改当前进程的环境变量，创建临时副本并改写副本文件" + (report ? "，写入报告（同名覆盖）" : "")],5);
  op.compact = "副本并验证" + (report ? "，写报告（覆盖）" : "");
  return op;
}

// These reductions require both producers and consumers. A name alone proves no operation.
function relatedGroups(groups, ctx) {
  if (ctx.family !== "powershell") return;
  const raw = groups.map(g => g.stages.join(" | "));
  const assignments = raw.map(powerShellAssignment);
  const nodes = raw.map(powerShellStructure);
  const texts = raw.join("\n");
  if (ctx.rules.some(r => (r.source !== "built-in" || r.edited) && texts.toLowerCase().includes(r.command.toLowerCase()))) return;
  const accept = (op, ...ids) => { ids.forEach(id => ctx.ids.add(id)); return op; };
  const plain = groups.every(g => !["&&","||"].includes(g.joiner));
  if (!plain) return;
  const flow = documentChecks(groups,ctx,raw,assignments,nodes) || jsonOutputs(raw,assignments)
    || copyValidation(raw,assignments) || archiveSearch(groups,ctx,raw,assignments);
  if (flow) {
    for (const group of groups) for (const stage of group.stages) {
      const step = ctx.stage(powerShellAssignment(stage)?.value ?? stage);
      if (step?.ruleId) ctx.ids.add(step.ruleId);
    }
    return flow;
  }
  const request = assignments.at(-2);
  if (request && (groups.length === 2 || groups.length === 3 && /^\$erroractionpreference$/i.test(assignments[0]?.variable)) && groups.at(-1).stages.length === 3) {
    const fetch = ctx.stage(request.value);
    const [ref, where, select] = groups.at(-1).stages;
    const url = fetch?.options?.get("-uri") || fetch?.options?.positions[0];
    const tree = /^https:\/\/api\.github\.com\/repos\/([^/]+)\/([^/]+)\/git\/trees\/([^?]+)(\?.*)?$/.exec(url);
    const match = /^Where-Object\s*\{\s*\$_\.path\s+-match\s+(['"])([^'"]+)\1\s*\}$/i.exec(where);
    if (tree && groups.at(-2).stages.length === 1 && fetch.ruleId === "ps-invoke-restmethod" && !fetch.options.has("-outfile","-method","-body") && ref.toLowerCase() === request.variable.toLowerCase() + ".tree" &&
      match && ctx.stage(where)?.options && ctx.stage(select)?.options?.get("-expandproperty") === "path") {
      return accept(line("查找", tree[2] + " 中符合条件的路径", `在 ${tree[1]}/${tree[2]} 的 ${tree[3]} 分支${tree[4]?.includes("recursive=1") ? "及所有子目录" : ""}中查找路径匹配“${match[2]}”的文件或文件夹`, ["访问网络"]), fetch.ruleId, "ps-where-object","ps-select-object");
    }
  }
  if (groups.length === 4 && nodes[2]?.type === "foreach" && assignments[0] && assignments[1] && /^\[ordered\]@\{\}$/i.test(assignments[1].value)) {
    const range = /^(\d{1,8})\.\.(\d{1,8})$/.exec(assignments[0].value);
    const loop = /^(\$\w+)\s+in\s+(\$\w+)$/i.exec(nodes[2].condition);
    const fill = /^\s*(\$\w+)\["([^"$]*)\$(\w+)"\]\s*=\s*"([^"$]*)\$(\w+)"\s*$/.exec(nodes[2].body);
    const [record, display] = groups[3].stages;
    if (range && loop && fill && fill[1] === assignments[1].variable && fill[3] === fill[5] && "$" + fill[3] === loop[1] && loop[2] === assignments[0].variable && record.toLowerCase() === "[pscustomobject]" + fill[1].toLowerCase() && groups[3].stages.length === 2 && ctx.stage(display)?.ruleId === "ps-format-table") {
      const columns = Math.abs(Number(range[2]) - Number(range[1])) + 1;
      return accept(line("显示", `一张 1 行 ${columns} 列的表格`, `在终端显示一行数据，列名从“${fill[2]}${range[1]}”到“${fill[2]}${range[2]}”，对应值从“${fill[4]}${range[1]}”到“${fill[4]}${range[2]}”`), "ps-format-table");
    }
  }
  if (groups.length % 2 === 0 && assignments[0]?.value.startsWith("(")) {
    const checks = [];
    for (let i=0; i<groups.length; i+=2) {
      const a = assignments[i], node = nodes[i+1];
      const name = /^\(Get-Command\s+([\w.-]+)(?:\s+-ErrorAction\s+SilentlyContinue)?\)$/i.exec(a?.value)?.[1];
      if (groups[i].stages.length !== 1 || !name || node?.type !== "if" || node.branches[0].condition !== a.variable || node.branches.length !== 2 || node.branches[1].condition !== null) return;
      const body = ctx.parse(node.branches[0].body);
      if (body?.length !== 2 || !body[0].stages[0].includes("$(" + a.variable + ".Source)") || !scriptText(node.branches[1].body.trim())) return;
      const cmd = body[1].stages[0];
      const tool = ({python:"Python",pandoc:"Pandoc"})[name] || name;
      if (!cmd.startsWith(name + " ") || body[1].stages.length > 1 && !/^Select-Object\s+-First\s+\d+$/i.test(body[1].stages[1])) return;
      const op = cmd.endsWith(" --version") ? line("查看", tool + " 版本") : pipeline([cmd],ctx,new Map(),0);
      if (op.priority >= 4 || body[1].stages.length > 2 || body[0].stages.length !== 1) return;
      checks.push({ ...line("检查", tool + " 是否可用", `找到 ${tool} 时显示位置并${op.summary}，未找到时给出提示`), tool });
    }
    if (checks.length) return accept(combine(checks),"ps-get-command");
  }
  if (!nodes.some(n=>n?.type === "foreach") || !texts.includes("Get-FileHash")) return;
  const paths = new Map();
  const resolve = key => paths.get(key) || key;
  function remember(a) {
    if (!a || a.operator !== "=" || a.member) return;
    const literal = scriptText(a.value);
    const join = /^Join-Path\s+(\$\w+)\s+\(?['"]([^'"]+)['"](\s*\+.*)?$/i.exec(a.value);
    const suffix = /^"(\$\w+)(\.[\w.]+)"$/.exec(a.value);
    paths.delete(a.variable);
    if (literal) paths.set(a.variable, literal);
    if (join) paths.set(a.variable, resolve(join[1]) + "\\" + join[2] + (join[3] ? "〈动态名称〉" : ""));
    if (suffix) paths.set(a.variable, resolve(suffix[1]) + suffix[2]);
  }
  const loopIndex = nodes.findIndex(n=>n?.type === "foreach");
  assignments.slice(0,loopIndex).forEach(remember);
  const guards = nodes.slice(0,loopIndex).filter(n=>n?.type === "if" && /^\s*throw\b/i.test(n.branches[0].body));
  const hash = guards.map(n=>/^\(Get-FileHash\s+-LiteralPath\s+(\$\w+)\s+-Algorithm\s+(\w+)\)\.Hash\s+-ne\s+(\$\w+)$/i.exec(n.branches[0].condition)).find(Boolean);
  const exists = guards.map(n=>/^Test-Path\s+-LiteralPath\s+(\$\w+)$/i.exec(n.branches[0].condition)).find(Boolean);
  const loop = nodes[loopIndex];
  const items = /^(\$\w+)\s+in\s+@\(([\w$,\s]+)\)$/i.exec(loop.condition);
  const copy = /if\s*\(Test-Path\s+-LiteralPath\s+(\$\w+)\)\s*\{\s*Copy-Item\s+-LiteralPath\s+(\$\w+)\s+-Destination\s+\(Join-Path\s+(\$\w+)\s+\(Split-Path\s+(\$\w+)\s+-Leaf\)\)/i.exec(loop.body);
  if (!hash || !exists || !items || !copy || [copy[1],copy[2],copy[4]].some(t=>t!==items[1])) return;
  const files = items[2].split(/\s*,\s*/);
  const names = files.map(k=>leafName(resolve(k))).join("、");
  const archive = resolve(hash[1]), backup = resolve(copy[3]);
  const lines = [`校验 ${archive} 的 ${hash[2]} 校验值。校验不符或目标目录 ${resolve(exists[1])} 已存在时停止`,
    `通过上述检查后，${raw.slice(0,loopIndex).some(t=>/^New-Item\b/i.test(t) && t.includes(copy[3])) ? "新建备份目录" : "备份到"} ${backup}，逐个复制 ${names} 中已存在的文件`];
  const ids = ["ps-get-filehash","ps-test-path","ps-copy-item","ps-join-path","ps-new-item"];
  const attempt = nodes.find(n=>n?.type === "try");
  if (!attempt && loopIndex === groups.length-1) return accept(line("校验", `${leafName(archive)}，满足条件后备份文件`, lines, [], 5), ...ids);
  const recovery = attempt?.branches.find(b=>b.type === "catch");
  if (!recovery || nodes.at(-1) !== attempt) return;
  const body = ctx.parse(attempt.body)?.map(g=>g.stages[0]);
  if (!body) return;
  const calls = [];
  let registration, check, expanded;
  for (const cmd of body) {
    const a = powerShellAssignment(cmd);
    remember(a);
    const tokens = tokenizePowerShell(a?.value.replace(/^\((.*)\)$/s,"$1") || cmd).map(t=>resolve(t.value));
    if (tokens[0] === "Expand-Archive" && tokens.includes(archive)) expanded = tokens.at(-1);
    if (tokens[0] !== "&") continue;
    if (/^(?:uninstall|install)$/.test(tokens[3])) calls.push(tokens.slice(2));
    if (tokens[2] === "mcp" && tokens[3] === "add") registration = tokens[4];
    if (tokens[2] === "mcp" && tokens[3] === "get") check = tokens[4];
  }
  if (!expanded || !calls.some(c=>c[1] === "install") || !registration) return;
  const restore = /(\$\w+)\s*=\s*Join-Path\s+(\$\w+)\s+\(Split-Path\s+(\$\w+)\s+-Leaf\)/i.exec(recovery.body);
  const remove = /elseif\s*\((\$\w+)\s+-eq\s+(\$\w+)\s+-and\s+\(Test-Path\s+-LiteralPath\s+(\$\w+)\)\)\s*\{\s*Remove-Item\s+-LiteralPath\s+(\$\w+)\s*\}/i.exec(recovery.body);
  if (!restore || !remove || !files.includes(remove[2]) || restore[2] !== copy[3] || remove[1] !== restore[3] || remove[3] !== remove[1] || remove[4] !== remove[1] ||
    !recovery.body.includes("Test-Path -LiteralPath " + restore[1]) || !recovery.body.includes("Copy-Item -LiteralPath " + restore[1] + " -Destination " + restore[3] + " -Force") ||
    !recovery.body.includes(items[2])) return;
  lines.push(`解压 ${leafName(archive)} 到 ${resolve(expanded)}。按顺序运行 ${calls.map(c=>c.join(" ")).join("，再运行 ")}`);
  lines.push(`注册 MCP 服务 ${registration}${check === registration ? "，再查询注册信息" : ""}${attempt.body.includes("-notin") && attempt.body.includes("mcp_servers") ? "，核对已有 MCP 条目" : ""}`);
  const hooks = /foreach\s*\(\$\w+\s+in\s+@\((['"][\w' ",]+)\)\)\s*\{[^]*?\.hooks\.[^]*?\.Count\s+-ne\s+(\d+)/i.exec(attempt.body);
  if (hooks) lines.push(`核对 ${hooks[1]} 的 Hook 匹配数量是否分别为 ${hooks[2]}`);
  if (/\[pscustomobject\]@\{.*\}\s*\|\s*ConvertTo-Json/i.test(attempt.body)) lines.push("显示安装信息（JSON）");
  lines.push(`仅在安装或后续检查出错时，对 ${names} 中各自有备份的文件，用备份覆盖恢复。仅当 ${leafName(resolve(remove[2]))} 没有备份且仍存在时才删除它${/\bthrow\s*$/.test(recovery.body) ? "。随后重新报告原错误并终止" : ""}`);
  lines.push("外部脚本内部的其他改动无法确定");
  return accept(line("安装", `${registration}（出错时可能覆盖或删除配置）`, lines, [], 7), ...ids, "ps-expand-archive","ps-remove-item","ps-get-content","ps-convertto-json");
}

function mergeSteps(headline, ops) {
  const summaryLines = [], effects = new Set();
  for (const op of ops) {
    summaryLines.push(...op.summaryLines);
    for (const effect of op.effects) effects.add(effect);
  }
  return { ...headline, summaryLines, effects: [...effects] };
}

function combine(ops) {
  if (!ops.length) return line("终端", "暂时无法判断操作");
  if (ops.length === 1) return ops[0];
  const paths = ops.filter(o => o.path).map(o => o.path);
  for (const op of ops) {
    if (!op.path || !paths.some(p=>p!==op.path && leafName(p)===leafName(op.path))) continue;
    const parts = op.path.split(/[\\/]/);
    let n = 1;
    while (n < parts.length && paths.some(p => p !== op.path && p.split(/[\\/]/).slice(-n).join("/") === parts.slice(-n).join("/"))) n++;
    op.title = parts.slice(-n).join("/") + op.range + (op.condition ? "（" + op.condition + "）" : "");
    op.summary = op.label + " " + op.title;
  }
  const main = ops.reduce((a, b) => b.priority > a.priority || b.priority === a.priority && b.condition && !a.condition ? b : a);
  const reads = ops.filter(o => o.path);
  const count = new Set(reads.map(o => o.path)).size;
  let headline = main;
  if (ops.some(o => o.condition || o.unknown || o.variable && !o.path) || main.focus && (!reads.length || reads.length + ops.filter(o=>o.search).length !== ops.length)) {
    if (ops.every(o => o.unknown)) headline = line("终端", "暂未识别此操作");
    else if (main.unknown || main.priority < 0 && ops.some(o=>o.unknown)) headline = line("终端", "部分操作尚未识别");
  } else if (count === 1 && reads.length > 1 && reads.every(r=>r.range) && ops.every(o=>o.path || o.focus?.path === paths[0])) {
    const n = ({2:"两",3:"三"})[reads.length] || reads.length;
    headline = reads.length === ops.length ? line("读取",leafName(paths[0]) + " 的" + n + "段内容") : line("搜索",leafName(paths[0]) + " 并读取其中" + n + "段内容");
  } else if (reads.length && reads.length + ops.filter(o => o.search).length === ops.length && ops.every(o => !o.condition)) {
    const range = reads.some(o => o.range) ? "的部分内容" : "";
    const subject = count === 2 && reads.length === 2 && leafName(paths[0]) === leafName(paths[1]) ? reads.map(r=>r.title).join("、") : count > 1 ? `${count} 个文件${range}` : reads[0].title;
    headline = reads.length === ops.length ? line("读取", subject) : line("搜索", "代码并读取 " + subject);
  } else if (ops.length === 4 && ["git-status","git-diff","git-worktree-list","git-apply"].every(id => ops.some(o => o.git === id && !o.condition)) && main.priority <= 2) {
    headline = line("查看", "Git 改动和工作目录，检查补丁");
  } else if (ops.every(o => o.label === "删除" && !o.condition)) headline = line("删除", ops.map(o=>o.title).join("、"), null, [], 7);
  else if (ops.every(o => o.tool)) headline = line("检查", ops.map(o=>o.tool).join(" 和 ") + " 是否可用");
  else if (main.priority <= 2 && ops.length === 2 && !ops[1].condition) headline = line(ops[0].label, ops[0].title + "，" + ops[1].summary);
  else if (main.priority <= 2 && reads.length >= 2 && reads.length > ops.length / 2) headline = line("读取", `${count} 个文件并查看其他信息`);
  else if (main.priority <= 2 && ops.length > 2) headline = line(main.label, main.title + " 等多项操作");
  const merged = mergeSteps(headline, ops);
  delete merged.environment;
  delete merged.opaque;
  if (ops.every(o => o.info && o.info === ops[0].info)) {
    merged.info = ops[0].info;
    merged.diagnostic = ops.some(o => o.diagnostic);
    merged.contains = ops.some(o => o.contains);
  } else {
    delete merged.info;
    delete merged.diagnostic;
  }
  return { ...merged, priority: main.priority };
}

function scoped(op, condition) {
  const title = op.title + `（${condition}）`;
  return { ...op, prep: false, focus: op.focus && { ...op.focus, suffix: op.focus.suffix + "（" + condition + "）" }, condition, title, summary: `${op.label} ${title}`, summaryLines: op.summaryLines.map(s => `${condition}，${s}`), effects: op.effects.map(s => `${condition}，${s}`) };
}

function scriptText(text) {
  const token = tokenizePowerShell(text);
  if (token.length !== 1 || token[0].dynamic) return;
  const t = token[0];
  if (t.hereString && !(t.expandable && /[$`]/.test(t.raw))) return t.raw.slice(2,-2).trim();
  if (t.quoted) return t.value;
}

function conditionText(text, ctx, depth = 0) {
  if (depth > 10) return;
  text = text.trim().replace(/;$/, "").trim();
  if (ctx.family === "bash") {
    if (/^!\s+/.test(text)) {
      const inner = conditionText(text.slice(1),ctx,depth+1);
      return inner && "不满足「" + inner + "」";
    }
    const test = /^(?:test\s+|\[\[?\s+)(!?)(?:\s*)-([efdLszn])\s+("[^"]+"|'[^']+'|[^\s;]+?)(?:\s+\]\]?)?$/.exec(text);
    if (test) {
      const what = {e:"存在",f:"存在且是普通文件",d:"存在且是目录",L:"是符号链接",s:"存在且大小大于零",z:"为空字符串",n:"为非空字符串"}[test[2]];
      return (test[1] ? "不满足以下条件：" : "") + test[3] + " " + what;
    }
    const pair = /^(?:test|\[\[?)\s+(\S+)\s+(-eq|-gt|-lt|-ge|-le|-ne|==?|!=|=~)\s+(\S+?)(?:\s+\]\]?)?$/.exec(text);
    if (pair && text.startsWith("[[") && !/^["']/.test(pair[3])) {
      if (pair[2] === "=~") return pair[1] + " 匹配正则表达式 " + pair[3];
      if (/^(?:==?|!=)$/.test(pair[2]) && /[*?[]/.test(pair[3])) return pair[1] + (pair[2] === "!=" ? " 不匹配" : " 匹配") + "模式 " + pair[3];
    }
    if (pair?.[2] === "=~") return;
    if (pair) return pair[1] + " " + (ctx.comparisons[pair[2]] || (pair[2] === "!=" ? "不等于" : "等于")) + " " + pair[3];
    return;
  }
  if (text.startsWith("(") && findBalancedExpression(text,0) === text.length) {
    const inner = conditionText(text.slice(1,-1),ctx,depth+1);
    return inner && "（" + inner + "）";
  }
  const parts = tokenizePowerShell(text);
  const logical = parts.findLastIndex(t=>/^-(?:or|and)$/i.test(t.raw));
  if (logical > 0) {
    const describe = tokens => {
      const raw = tokens.map(t=>t.raw).join(" ");
      return conditionText(raw,ctx,depth+1) || "未识别的条件「" + raw + "」";
    };
    return describe(parts.slice(0,logical)) + (/^-or$/i.test(parts[logical].raw) ? " 或 " : " 且 ") + describe(parts.slice(logical+1));
  }
  const negative = /^(?:!|-not\b)\s*(.+)$/i.exec(text);
  if (negative) {
    const inner = conditionText(negative[1],ctx,depth+1);
    return inner && "不满足「" + inner + "」";
  }
  if (/^Test-Path\s/i.test(text)) {
    const step = ctx.stage(text);
    if (step?.ruleId === "ps-test-path" && step.options && !step.options.unknown) {
      const a = step.options;
      const path = a.get("-path","-literalpath") || a.positions[0];
      if (path && !a.has("-isvalid","-pathtype")) {
        ctx.ids.add(step.ruleId);
        return path + " 存在";
      }
    }
  }
  const pair = /^(\$[\w:.]+|-?\d+)\s*-([ic]?)(eq|ne|gt|lt|ge|le|match|notmatch)\s+("[^"]*"|'[^']*'|\$[\w:.]+|-?\d+(?:\.\d+)?)$/i.exec(text);
  if (pair) {
    const op = pair[3].toLowerCase();
    const verb = ctx.comparisons["-"+op] || (op === "match" ? "匹配正则表达式" : "不匹配正则表达式");
    const suffix = /^["']/.test(pair[4]) ? (/c/i.test(pair[2]) ? "（区分大小写）" : "（忽略大小写）") : "";
    return pair[1] + " " + verb + " " + (/^\$null$/i.test(pair[4]) ? "空值" : pair[4]) + suffix;
  }
  if (/^\$[\w:.]+$/.test(text)) return text + " 成立";
}

function structureOperation(node, ctx, vars, depth) {
  const recurse = body => sequence(typeof body === "string" ? ctx.parse(body) : body, ctx, new Map(vars), depth + 1);
  if (node.type === "function") return line("定义", "函数 " + node.name, "定义函数 " + node.name + "，调用时才执行");
  if (node.type === "if") {
    const branches = node.branches.map(({condition, body}, i) => {
      const negative = condition && /^-not\s*\((Test-Path\b.*)\)$/i.exec(condition.trim());
      const check = condition && ctx.family === "powershell" && resolvedStep(negative?.[1] || condition, ctx, vars, true);
      if (check?.ruleId) ctx.ids.add(check.ruleId);
      const test = check?.ruleId === "ps-test-path" && check.options;
      const path = test && (test.get("-path","-literalpath") || test.positions[0]);
      const meaning = condition && conditionText(condition,ctx);
      let clause = condition ? "仅当 " + (meaning || condition + " 成立") : "否则";
      const op = recurse(body);
      const type = test && test.get("-pathtype")?.toLowerCase();
      if (path && !test.unknown && ["leaf","container"].includes(type)) {
        const kind = type === "leaf" ? "文件" : "目录";
        clause = path + (negative ? " 不存在或不是" : " 存在且是") + kind + "时";
      }
      else if (negative && path && !test.unknown) clause = (path.startsWith("$") ? "目标路径" : path) + " 不存在时";
      else if (path && !test.unknown && !test.has("-isvalid","-pathtype")) clause = op.path === path ? "文件存在时" : `${path} 存在时`;
      if (i && condition) clause = "否则，" + clause;
      if (path) ctx.ids.add("ps-test-path");
      if (condition && ctx.family === "bash") clause = (i ? "否则，" : "") + (meaning ? `仅当 ${meaning}时` : `仅当 ${condition.replace(/;$/, "")} 成功时`);
      if (check?.effects?.length) op.effects.unshift(...check.effects.map(e=>"判断条件时，" + e));
      const branch = scoped(op, clause);
      if (op.summaryLines.length > 1 && !op.focus) branch.summaryLines = [clause, ...op.summaryLines];
      return branch;
    });
    const [yes, no] = branches;
    if (branches.length === 2 && !node.branches[1].condition && yes.path && no.path && !yes.range && !no.range)
      return mergeSteps(line("按条件读取", yes.path + " 或 " + no.path), branches);
    if (yes?.diagnostic && yes.info && (!no || no.label === "显示" || no.priority < 1) && branches.length <= 2)
      return mergeSteps(line("检查", leafName(yes.info) + " 的文件信息和" + (yes.contains ? "内容" : "匹配行数"), null, [], 2), branches);
    return combine(branches);
  }
  if (node.type === "try") return combine([recurse(node.body), ...node.branches.map(b=>scoped(recurse(b.body), b.type === "finally" ? "最后" : "发生错误时"))]);
  if (node.type === "switch") return combine(node.branches.map(b=>scoped(recurse(b.body), `${node.condition} 匹配 ${b.condition} 时`)));
  if (node.type === "for" && ctx.family === "powershell") {
    const parts = /^(\$\w+)\s*=\s*(-?\d+)\s*;([^;]+);\s*\1(\+\+|--)$/i.exec(node.condition);
    const test = parts && conditionText(parts[3],ctx);
    if (test) return scoped(recurse(node.body),parts[1] + " 从 " + parts[2] + " 开始，满足 " + test + " 时循环，每轮结束后" + (parts[4] === "++" ? "加一" : "减一"));
  }
  const loop = ["foreach","for"].includes(node.type) && /^(\$?\w+)\s+in\s+(.+)$/i.exec(node.condition);
  if (loop) return scoped(recurse(node.body),"逐项遍历" + (/[*?]/.test(loop[2]) ? "匹配 " + loop[2] + " 的路径" : " " + loop[2]) + "，用 " + loop[1] + " 表示当前项时");
  const condition = node.condition && conditionText(node.condition,ctx);
  if (condition) return scoped(recurse(node.body),"当 " + condition + " 时循环");
  return scoped(recurse(node.body), ["foreach","for"].includes(node.type) ? `逐项处理 ${node.condition} 时` : `按 ${node.condition} 循环时`);
}

function resolvedStep(raw, ctx, vars, first) {
  if (ctx.family === "bash") {
    if (!vars.size) return ctx.stage(raw, first);
    const tokens = raw.tokens.map((t,i) => {
      const key = i && /^"\$(\w+)"$/.exec(t.raw)?.[1];
      const value = key && vars.get(key)?.body;
      return value ? { ...t, raw: value, value, dynamic: false, variable: false } : t;
    });
    return ctx.stage({ ...raw, tokens }, first);
  }
  const step = ctx.stage(raw, first);
  if (!step?.options || !vars.size || !["ps-get-content","ps-remove-item","ps-clear-content","ps-get-item","ps-test-path","ps-copy-item","ps-move-item","ps-set-content","ps-add-content","ps-export-csv","ps-select-string"].includes(step.ruleId)) return step;
  let replaced = false;
  const tokens = tokenizePowerShell(raw).map(t => {
    const literal = !t.quoted && vars.get(t.raw.toLowerCase())?.body;
    if (!literal || /[\r\n]/.test(literal)) return t.raw;
    replaced = true;
    return "'" + literal.replaceAll("'", "''") + "'";
  });
  if (!replaced) return step;
  const resolved = ctx.stage(tokens.join(" "), first);
  if (resolved?.ruleId !== step.ruleId) return step;
  return { ...resolved, resolvedText: tokens.join(" ") };
}

function psValueOperation(text, vars) {
  const date = /^\(Get-Date\)\.AddDays\(\s*([+-]?\d+)\s*\)$/i.exec(text);
  if (date) return line("计算", Math.abs(+date[1]) + " 天" + (+date[1]<0 ? "前" : "后") + "的日期和时间（以当前时间为准）");
  if (/^\[int\]\s*\$\w+$/i.test(text)) return line("尝试","将给定的值转换为整数");
  if (/^\$\w+\.Trim\(\)\.ToLower\(\)$/i.test(text)) return line("去掉","文本首尾的空白，再把字母转为小写");
  const method = /^(\$\w+)(?:\.Split\((['"])([^'"]+)\2\)|\.Replace\((['"])([^'"]*)\4\s*,\s*(['"])([^'"]*)\6\)|\s+-match\s+(['"])([^'"]+)\8)$/i.exec(text);
  if (method && !/[$\x60]/.test(text.slice(method[1].length))) {
    const source = vars.get(method[1].toLowerCase());
    if (method[3] && source?.body) return line("拆分","文本「" + source.body + "」，按" + (method[3] === "," ? "逗号" : "「" + method[3] + "」") + "分隔");
    if (source?.path && source.step?.options.has("-raw") && !source.range && !method[3]) {
      source.prep = true;
      const action = method[9] ? "检查其中是否有匹配" + searchWords([method[9]],false) + "的内容"
        : "在内存中把「" + method[5] + "」替换为「" + method[7] + "」，原文件保持不变";
      return line("读取",leafName(source.path) + " 全文并" + (method[9] ? "检查匹配内容" : "在内存中替换文本"),"读取 " + source.path + " 全文，" + action);
    }
  }
  const unwrap = (value, pattern) => {
    const start = pattern.exec(value)?.[0].length;
    if (start && findBalancedExpression(value,start-1) === value.length) return value.slice(start,-1).trim();
  };
  const output = unwrap(text,/^\[(?:System\.)?Console\]::Write(?:Line)?\(/i);
  const read = unwrap(output ?? text,/^\[(?:System\.)?IO\.File\]::ReadAllText\(/i);
  const target = read ?? output ?? text;
  const resolve = target.endsWith(".Path") && unwrap(target.slice(0,-5),/^\(/);
  const arg = resolve && /^Resolve-Path\s+(?:(?:-LiteralPath|-Path)\s+)?(.+)$/i.exec(resolve)?.[1];
  const value = arg || target;
  const path = scriptText(value) ?? vars.get(value.toLowerCase())?.body ?? (arg && /^[\w./\\:-]+$/.test(arg) ? arg : null);
  if (read && (path || /^\$\w+$/.test(value))) return line("读取",path ? leafName(path) : "文件（目标文件未确定）",
    "读取" + (path ? " " + path : "文件（目标文件未确定）") + " 的全部内容" + (output ? "并输出到终端" : ""));
  if (arg && path) return line("获取",path + " 的完整路径" + (output ? "并输出到终端" : ""));
  if (output && path) return line("输出","文字「" + path + "」到终端");
}

function memberOperation(text, ctx, vars) {
  if (!text.startsWith("(")) return;
  const end = findBalancedExpression(text,0);
  const member = text.slice(end);
  const step = resolvedStep(text.slice(1,end-1), ctx, vars, true);
  const a = step?.options;
  if (step?.match && !a && member) {
    ctx.ids.add(step.ruleId);
    return line("终端", step.description, step.description, step.effects, 2);
  }
  if (!a || a.unknown || step.outputs.length) return;
  const path = a.get("-path","-literalpath") || a.positions[0];
  if (a.has("-path","-literalpath") && a.positions.length || !path || /[,*?[\]]|[\\/]$/.test(path) || a.positions.length > 1) return;
  let op;
  const name = leafName(path);
  if (step.ruleId === "ps-get-item" && /^\.(Length|LastWriteTime)$/i.test(member)) {
    const what = /^\.Length$/i.test(member) ? "文件大小（字节）" : "最后修改时间";
    op = line("查看", name + " 的" + what, "查看 " + path + " 的" + what);
  }
  if (step.ruleId === "ps-get-child-item" && /^\.Count$/i.test(member)) {
    const what = /^env:$/i.test(path) ? "环境变量数量" : path + (a.has("-file") ? " 中的文件数量" : " 中的项目数量");
    op = line("统计", what);
  }
  if (step.ruleId === "ps-get-content") {
    const contains = /^\.Contains\((.+)\)$/i.exec(member);
    const range = /^\[(\d+)(?:\.\.(\d+))?\]$/.exec(member);
    if (contains && a.has("-raw")) {
      const arg = contains[1].trim();
      const value = scriptText(arg) ?? (/^\$\w+$/.test(arg) ? vars.get(arg.toLowerCase())?.body || arg : null);
      if (value != null) op = { ...line("检查", name + " 是否包含「" + value + "」", "读取 " + path + " 全文，检查是否包含「" + value + "」"), contains: true };
    }
    if (range && !a.has("-raw","-tail","-first","-totalcount")) {
      const what = "第 " + (+range[1]+1) + (range[2] ? " 至 " + (+range[2]+1) : "") + " 行";
      op = line("读取", name + " " + what, "读取 " + path + " " + what);
    }
  }
  if (step.ruleId === "ps-select-string" && /^\.Count$/i.test(member) && a.has("-pattern") && !a.has("-quiet","-list","-notmatch","-raw")) {
    const words = searchWords([a.get("-pattern")],a.has("-simplematch"));
    const what = (a.has("-simplematch") ? "按普通文本" : "按正则表达式") + "查找" + words + "并统计匹配行数";
    op = { ...line("统计", name + " 的匹配行数", "在 " + path + " 中" + what), diagnostic: true };
  }
  if (!op) return;
  ctx.ids.add(step.ruleId);
  return { ...op, info: path };
}

function outputOperation({path, append, stream = "输出", unbound}) {
  if (unbound || stream.startsWith("文件描述符")) {
    const risk = append ? "可能创建 " + path : "可能截断 " + path;
    return line("打开",path,(unbound ? "先打开 " + path + "，随后改向，" : "打开" + stream + "，") + risk,[risk],unbound ? 2 : 4);
  }
  const verb = append ? "追加" : "写入";
  const op = line(verb, leafName(path) + (append ? "" : "（同名时覆盖）"),
    "将" + stream + verb + (append ? "到 " : " ") + path + (append ? "" : "，同名时覆盖"), [], stream === "错误输出" ? 4 : 5);
  op.fileEffect = (append ? "可能追加到 " : "可能写入或覆盖 ") + path;
  return op;
}

function addInvocation(ops, op) {
  const previous = ops.at(-1);
  if (previous?.opaque && !previous.condition && !op.condition) {
    previous.opaque.push(...op.opaque);
    previous.summaryLines = ["调用 " + previous.opaque.join("、") + "，有 " + previous.opaque.length + " 个步骤未能识别具体操作"];
    previous.title = previous.opaque.join("、");
    previous.summary = "调用 " + previous.title;
  } else ops.push(op);
}

function unknownStep() {
  return { ...line("终端", "暂未识别此操作", "有 1 个步骤未能识别", [], -2), unknown: 1 };
}

function environmentPurpose(name, value) {
  if (name === "PATH") return "程序搜索路径";
  if (name === "PYTHONPATH") return "Python 模块搜索路径";
  if (name === "DSH_HOME") return "指定 DSH 主目录";
  if (name === "DSH_TELEMETRY_MODE" && value === "DISABLED") return "请求禁用 DSH 遥测";
  if (name === "npm_config_store_dir") return "指定 pnpm 存储缓存目录";
  if (name === "GIT_TERMINAL_PROMPT" && value === "0") return "禁止 Git 在终端询问凭据";
}

function bashSetting(token) {
  const match = /^([A-Za-z_]\w*)(?:(\+?=)([\s\S]*))?$/.exec(token.dynamic ? token.raw : token.value);
  if (!match) return;
  const [,name,operator,value] = match;
  const purpose = environmentPurpose(name,value);
  const target = name + (purpose ? "（" + purpose + "）" : "");
  const text = value === "" ? "空字符串" : "「" + value + "」" + (token.dynamic || token.variable ? "的展开值" : "");
  return {name, value, operator, detail: !operator ? "导出 " + target : operator === "+=" ? "向 " + target + " 追加" + text : "将 " + target + " 设为" + text};
}

function dshPlugin(args) {
  if (args[0]?.value !== "plugin" || args.some(t=>t.dynamic || t.variable || t.opaque)) return;
  let profile, add = false, source;
  const notes = [];
  for (let i=1;i<args.length;i++) {
    const value = args[i].value;
    if (value === "--profile" || value.startsWith("--profile=")) {
      profile = value === "--profile" ? args[++i]?.value : value.slice(10);
      if (!profile || profile.startsWith("-")) return;
    } else if (value === "add" && !add) add = true;
    else if (value === "--ignore-scripts") notes.push("跳过软件包安装脚本");
    else if (value === "--package-import-method=copy") notes.push("以复制方式导入包文件");
    else if (add && !source && !value.startsWith("-")) source = value;
    else return;
  }
  if (!source) return;
  const repo = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(source);
  const plugin = repo && /^TaugXn\/CommandLens$/i.test(repo[1]+"/"+repo[2]) ? "命令透镜" : repo?.[2] || source;
  const target = "DSH " + (profile ? profile + " " : "") + "配置";
  return line("安装", plugin + " 到 " + target + (repo ? "（来自 GitHub）" : ""),
    ["向 " + target + " 添加插件 " + plugin + "，来源 " + source,...notes], ["可能访问网络","可能写入插件文件并更改 " + target], 6);
}

function forwardedOperation(step,ctx) {
  if (!step?.options || ctx.family !== "bash") return;
  const find = step.ruleId === "bash-find";
  const xargs = step.ruleId === "bash-xargs";
  const tool = ["npm-exec","pnpm-exec","uv-run","npx"].includes(step.ruleId);
  if (!find && !xargs && !tool) return;
  const args = step.args;
  const start = find ? args.findIndex(t=>t.value === "-exec") + 1 : args.length - step.options.positions.length;
  if (find && (!start || ![";","+"].includes(args.at(-1)?.value)) || !find && step.options.unknown) return;
  const tokens = args.slice(start,find ? -1 : undefined);
  if (!tokens.length || tokens.some(t=>t.dynamic || t.opaque)) return;
  const inner = ctx.stage({tokens,redirections:[]});
  if (!inner?.match) return;
  if (!inner.options) {
    ctx.ids.add(inner.ruleId);
    return line("运行", inner.summary, step.nestedRuleIds ? [step.description] : [step.description,inner.summary], [...new Set([...step.effects,...inner.effects])],3);
  }
  if (tool || !["bash-rm","bash-cat","bash-chmod","bash-touch"].includes(inner.ruleId)) return;
  if (find && !tokens.some(t=>t.value === "{}")) return;
  ctx.ids.add(inner.ruleId);
  const operation = single(inner,{summaryLines:[inner.description],effects:inner.effects},null,ctx);
  const target = find ? "匹配的路径" : "输入指定的路径";
  const scope = find ? "在 " + (args[0]?.value.startsWith("-") ? "当前目录" : args[0].value) + " 中查找" + (step.options.get("-name") || "匹配项")
    : step.description;
  const action = operation.label + target;
  return line(operation.label,target,[scope,(find && args.at(-1).value === ";" ? "逐项" : "分批") + "调用 " + tokens[0].value + " " + action],
    [ ...inner.effects, ...(operation.label === "删除" ? ["可能删除" + target] : []) ],operation.priority);
}

function shellOperation(step,ctx,depth,input) {
  if (!step || step.match && !step.options) return;
  const program = (step.program || step.match?.command || "").replace(/\.exe$/i,"");
  if (!/^(?:bash|pwsh|powershell|cmd)$/i.test(program) || ctx.family === "bash" && program !== program.toLowerCase()) return;
  const args = step.args;
  const shell = program.toLowerCase();
  const index = args.findIndex(t=>shell === "bash" ? /^-l?c$/.test(t.value) : shell === "cmd" ? /^\/c$/i.test(t.value) : /^-(command|c)$/i.test(t.value));
  if (index < 0 || args.slice(0,index).some(t=>!/^-(?:noprofile|noninteractive|nologo)$/i.test(t.value))) return;
  const body = args[index+1];
  if (!body?.value || body.dynamic || body.variable || body.opaque || shell !== "bash" && args.length !== index+2) return;
  if (shell === "cmd") {
    const simple = /^(del|erase|type)\s+([\w./\\-]+)$/i.exec(body.value);
    if (simple) return /^type$/i.test(simple[1]) ? line("读取",simple[2],"通过 CMD 读取 " + simple[2]) :
      line("删除",simple[2],"通过 CMD 删除 " + simple[2],["可能删除文件 " + simple[2]],7);
    return;
  }
  const inner = {...ctx,...ctx.context(shell === "powershell" ? "powershell-5.1" : shell)};
  const stdin = body.value === "-" && shell !== "bash";
  if (stdin && !input) return line("运行","临时 PowerShell 脚本","通过 " + program + " 从标准输入读取脚本，内容未确定",step.effects,3);
  const groups = inner.parse(stdin ? input : body.value);
  if (!groups?.length || inner.variant === "powershell-5.1" && groups.some(g=>["&&","||"].includes(g.joiner))) return;
  let positional = args.slice(index + 3);
  if (shell === "bash") for (const group of groups) for (const stage of group.stages) {
    for (const token of stage.tokens.slice(1)) {
      const n = /^"\$(\d)"$/.exec(token.raw);
      if (!n) continue;
      stage.boundArguments = true;
      const arg = n[1] === "0" ? args[index+2] : positional[Number(n[1])-1];
      if (arg && !arg.dynamic && !arg.variable && !arg.opaque) Object.assign(token,{raw:JSON.stringify(arg.value),value:arg.value,quoted:true,dynamic:false,variable:false});
      else Object.assign(token,{value:"参数未确定",raw:"参数未确定",dynamic:false,variable:false});
    }
    const [command, option] = stage.tokens;
    if (group.stages.length !== 1) continue;
    const certain = !["&&","||"].includes(group.joiner);
    if (command?.value === "set") {
      positional = certain && option?.value === "--" ? stage.tokens.slice(2) : [];
    } else if (command?.value === "shift") {
      const count = option ? Number(option.value) : 1;
      positional = certain && Number.isSafeInteger(count) && count >= 0 ? positional.slice(count) : [];
    } else if (["eval","source","."].includes(command?.value)) positional = [];
  }
  const op = sequence(groups,inner,new Map(),depth+1);
  op.summaryLines = ["通过 " + program + (stdin ? " 执行标准输入中的命令" : " 执行以下命令"), ...op.summaryLines];
  if (op.label === "删除" && !op.effects.length) op.effects.push("可能删除 " + op.title);
  op.effects.push(...step.effects.filter(e=>!step.redirects.includes(e)));
  return op;
}

function bashReadsPipe(args, redirections) {
  if (redirections.some(r => /^(?:<|0[<>])/.test(r.operator))) return false;
  let stdin = false;
  for (const [index, arg] of args.entries()) {
    if (arg.dynamic) return false;
    if (arg.value === "--") return stdin || index === args.length - 1;
    if (!arg.value.startsWith("-")) return stdin;
    // Only follow known execution flags. In particular, -n and -c do not run the pipe.
    if (!/^-[esuxv]+$/.test(arg.value)) return false;
    if (arg.value.includes("s")) stdin = true;
  }
  return true;
}

function pipeline(stages, ctx, vars, depth) {
  const ps = ctx.family === "powershell";
  const text = stages.map(s => s.raw ?? s).join(" | ");
  const assign = ps && powerShellAssignment(stages[0]);
  const rhs = assign ? assign.value : stages[0];
  const ref = ps && /^\$[\w:]+$/.test(rhs) && rhs.toLowerCase();
  const incoming = vars.get(ref);
  const literal = assign && /^(['"][^'"$\x60]*['"]\s*\+\s*)+['"][^'"$\x60]*['"]$/.test(rhs)
    ? [...rhs.matchAll(/'([^']*)'|"([^"]*)"/g)].map(m=>m[1] ?? m[2]).join("") : undefined;
  const body = ps && (literal ?? scriptText(rhs) ?? incoming?.body);
  const bashVar = !ps && stages[0].tokens.length === 1 && stages[0].tokens[0].assignment && stages[0].tokens[0];
  if (bashVar) vars.delete(bashVar.raw.split("=")[0].replace(/\+$/, ""));
  if (ps && stages.length === 1 && !assign) {
    const index = /^(\$\w+)\[(\d+)(?:\.\.(\d+))?\]$/.exec(rhs);
    const src = index && vars.get(index[1].toLowerCase());
    if (src?.path && !src.range && !src.step.options.has("-raw")) {
      src.prep = true;
      const range = " 第 " + (+index[2]+1) + (index[3] ? " 至 " + (+index[3]+1) : "") + " 行";
      return line("读取",leafName(src.path)+range,"读取 " + src.path + range);
    }
  }
  if (assign) {
    const key = assign.variable.toLowerCase();
    vars.delete(key);
    if (!assign.type && assign.operator === "=" && !assign.member && stages.length === 1 && body) vars.set(key, {body});
  }
  const steps = stages.map((s, i) => {
    const raw = !i ? rhs : s;
    return resolvedStep(raw, ctx, vars, i === 0);
  });
  const [first, second] = steps;
  const last = steps.at(-1);
  for (const step of steps) if (step?.ruleId) ctx.ids.add(step.ruleId);
  if (!ps && !stages.some(s=>s.redirections.length) && first?.options) {
    const expand = /^(?:echo|printf\s+['"]?%s['"]?)\s+"\$\{(\w+)(##\*\/|:-([^$"\x60\\{}]*))\}"$/.exec(text);
    if (expand && ["bash-echo","bash-printf"].includes(first.ruleId)) {
      const value = vars.get(expand[1])?.body;
      if (expand[3] != null && value !== undefined) return line("输出","「" + (value || expand[3]) + "」",value ? "输出已设置的非空值「" + value + "」，保留原值" : "给定的值为空，输出「" + expand[3] + "」，保留原值");
      const subject = value != null ? "「" + value + "」" : "给定的值";
      return line("输出",expand[3] == null ? subject + "中最后一个斜杠后的部分，没有斜杠时输出原文"
        : subject + "，未设置或为空时输出「" + expand[3] + "」，保留原值");
    }
    const find = /^find\s+([\w./-]+)\s+-name\s+(['"])\*([\w.-]+)\2\s+(-exec\s+wc\s+-l\s+\{\}\s+\\;|\|\s+xargs\s+wc\s+-l)$/.exec(text);
    if (find && first.ruleId === "bash-find") {
      const how = find[4].startsWith("-exec") ? "逐个" : "作为参数分批";
      return line("查找",find[3] + " 路径并" + how + "统计行数","在" + (find[1] === "." ? "当前目录" : " " + find[1]) + "及子目录中查找名称以 " + find[3] + " 结尾的路径，" + how + "交给 wc 统计行数");
    }
  }
  const flat = () => {
    const result = ctx.flat(text);
    result.ruleIds.forEach(id => ctx.ids.add(id));
    return result;
  };
  if (ps && stages.length === 1) {
    const member = !assign && psValueOperation(rhs,vars) || memberOperation(rhs, ctx, vars);
    if (member) return member;

    if (first?.ruleId === "ps-set-variable" && first.options) {
      const a = first.options, key = a.get("-name") || a.positions[0], value = a.get("-value") ?? a.positions[a.has("-name") ? 0 : 1];
      vars.clear();
      if (!a.unknown && !a.has("-scope","-whatif") && key && value && !/[$*?]/.test(key+value)) vars.set("$"+key.toLowerCase(), {body:value});
    }
  }
  if (stages.length > 1 && stages.some(s => ps ? s.includes("$(") && powerShellSubstitutions(s).length : s.tokens.some(t=>t.substitutions?.length))) {
    return combine(stages.map(s=>pipeline([s],ctx,vars,depth+1)));
  }
  let commands = ps ? rhs.includes("$(") && powerShellSubstitutions(rhs)
    : [...rhs.tokens,...rhs.redirections.map(r=>r.target)].flatMap(t=>t.substitutions || []);
  if (!ps && commands.some(c => c.guards)) {
    commands = commands.flatMap(c => {
      if (!c.guards) return [c];
      const conditions = [];
      for (const {name,operator} of c.guards) {
        const value = vars.get(name)?.body;
        const empty = operator.startsWith(":");
        const alternate = operator.endsWith("+");
        if (value !== undefined) {
          if ((empty && value === "") === alternate) return [];
        } else {
          const condition = alternate ? "已设置" + (empty ? "且非空" : "") : "未设置" + (empty ? "或为空" : "");
          conditions.push(name + " " + condition);
        }
      }
      return [{body:c.body, condition:conditions.length ? "仅当 " + conditions.join("，且 ") + "时" : ""}];
    });
    if (!commands.length && ["bash-echo","bash-printf"].includes(first?.ruleId)) return line("输出","变量展开结果");
  }
  if (commands?.length) {
    if (depth >= 12 || ctx.budget.visited + commands.length > 400) return line("终端","部分操作尚未识别");
    const nested = combine(commands.map(cmd=>{
      const op = sequence(ctx.parse(cmd.body ?? cmd),ctx,ps ? vars : new Map(vars),depth+1);
      return cmd.condition ? scoped(op,cmd.condition) : op;
    }));
    if (assign) vars.delete(assign.variable.toLowerCase());
    const target = assign?.variable || bashVar && bashVar.raw.split("=")[0];
    const output = ["ps-write-output","ps-write-host","bash-echo","bash-printf"].includes(first?.ruleId);
    if (target && /^\$env:/i.test(target)) nested.effects.push("更改当前进程的环境变量 " + target.slice(5));
    if (target) nested.summaryLines.push("将" + (ps ? "结果" : "输出文本") + "保存到 " + target);
    else if (output && first.options || ps && !first?.ruleId && rhs.startsWith('"') && !nested.info) nested.summaryLines.push("输出上述结果");
    else if (first?.ruleId) {
      const outer = single(first,flat(),null,ctx);
      return combine([nested, outer, ...first.outputs.map(outputOperation)]);
    }
    if (!first?.outputs?.length) return nested;
    return combine([nested, ...first.outputs.map(r=>outputOperation(r))]);
  }
  if (!ps && /^\[\[?\s+-f\s+([^\s]+)\s+\]\]?$/.test(text)) return line("检查", text.split(/\s+/)[2] + " 是否为普通文件");
  if (steps.length === 1 && first?.match && !first.options) {
    const result = flat();
    return { ...result, label: "终端", title: result.summary, priority: 2 };
  }
  if (ps && steps.length === 1 && /^\$[\w.]+$/.test(rhs) && !assign) {
    return line("查看", rhs, flat().summaryLines);
  }
  if (ps) {
    const write = /^\[(?:System\.)?IO\.File\]::(WriteAllText|WriteAllBytes|AppendAllText)\(\s*(['"])([^'"]+)\2\s*,/i.exec(rhs);
    if (write) {
      const append = /^append/i.test(write[1]);
      return line(append ? "追加" : "写入", leafName(write[3]) + (append ? "" : "（同名时覆盖）"), `${append ? "追加到" : "写入"} ${write[3]}${append ? " 末尾" : "，同名时覆盖原内容"}`, [], 5);
    }
    if (steps.every(s=>!s?.outputs?.length) && first?.ruleId === "ps-get-item" && first.options && second?.options && second?.ruleId === "ps-select-object" && steps.length === 2 && /^FullName,\s*Length$/i.test(second.args.map(t=>t.value).join(" "))) {
      const path = first.options.get("-path","-literalpath") || first.options.positions[0] || "指定文件";
      return line("查看", leafName(path) + " 的路径和大小", `显示 ${path} 的完整路径和大小（字节）`);
    }
    if (last?.ruleId === "ps-foreach-object" && last.options) {
      const block = last.args.find(t=>t.raw.startsWith("{"));
      if (block) {
        const nested = sequence(ctx.parse(block.raw.slice(1,-1)), ctx, new Map(vars), depth+1);
        if (nested.path?.toLowerCase() === "$_.fullname" && steps.length === 1) {
          const range = nested.range.trim().replace(/^末尾 1 行$/, "最后一行");
          return line("读取", "各项对应的文件" + (range ? "的" + range : ""), "按每一项的完整路径读取文件" + (range ? "的" + range : ""));
        }
        const each = scoped(nested, "逐项处理输入时");
        if (/^\$_(?:\.FullName)?(?=（| |$)/i.test(each.title)) {
          each.title = each.title.replace(/^\$_(?:\.FullName)?/i, "每一项");
          each.summary = each.label + " " + each.title;
        }
        if (steps.length === 1) return each;
        if (steps.length > 2 || first?.ruleId !== "ps-get-child-item" || !first.options) {
          return combine([pipeline(stages.slice(0,-1),ctx,vars,depth+1), each]);
        }
        const a = first.options;
        const path = a.get("-literalpath","-path") || a.positions[0] || "当前文件夹";
        if (nested.path?.toLowerCase() === "$_.fullname" && a.has("-file")) {
          const scope = (a.has("-recurse") ? "及子文件夹" : "") + "内各" + (a.get("-filter") || "") + "文件的" + nested.range.trim().replace(/^末尾 1 行$/, "最后一行");
          return line("读取", leafName(path) + scope, "逐个读取" + path + scope);
        }
        return combine([pipeline([stages[0]], ctx, vars, depth+1), each]);
      }
    }
  }
  const canFold = steps.every(s => !s?.outputs?.length);
  const read = first?.ruleId === "ps-get-content" && first.options && readOperation(first) || (ref && incoming?.path ? incoming : null);
  if (canFold && read && steps.length === 2 && second?.ruleId === "ps-select-object" && second.options && (second.options.has("-first","-last","-skip")) && !read.range) {
    const merged = readOperation(read.step || first, second.options);
    if (merged) {
      if (read === incoming) read.prep = true;
      return merged;
    }
  }
  if (canFold && read && steps.length === 3 && second?.ruleId === "ps-select-object" && second.options?.get("-first") && last?.ruleId === "ps-select-string" && !read.range) {
    const limited = readOperation(read.step || first, second.options);
    if (limited && last.options && !last.options.has("-path","-literalpath")) {
      const op = single(last, ctx.flat(stages[2]), limited.path + limited.range, ctx);
      op.summaryLines = [limited.summaryLines[0] + " → " + op.summaryLines.join("，")];
      return op;
    }
  }
  if (canFold && read && steps.length === 2 && second?.ruleId === "ps-select-string" && second.options && !second.options.has("-path","-literalpath")) {
    if (read === incoming) read.prep = true;
    const op = single(second, ctx.flat(stages[1]), read.path + read.range, ctx);
    op.summaryLines[0] = op.summaryLines[0].replace("在 输入文本 中", "在 " + read.path + read.range + " 中");
    return op;
  }
  const ops = [];
  if (read && read === incoming && second?.ruleId === "ps-select-string" && second.options && !second.options.has("-path","-literalpath")) {
    read.prep = true;
    ops.push({...read, prep:false});
  }
  const printf = first?.ruleId === "bash-printf" && first.args.length === 2 && first.args[0].value === "%s" && first.args.every(t => !t.dynamic);
  for (const [index, step] of steps.entries()) {
    if (!ps && index && step?.program === "bash" && steps[index-1]?.routing?.stdout === "stdout" &&
        bashReadsPipe(step.args, stages[index].redirections)) {
      const script = index === 1 && printf && !first.args[1].variable ? first.args[1].value : null;
      const groups = script && depth < 12 && script.length <= 10000 && ctx.parse(script);
      const op = groups?.length ? sequence(groups,ctx,new Map(),depth+1) : line("运行","来自管道的 Bash 脚本",null,[],4);
      op.summaryLines.unshift("通过 Bash 将管道输入作为脚本运行");
      if (op.label === "删除") op.effects.push("可能删除 " + op.title);
      ops.push(op,...step.outputs.map(outputOperation));
      continue;
    }
    const inner = forwardedOperation(step,ctx) || shellOperation(step,ctx,depth,index === 1 && !first?.outputs?.length ? body : undefined) || (step?.program && (ps ? /^dsh(?:\.exe)?$/i : /^dsh$/).test(step.program) && dshPlugin(step.args));
    if (inner) {
      ops.push(inner, ...step.outputs.map(outputOperation));
      continue;
    }
    if (!step?.options) {
      const expression = ps && !index && !assign && stages.length > 1 && psValueOperation(rhs,vars);
      if (expression) { ops.push(expression); continue; }
      const range = ps && /^([-+]?\d+)\.\.([-+]?\d+)$/.exec(stages[index]);
      if (range) ops.push(line("生成", range[1] + " 到 " + range[2] + " 的整数序列"));
      else if (step?.match) ops.push(single(step, ctx.flat(stages[index].raw ?? stages[index]), null, ctx));
      else if (index || !assign && !ref && !body && !(ps && (/^['"\[]/.test(rhs) || /^\$\w+/.test(rhs)))) {
        const previous = ops.at(-1);
        if (step?.program) {
          const invocation = line("调用",step.program,"调用 " + step.program + "，有 1 个步骤未能识别具体操作",[],0);
          invocation.opaque = [step.program];
          addInvocation(ops,invocation);
        }
        else if (previous?.unknown) previous.summaryLines = ["有 " + (++previous.unknown) + " 个步骤未能识别"];
        else ops.push(unknownStep());
        vars.clear();
      }
      for (const r of step?.outputs ?? []) ops.push(outputOperation(r));
      continue;
    }
    const redirect = !ps && stages[index].redirections.find(r => /^<<[-<]?$/.test(r.operator));
    const input = redirect ? { body: redirect.operator === "<<<" ? redirect.target.value : redirect.target.body }
      : index === 1 ? read || {body: body || printf && first.args[1].value || (first?.ruleId === "bash-echo" && first.args.length === 1 && !first.args[0].dynamic ? first.args[0].value : undefined)} : null;
    let op;
    if (["node","python","python3","python-launcher"].includes(step.ruleId)) {
      op = scriptOperation(step, input, line, leafName);
      if (index === 1 && input?.body && incoming?.producer && !step.args.some(t=>/^-(?:c|e|p)|^--eval/.test(t.value))) incoming.producer.prep = true;
      if (index === 1 && input?.body && (printf || first?.ruleId === "bash-echo") && !first.outputs.length) ops.pop();
      if (input?.path && !input.range && step.args[0]?.value === "-") {
        if (input === incoming) input.prep = true;
        else ops.pop();
      }
    } else {
      const result = (step.outputs.length || !ps && (stages[index].redirections.length || stages[index].boundArguments)) ? { ...step, summaryLines: [step.description], effects: step.effects.filter(e=>!step.redirects.includes(e)) } : step.resolvedText ? ctx.flat(step.resolvedText) : steps.length === 1 ? flat() : ctx.flat(stages[index].raw ?? stages[index]);
      const archive = index === 1 && first?.ruleId === "tar" && first.options && tarToOutput(first.options) && !first.outputs.length
        && first.options.get("-f","--file");
      const source = archive ? archive + " 压缩包内" : index === 1 && ref ? rhs : null;
      op = single(step, result, source, ctx);
      if (step.ruleId === "bash-export" && stages.length === 1) {
        for (const token of step.args) {
          const setting = bashSetting(token);
          if (!setting?.operator) continue;
          vars.delete(setting.name);
          if (setting.operator === "=" && !token.dynamic && !token.variable) vars.set(setting.name,{body:setting.value});
        }
      }
      if (step.nestedRuleIds?.length) {
        step.nestedRuleIds.forEach(id => ctx.ids.add(id));
        op = { ...result, label: "终端", title: result.summary, priority: 3 };
      }
    }
    if (assign && assign.operator === "=" && !assign.member && index === 0 && op.path && stages.length === 1) vars.set(assign.variable.toLowerCase(),op);
    if (["git-status","git-diff","git-worktree-list","git-apply"].includes(step.ruleId)) op.git = step.ruleId;
    if (!ps) for (const {operator, target} of stages[index].redirections) {
      const file = target.dynamic ? target.raw : target.value;
      if (operator === "<" || operator === "0<") {
        if (step.ruleId === "bash-wc" && !step.options.positions.length) {
          op.title = op.title.replace("输入文本", leafName(file));
          op.summary = op.label + " " + op.title;
        }
        op.summaryLines.unshift("从 " + file + " 读取输入");
      } else if (operator.endsWith(">&") && file === "-") op.summaryLines.push("关闭文件描述符 " + (operator.slice(0,-2) || "1"));
      else if (operator === "2>&" && file === "1" && step.routing.stderr === "stdout") op.summaryLines.push("将错误输出合并到原标准输出");
      else if (["1>&",">&"].includes(operator) && file === "2" && step.routing.stdout === "stderr") op.summaryLines.push("将标准输出转到错误输出");
    }
    if (!ps && step.routing) {
      const out = step.routing.stdout?.path === "/dev/null", err = step.routing.stderr?.path === "/dev/null";
      if (out || err) op.summaryLines.push("丢弃" + (out && err ? "标准输出和错误输出" : out ? "标准输出" : "错误输出"));
    }
    if (ps && index && !step.options.positions.length && !step.options.has("-path","-literalpath","-id","-name") && steps[index-1]?.options) {
      const prev = steps[index-1];
      let target;
      if (step.ruleId==="ps-remove-item" && prev.ruleId==="ps-get-child-item") target = "上一步列出的" + (prev.options.has("-file") ? "文件" : "项目");
      if (step.ruleId==="ps-stop-process" && prev.ruleId==="ps-get-process") {
        const id = prev.options.get("-id");
        const name = prev.options.get("-name") || prev.options.positions.join("、");
        target = id ? "上一步筛出的 ID 为 " + id + " 的进程" : name ? "上一步筛出的 " + name + " 进程" : "上一步返回的所有进程";
      }
      if (target) {
        op.title = op.title.replace("指定文件",target).replace("正在运行的 进程",target);
        op.summary = op.label + " " + op.title;
        op.summaryLines = op.summaryLines.map(l=>l.replace(/指定路径|指定进程/,target));
      }
    }
    ops.push(op);
    for (const r of step.outputs) ops.push(outputOperation(r));
  }
  if (ops.length) {
    if (ops.length === 1) return ops[0];
    const search = ops.find(o=>o.focus);
    if (search && steps.length <= 3 && ops.every(o=>o.priority <= 2 && !o.unknown)) {
      const f = search.focus;
      if ((!f.path || read && f.path === rhs) && search === ops[1] && (read || ["ps-get-content","bash-cat"].includes(first.ruleId))) {
        f.path = read?.path || first.options.positions.join("、");
        if (f.path) {
          const name = leafName(f.path) + (read?.range || "");
          search.title = name + search.title.slice(f.name.length);
          f.name = name;
        }
      }
      const firstN = last.ruleId === "ps-select-object" && last.options?.get("-first") || last.ruleId === "bash-head" && last.options?.get("-n","--lines");
      if (firstN && search === ops.at(-2)) {
        f.suffix += "，取前 " + firstN + " 项";
        search.title += "，取前 " + firstN + " 项";
      }
      search.summary = search.label + " " + search.title;
      if (last.ruleId === "bash-wc" && last.options?.has("-l") && !last.options.positions.length && search === ops.at(-2) && search.label === "搜索" && !steps.at(-2).options.has("-v","-l","--files-with-matches","--invert-match")) {
        return mergeSteps(line("统计", f.name + " 中匹配" + f.words + "的行数", null, [], 2), ops);
      }
    }
    const main = ops.reduce((a,b)=>b.priority > a.priority ? b : a);
    if (first?.ruleId === "ps-get-child-item" && second?.ruleId === "ps-where-object" && steps[2]?.ruleId === "ps-sort-object" &&
        steps.length === 4 && last.ruleId === "ps-select-object" && last.options?.get("-first") && main.priority <= 2 && ops.length === 4) {
      const title = ops[0].title + "，筛选后按 " + ops[2].title + " 取前 " + last.options.get("-first") + " 项";
      return line("查看", title, ops.map(o=>o.summaryLines.join("，")).join(" → "), ops.flatMap(o=>o.effects), 2);
    }
    const merged = mergeSteps(main, ops);
    delete merged.opaque;
    const writes = ops.filter(o=>o.fileEffect);
    for (const op of writes) if (op !== main || writes.length > 1) merged.effects.push(op.fileEffect);
    if (steps.length > 1 && ops.every(o=>!o.unknown && o.priority <= 2) && ops.filter(o=>o.search).length <= 1) {
      merged.summaryLines = [ops.map(o=>o.summaryLines.join("，")).join(" → ")];
    }
    return merged;
  }
  if (assign && literal !== undefined && assign.operator === "=") {
    ctx.types.set(assign.variable.toLowerCase(),"string");
    return { ...line("保存", "拼接文本到 " + assign.variable, "拼接文本 " + rhs + "，将结果保存到 " + assign.variable), variable:assign.variable.toLowerCase() };
  }
  if (assign) {
    const action = ctx.assignmentAction(stages, ctx.types);
    if (action?.summary && !action.effects.length && !action.ruleId && !action.nestedRuleIds?.length) {
      const summary = action.program && !action.safe ? "调用 " + action.program + "，具体操作未知，将输出保存到 " + assign.variable + assign.member : action.summary;
      return { ...line("保存", "结果到 " + assign.variable + assign.member, summary, [], -1), variable:assign.variable.toLowerCase() };
    }
  }
  const result = flat();
  if (!assign && result.summary === "无法可靠识别命令名") return unknownStep();
  return { ...result, label: "终端", title: result.summary, priority: -1, variable: assign?.variable?.toLowerCase(), prep: !!assign && !result.effects.length && (body || ref) };
}

function describeAssignment(stages, ctx, vars, depth, assignment) {
  const {variable, member, operator, value} = assignment;
  const key = variable.toLowerCase();
  if (operator === "=" && stages.length === 1 && /^\[datetime\]::(?:Utc)?Now$/i.test(value) && !key.startsWith("$env:")) {
    vars.delete(key);
    ctx.types.delete(key);
    return line("保存","当前时间到 " + variable + member,"获取当前" + (/Utc/i.test(value) ? " UTC " : "本地") + "日期和时间，保存到 " + variable + member);
  }
  if (key.startsWith("$env:") && ["=","+="].includes(operator)) {
    vars.delete(key);
    const name = variable.slice(5);
    const fixed = scriptText(value) ?? (/^[-+]?\d+$/.test(value) ? value : undefined);
    const purpose = environmentPurpose(name, fixed);
    const target = "环境变量 " + name + (purpose ? "（" + purpose + "）" : "");
    const path = /^"\$(PWD|env:\w+)([\\/][^"$`]+)"$/i.exec(value);
    const source = fixed !== undefined ? fixed === "" ? "空字符串" : "「" + fixed + "」"
      : path ? (/^pwd$/i.test(path[1]) ? "当前目录" : "环境变量 " + path[1].slice(4) + " 指向的目录") + "下的 " + path[2].slice(1)
      : /^\$null$/i.test(value) ? "空值" : /^\$[\w:]+$/.test(value) ? value + " 的值" : undefined;
    const effects = ["更改当前进程及后续子进程的环境变量 " + name];
    if (stages.length === 1 && source !== undefined) {
      const append = operator === "+=";
      const op = line(append ? "追加" : "设置", "环境变量 " + name, append ? "向" + target + " 追加" + source : "将" + target + " 设为" + source, effects, 0);
      return { ...op, environment:name, fixed:append ? undefined : fixed };
    }
    const rhs = pipeline([value, ...stages.slice(1)],ctx,vars,depth);
    rhs.summaryLines.push("将" + (stages.length > 1 ? "管道最终" : "") + "输出" + (operator === "+=" ? "追加到" : "保存到") + target);
    rhs.effects.push(...effects);
    return rhs;
  }
  const op = pipeline(stages,ctx,vars,depth);
  if (operator === "=" && !op.variable && !value.includes("$(") && (stages.length > 1 || ctx.stage(value)?.ruleId)) {
    op.summaryLines = [...op.summaryLines, "将" + (stages.length > 1 ? "整条管道的最终" : "") + "结果保存到 " + variable + member];
    op.variable = key;
    ctx.types.delete(key);
  }
  return op;
}

function sequence(groups, ctx, vars, depth) {
  ctx = { ...ctx, types:new Map() };
  if (!groups?.length || depth > 12 || (ctx.budget.visited += groups.length) > 400) return line("终端", "部分操作无法识别");
  const ops = [];
  let stopped = false;
  for (const { stages, joiner } of groups) {
    const node = stages.length === 1 && (ctx.family === "powershell" ? powerShellStructure(stages[0]) : stages[0].node);
    const conditional = ["&&","||"].includes(joiner);
    const assignment = !node && ctx.family === "powershell" && powerShellAssignment(stages[0]);
    if (conditional) ctx.types.clear();
    const prefix = !node && ctx.family === "bash" ? stages[0].tokens : [];
    let count = 0;
    while (prefix[count]?.assignment) count++;
    const settings = prefix.slice(0,count).map(bashSetting).filter(Boolean);
    let op;
    if (node) op = structureOperation(node,ctx,vars,depth);
    else if (assignment) op = describeAssignment(stages,ctx,vars,depth,assignment);
    else if (count && count === prefix.length && stages.length === 1 && !stages[0].redirections.length && !prefix.some(t=>t.substitutions.length)) {
      for (const [index,s] of settings.entries()) {
        vars.delete(s.name);
        if (s.operator === "=" && !prefix[index].dynamic && !prefix[index].variable) vars.set(s.name,{body:s.value});
      }
      op = line("设置","Bash 变量 " + settings.map(s=>s.name).join("、"), settings.map(s=>s.detail), [], -1);
    } else {
      op = pipeline(stages,ctx,vars,depth);
      if (count && count < prefix.length) op.summaryLines.unshift("仅为本次调用临时设置环境变量，" + settings.map(s=>s.detail).join("，"));
    }
    const stored = assignment && vars.get(assignment.variable.toLowerCase());
    if (stored?.body) stored.producer = op;
    if (op.variable && !conditional) {
      const previous = ops.findLast(o=>o.variable === op.variable);
      if (previous) previous.prep = op.prep = false;
    }
    if (conditional || node || op.unknown || op.opaque || typeof stages[0] === "string" && /^(?:clear-variable|remove-variable|clv|rv)\b/i.test(stages[0])) {
      if (op.unknown || node && node.type === "if" && node.branches.some(b => typeof b.body === "string" && powerShellAssignment(b.body))) for (const prev of ops) if (prev.prep && !prev.path) prev.prep = false;
      vars.clear();
      ctx.types.clear();
    }
    const previous = ops.at(-1);
    if (op.unknown && !op.condition && previous?.unknown && !conditional && !previous.condition && !node) {
      previous.summaryLines = ["有 " + (++previous.unknown) + " 个步骤未能识别"];
      continue;
    }
    if (conditional) {
      const condition = joiner === "&&" ? "成功" : "失败";
      const search = ops.at(-1)?.search && ctx.family === "powershell";
      const previous = ops.at(-1)?.condition ? "前面的条件链" : "前面的操作";
      op = scoped(op, (search ? "查找操作" : previous) + condition + "时" + (ctx.family === "bash" && joiner === "||" ? "（返回非零状态）" : ""));
      if (search && joiner === "&&") op.summaryLines.push("只要求操作执行成功，不要求找到匹配内容");
    }
    if (stopped) {
      const guarded = scoped(op, "前面的检查通过后");
      if (ops.at(-1)?.condition === guarded.condition) guarded.summaryLines = op.summaryLines;
      op = guarded;
    }
    if (typeof stages[0] === "string" && /^(throw|exit|return)\b/i.test(stages[0])) {
      const [verb, ...args] = stages[0].split(/\s+/);
      const value = args.join(" ");
      const stop = /^throw$/i.test(verb) ? line("停止","执行","报告错误并停止 " + value)
        : /^return$/i.test(verb) ? line("返回","调用处","返回调用处" + (value ? "，输出 " + value : ""))
        : line("退出","PowerShell",value ? "以 " + value + " 为退出码退出 PowerShell" : "退出 PowerShell");
      ops.push(op.condition ? scoped(stop,op.condition) : stop);
      if (!conditional) break;
      continue;
    }
    if (node?.type === "if" && node.branches.some(b=>typeof b.body === "string" && /^\s*(?:throw|return|exit)\b/i.test(b.body))) stopped = true;
    if (op.opaque && !node && !conditional && !count) addInvocation(ops,op);
    else ops.push(op);
  }
  const visible = ops.filter(o => !o.prep);
  const environment = visible.filter(o=>o.environment && !o.condition);
  if (environment.length > 1) {
    const git = environment.filter(o=>/^GIT_CONFIG_(?:COUNT|KEY_\d+|VALUE_\d+)$/.test(o.environment));
    const config = new Map(git.map(o=>[o.environment,o.fixed]));
    const count = Number(config.get("GIT_CONFIG_COUNT"));
    if (groups.every(g=>!["&&","||"].includes(g.joiner) && typeof g.stages[0] === "string" && !powerShellStructure(g.stages[0])) && count > 0 && Number.isInteger(count) && git.length === count*2+1 && config.size === git.length &&
        git.every(o=>o.fixed !== undefined) && visible.slice(visible.indexOf(git[0]),visible.indexOf(git.at(-1))+1).every(o=>o.environment)) {
      const entries = Array.from({length:count},(_,i)=>[config.get("GIT_CONFIG_KEY_"+i),config.get("GIT_CONFIG_VALUE_"+i)]);
      if (entries.every(([k,v])=>k && v !== undefined)) {
        git.at(-1).summaryLines.push("为后续 Git 调用提供临时配置：" + entries.map(([k,v])=>k + " 设为" + (v === "" ? "空字符串" : "「" + v + "」")).join("，"));
      }
    }
    for (const op of environment) op.effects = [];
    environment[0].effects = ["更改当前进程及后续子进程的环境变量 " + [...new Set(environment.map(o=>o.environment))].join("、")];
  }
  return combine(visible.length ? visible : ops);
}

export function describeOperations(groups, context) {
  const ctx = { ...context, ids: new Set(), budget:{visited:0} };
  const { label, title, summary, summaryLines, effects, focus, compact } = (groups.length > 1 && relatedGroups(groups, ctx)) || sequence(groups, ctx, new Map(), 0);
  let display;
  if (!focus && label !== "终端") {
    const parts = /^([^（]+)((?:（[^）]*）)+)$/.exec(title);
    if (parts || /\.[\w-]+(?: |$)/.test(title)) display = { name: parts?.[1] || title, suffix: parts?.[2] || "" };
  }
  if (compact) display = { compact };
  if (focus) display = { search:true, name:title.slice(0,title.length-focus.suffix.length), suffix:focus.suffix };
  return { ...(display && {display}), label, title: title.trim().replace(/[\r\n]+/g, " "), summary: summary.trim().replace(/[\r\n]+/g, " "), summaryLines, effects, ruleIds: [...ctx.ids] };
}
