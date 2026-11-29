// Static, common command forms. Unknown options fall back to the dictionary.
function staticValue(token) {
  if (!token || token.dynamic || token.opaque || !token.value || /[\r\n]/.test(token.value)) return null;
  if (!token.quoted && /[$@(){};|<>]/.test(token.value)) return null;
  return token.value;
}

function readArguments(base, shell) {
  const { match, args } = base;
  const native = shell === "bash" || match.rule.shell === "any";
  const normalize = (name) => native ? name : name.toLowerCase();
  const parameters = new Set(Object.keys(match.rule.parameters ?? {}).map(normalize));
  const switches = new Set((match.rule.switches ?? []).map(normalize));
  const values = new Map();
  const positions = [];
  const paths = [];
  const forwards = ["npm-run", "pnpm-run", "npm-exec", "pnpm-exec", "uv-run", "bash-xargs"].includes(base.ruleId);
  let ended = false;
  let unknown = false;
  let subcommand = (match.rule.subcommand ?? "").split(" ").filter(Boolean);
  const store = (name, value = true) => values.set(name, [...(values.get(name) ?? []), value]);
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    const value = staticValue(token);
    if (value === null) { unknown = true; continue; }
    if (subcommand[0]?.startsWith("-") && value === subcommand[0]) { subcommand = subcommand.slice(1); continue; }
    if (forwards && !subcommand.length && positions.length) { positions.push(value); continue; }
    if (!ended && value === "--" && (native && shell === "bash" || !token.quoted)) { ended = true; continue; }
    if (!ended && value.startsWith("-") && (native || !token.quoted)) {
      let [name, ...attached] = value.split(native ? "=" : ":");
      name = normalize(name);
      // GNU sed's optional backup suffix must be attached to -i.
      if (match.command === "sed" && /^-i./.test(value)) { store("-i", value.slice(2)); continue; }
      if (match.command === "sed" && ["-i", "--in-place"].includes(name)) { store(name, attached.join("=")); continue; }
      if (parameters.has(name)) {
        const argument = attached.length ? attached.join(native ? "=" : ":") : staticValue(args[++index]);
        if (argument === null || argument === undefined) unknown = true;
        else store(name, argument);
      } else if (switches.has(name)) {
        if (!attached.length || !native && attached.join(":").toLowerCase() === "$true") store(name);
        else if (native || attached.join(":").toLowerCase() !== "$false") unknown = true;
      } else if (native && /^-[^-].+/.test(value)) {
        const letters = value.slice(1);
        for (let offset = 0; offset < letters.length; offset += 1) {
          const flag = `-${letters[offset]}`;
          if (parameters.has(flag)) {
            const argument = letters.slice(offset + 1) || staticValue(args[++index]);
            if (argument === null || argument === undefined) unknown = true;
            else store(flag, argument);
            break;
          }
          if (switches.has(flag)) store(flag);
          else unknown = true;
        }
      } else unknown = true;
    } else if (subcommand.length && value === subcommand[0]) subcommand = subcommand.slice(1);
    else { positions.push(value); if (ended) paths.push(value); }
  }
  if (subcommand.length) unknown = true;
  return {
    positions, paths, unknown,
    has: (...names) => names.some((name) => values.has(name)),
    get: (...names) => names.flatMap((name) => values.get(name) ?? []).at(-1),
    all: (...names) => names.flatMap((name) => values.get(name) ?? []),
  };
}

const quoted = (items) => items.map((item) => `「${item}」`).join("、");

export function enhanceKnownCommand(base, shell) {
  if (base.match.rule.source !== "built-in" || base.match.rule.edited) return base;
  const { ruleId: id, match } = base;
  const a = readArguments(base, shell);
  const { positions: p, has, get } = a;
  const describe = (summary, effects = base.effects) => ({ ...base, summary, effects });
  const at = p.length ? quoted(p) : "标准输入";
  const inPlace = has("-i", "--in-place");
  // Keep known effects even when the expression itself cannot be explained.
  if (id === "bash-sed") {
    const files = has("-e", "-f") ? p : p.slice(1);
    base = { ...base, effects: inPlace ? [`修改${files.length ? quoted(files) : "指定文件"}中的文本`] : [] };
  }
  if (id === "curl") {
    const file = get("-o", "--output");
    base = { ...base, effects: ["访问网络", ...(file && file !== "-" ? [`将响应写入「${file}」，同名文件可能被覆盖`] : [])] };
  }
  if (a.unknown) return base;

  if (id === "git-rev-list") return describe([
    has("--count") ? "统计 Git 提交数量" : has("--objects") ? "列出 Git 提交及其可达对象" : "列出 Git 提交 ID",
    `范围${p.length ? at : has("--all") ? "所有引用" : "指定提交"}`,
    has("--all") && "包含所有引用", get("-n", "--max-count") && `最多 ${get("-n", "--max-count")} 条`,
    get("--since") && `自「${get("--since")}」起`, get("--until") && `截至「${get("--until")}」`,
    has("--reverse") && "反向排列", has("--first-parent") && "只沿第一父提交遍历", has("--no-merges") && "排除合并提交",
    get("-C") && `仓库「${get("-C")}」`, "显示在输出中",
  ].filter(Boolean).join("，"), []);
  if (id === "git-cat-file") return describe([
    has("-t") ? "查看 Git 对象类型" : has("-s") ? "查看 Git 对象大小（字节）" : has("-e") ? "检查 Git 对象是否存在" : has("--batch-check") ? "批量查询 Git 对象属性" : "读取 Git 对象内容",
    p.length ? at : "对象取自标准输入", has("--batch-all-objects") && "包含对象库中的所有对象", get("-C") && `仓库「${get("-C")}」`,
    !has("-e") && "显示在输出中",
  ].filter(Boolean).join("，"), []);
  if (id === "python-compileall") return describe([
    `编译${p.length ? at : "Python 模块搜索路径下"}的 Python 源码并检查语法`, has("-l") && "不递归子目录",
    has("-f") && "强制重新编译", has("-q") && "减少输出", get("-j") && `并行任务数 ${get("-j")}`,
    get("-x") && `排除匹配「${get("-x")}」的路径`, `将字节码写入${has("-b") ? "源文件旁的 .pyc 文件" : "__pycache__ 缓存目录"}`,
  ].filter(Boolean).join("，"), ["创建或更新 .pyc 字节码缓存文件"]);
  if (id === "tsc") {
    if (has("--version", "-v", "--help", "-h")) return describe(has("--version", "-v") ? "显示 TypeScript 编译器版本" : "显示 TypeScript 编译器帮助", []);
    const noEmit = has("--noEmit");
    const target = get("--project", "-p") ? `配置「${get("--project", "-p")}」指定的项目` : p.length ? at : "当前 tsconfig.json 指定的项目";
    return describe([noEmit ? `检查 ${target} 的 TypeScript 类型，不生成编译文件` : `编译 ${target}`,
      has("--build", "-b") && "按项目引用构建", has("--emitDeclarationOnly") && !noEmit && "只生成类型声明文件",
      get("--outDir") && !noEmit && `输出目录「${get("--outDir")}」`, has("--watch", "-w") && "监听文件变化持续检查",
      has("--incremental") && "保存增量构建信息"].filter(Boolean).join("，"),
    [...(!noEmit ? [has("--emitDeclarationOnly") ? "创建或更新类型声明文件" : "创建或更新编译输出文件"] : []), ...(has("--incremental", "--build", "-b") ? ["可能更新 TypeScript 构建信息缓存"] : [])]);
  }
  if (id === "ruff-check") {
    const fix = has("--fix", "--fix-only") && !has("--no-fix", "--diff");
    return describe([`检查${p.length ? at : "当前目录"}的 Python 代码`, fix && "自动修复可修复的问题", has("--diff") && "仅输出修复差异",
      get("--select") && `选择规则「${get("--select")}」`, get("--ignore") && `忽略规则「${get("--ignore")}」`,
      has("--unsafe-fixes") && "允许使用不安全修复", get("--config") && `配置「${get("--config")}」`].filter(Boolean).join("，"),
    fix ? ["修改 Python 源文件中的可修复问题"] : []);
  }
  if (id === "ruff-format") {
    const check = has("--check", "--diff");
    return describe([`${check ? "检查" : "格式化"}${p.length ? at : "当前目录"}的 Python 代码格式`,
      check && "不写回源文件", has("--diff") && "输出格式化差异", get("--line-length") && `行长度 ${get("--line-length")}`,
      get("--config") && `配置「${get("--config")}」`].filter(Boolean).join("，"), check ? [] : ["将格式化结果写回 Python 源文件"]);
  }

  if (id === "ps-get-clipboard") return describe(`读取剪贴板中的文本${has("-raw") ? "，作为一段完整文本输出" : "，按行输出"}`, []);
  if (id === "ps-set-clipboard") {
    const value = get("-value") ?? p[0];
    const text = value ? `文本「${value}」` : "管道输入的文本";
    return describe(`${has("-whatif") ? "仅预演：" : ""}将${text}${has("-append") ? "追加到" : "写入"}剪贴板${has("-passthru") ? "，同时输出写入的文本" : ""}`,
      has("-whatif") ? [] : [has("-append") ? "向剪贴板追加文本" : "替换剪贴板中的文本"]);
  }
  if (id === "ps-get-computerinfo") return describe(`查看本机操作系统与硬件信息${get("-property") ?? p[0] ? `，显示字段「${get("-property") ?? p[0]}」` : ""}`, []);
  if (id === "ps-get-ciminstance") {
    const name = get("-classname") ?? p[0];
    const computer = get("-computername");
    return describe([get("-query") ? `执行 CIM 查询「${get("-query")}」` : `查询${name ? ` CIM 类「${name}」` : "系统管理信息"}`,
      computer && `目标计算机「${computer}」`, get("-namespace") && `命名空间「${get("-namespace")}」`,
      get("-filter") && `筛选条件「${get("-filter")}」`, get("-property") && `显示字段「${get("-property")}」`, has("-keyonly") && "只读取关键属性", "输出查询对象"].filter(Boolean).join("，"),
    computer ? [`连接计算机「${computer}」查询管理信息`] : []);
  }
  if (id === "ps-get-psdrive") return describe([`列出 PowerShell 驱动器${get("-name") ?? p[0] ? `「${get("-name") ?? p[0]}」` : "及其根路径"}`,
    get("-psprovider") && `提供程序「${get("-psprovider")}」`, get("-scope") && `作用域「${get("-scope")}」`].filter(Boolean).join("，"), []);
  if (id === "ps-get-executionpolicy") return describe(has("-list") ? "按作用域列出 PowerShell 脚本执行策略"
    : `查看${get("-scope") ? `「${get("-scope")}」作用域的` : "当前生效的"} PowerShell 脚本执行策略`, []);
  if (id === "ps-resolve-dnsname") {
    const name = get("-name") ?? p[0];
    return describe([`查询${name ? `「${name}」的` : "名称对应的"} DNS 记录`, get("-type") && `记录类型「${get("-type")}」`,
      get("-server") && `DNS 服务器「${get("-server")}」`, has("-cacheonly") && "只查询本地缓存", has("-dnsonly") && "仅使用 DNS 协议", has("-tcponly") && "使用 TCP", has("-nohostsfile") && "跳过 hosts 文件"].filter(Boolean).join("，"),
    has("-cacheonly") ? [] : ["可能向 DNS 服务器发送查询"]);
  }
  if (id === "ps-get-netipaddress") return describe(["查看网络接口的 IP 地址与前缀信息",
    ...[["-interfacealias", "接口"], ["-interfaceindex", "接口编号"], ["-addressfamily", "地址族"], ["-ipaddress", "IP 地址"], ["-type", "地址类型"], ["-addressstate", "地址状态"]]
      .filter(([key]) => get(key)).map(([key, title]) => `${title}「${get(key)}」`)].join("，"), []);

  if (id === "pip-uninstall") return describe(`从当前 Python 环境卸载${p.length ? quoted(p) : "指定软件包"}${get("-r", "--requirement") ? `，包名取自「${get("-r", "--requirement")}」` : ""}${has("-y", "--yes") ? "，跳过确认" : ""}`,
    ["移除 Python 环境中已安装的软件包"]);
  if (id === "pip-freeze") return describe(["按 requirements 格式将已安装 Python 包及版本显示在输出中", has("--all") && "包含引导工具包", has("--local") && "只列出当前环境的包",
    has("--user") && "只列出用户安装的包", get("--exclude") && `排除「${get("--exclude")}」`, get("--path") && `安装路径「${get("--path")}」`,
    has("--exclude-editable") && "排除可编辑安装的包", get("-r", "--requirement") && `沿用「${get("-r", "--requirement")}」中的顺序与注释`].filter(Boolean).join("，"), []);
  if (id === "pip-check") return describe("检查当前 Python 环境的依赖，输出缺失包或版本冲突的检查结果", []);

  if (id === "ps-out-file") {
    const path = get("-filepath", "-literalpath") ?? p[0];
    if (!path) return base;
    return describe(base.summary, has("-whatif") ? [] : [has("-append") ? `向文件追加格式化输出到「${path}」`
      : has("-noclobber") ? `目标不存在时写入文件「${path}」` : `写入文件「${path}」，同名文件可能被覆盖`]);
  }

  if (["ps-copy-item", "ps-move-item", "ps-rename-item"].includes(id)) {
    const source = get("-path", "-literalpath") ?? p[0];
    const destination = get(id === "ps-rename-item" ? "-newname" : "-destination") ?? p[get("-path", "-literalpath") ? 0 : 1];
    if (!source || !destination || p.length > (get("-path", "-literalpath") ? 1 : 2)) return base;
    const verb = id === "ps-copy-item" ? "复制到" : id === "ps-move-item" ? "移动到" : "重命名为";
    const summary = `${has("-whatif") ? "仅预演：" : ""}将「${source}」${verb}「${destination}」${has("-recurse") ? "，包含子目录" : ""}`;
    return describe(summary, has("-whatif") ? [] : [id === "ps-rename-item" ? `更改「${source}」的名称为「${destination}」`
      : `${id === "ps-copy-item" ? "创建目标副本" : "移动原有内容"}到「${destination}」，同名项可能被覆盖`]);
  }
  if (["ps-compress-archive", "ps-expand-archive"].includes(id)) {
    const source = get("-path", "-literalpath") ?? p[0];
    const destination = get("-destinationpath") ?? p[get("-path", "-literalpath") ? 0 : 1];
    if (!source) return base;
    const compress = id === "ps-compress-archive";
    if (compress && !destination) return base;
    const target = destination ? `「${destination}」` : "压缩包同名目录";
    const summary = compress ? `将「${source}」压缩为 ZIP 文件${target}` : `将 ZIP 文件「${source}」解压到${target}`;
    return describe(`${has("-whatif") ? "仅预演：" : ""}${summary}${has("-force") ? "，覆盖已有内容" : ""}${has("-update") ? "，更新压缩包内容" : ""}`,
      has("-whatif") ? [] : [`${compress ? "写入 ZIP 文件" : "创建解压文件到"}${target}${has("-force", "-update") ? "，可能覆盖已有内容" : ""}`]);
  }
  if (id === "ps-get-nettcpconnection") {
    const filters = [["-localport", "本地端口"], ["-remoteport", "远程端口"], ["-state", "连接状态"], ["-owningprocess", "所属进程 ID"]]
      .filter(([key]) => get(key)).map(([key, title]) => `${title}「${get(key)}」`);
    return describe(["查看 TCP 连接", ...filters].join("，"), []);
  }
  if (id === "ps-test-netconnection") {
    const host = get("-computername") ?? p[0];
    if (!host) return base;
    return describe(`检查「${host}」${get("-port") ? `端口 ${get("-port")} 的 TCP` : "的网络"}连通性${has("-traceroute") ? "，跟踪网络路由" : ""}`, [`访问网络：${host}`]);
  }
  if (["rg", "bash-grep"].includes(id)) {
    if (a.all("-e", "--regexp").length > 1) return base;
    const files = id === "rg" && has("--files");
    const pattern = get("-e", "--regexp") ?? (!files ? p[0] : null);
    const paths = files || get("-e", "--regexp") ? p : p.slice(1);
    if (!files && !pattern) return base;
    const where = paths.length ? quoted(paths) : id === "rg" ? "当前目录" : "标准输入";
    const summary = files ? `列出${where}中可搜索的文件` : `在${where}中搜索「${pattern}」${has("-l", "--files-with-matches") ? "，只显示匹配的文件名" : "，显示匹配的行"}`;
    return describe([summary, has("-n", "--line-number") && "显示行号", has("-i", "--ignore-case") && "忽略大小写",
      has("-F", "--fixed-strings") && "按字面文本匹配", get("-g", "--glob") && `路径符合「${get("-g", "--glob")}」`,
      has("-r", "-R", "--recursive") && "包含子目录", has("-v", "--invert-match") && "改为选择不匹配的行"].filter(Boolean).join("，"), []);
  }
  if (["bash-head", "bash-tail"].includes(id)) {
    const count = get("-n", "--lines") ?? "10";
    if (!/^\d+$/.test(count) || has("-c", "--bytes")) return base;
    return describe(`读取${at}的${id === "bash-head" ? "前" : "末尾"} ${count} 行${has("-f", "--follow", "-F") ? "，持续显示新增内容" : ""}`, []);
  }
  if (["bash-cp", "bash-mv"].includes(id)) {
    if (p.length < 2) return base;
    const target = p.at(-1);
    const verb = id === "bash-cp" ? "复制到" : "移动到";
    const protectedFile = has("-n", "--no-clobber");
    return describe(`将${quoted(p.slice(0, -1))}${verb}「${target}」${has("-r", "-R", "--recursive", "-a", "--archive") ? "，包含子目录" : ""}${protectedFile ? "，保护已有文件" : ""}${has("-i", "--interactive") ? "，覆盖前询问" : ""}`,
      [`${id === "bash-cp" ? "生成副本" : "移动原有内容"}到「${target}」，${protectedFile ? "仅写入不存在的目标" : has("-i", "--interactive") ? "确认后可能覆盖同名文件" : "同名文件可能被覆盖"}`]);
  }
  if (id === "bash-rm" && p.length) return describe(`删除${at}${has("-r", "-R", "--recursive") ? "，包含子目录及其内容" : ""}${has("-f", "--force") ? "，不因不存在的文件报错" : ""}`, [`删除${at}${has("-r", "-R", "--recursive") ? "及目录内的内容" : ""}`]);
  if (id === "bash-mkdir" && p.length) return describe(`创建目录${at}${has("-p", "--parents") ? "，同时创建缺少的父目录" : ""}`, [`创建目录${at}${has("-p", "--parents") ? "及缺少的父目录" : ""}`]);
  if (id === "curl") {
    if (a.all("-o", "--output").length > 1) return base;
    const url = p.length === 1 && /^https?:\/\//i.test(p[0]) ? p[0] : null;
    if (!url) return base;
    const data = has("-d", "--data", "--data-raw", "--data-binary", "--json");
    const method = get("-X", "--request") ?? (has("-I", "--head") ? "HEAD" : data ? "POST" : "GET");
    const output = get("-o", "--output");
    return describe([`向 ${url} 发送 ${method} 请求`, has("-L", "--location") && "跟随地址跳转", has("-I", "--head") && "只获取响应头",
      data && "携带请求数据", output && output !== "-" ? `将响应保存到「${output}」` : "将响应显示在输出中"].filter(Boolean).join("，"), base.effects);
  }
  if (id === "bash-sed") {
    if (has("-f") || a.all("-e").length > 1) return base;
    const expression = get("-e") ?? p[0];
    const files = get("-e") ? p : p.slice(1);
    const input = files.length ? quoted(files) : "标准输入";
    const range = /^(\d+),(\d+)p$/.exec(expression ?? "");
    const substitute = /^s([^\w\s\\])([^\n]*?)\1([^\n]*?)\1(g?)$/.exec(expression ?? "");
    const suffix = get("-i", "--in-place");
    const effects = inPlace ? [`修改${input}中的文本${typeof suffix === "string" && suffix ? `，备份后缀「${suffix}」` : ""}`] : [];
    if (range && has("-n", "--quiet")) return describe(`${inPlace ? "仅保留" : "显示"}${input}的第 ${range[1]} 至 ${range[2]} 行`, effects);
    if (substitute && !/[&\\]/.test(substitute[3]) && !/[.\[\]*^$\\]/.test(substitute[2])) {
      const quiet = has("-n", "--quiet");
      return describe(`将${input}中每行${substitute[4] ? "所有匹配的" : "首个匹配的"}「${substitute[2]}」替换为「${substitute[3]}」${quiet ? "，此写法不输出处理结果" : ""}${inPlace ? quiet ? "，用空输出覆盖原文件" : "，写回原文件" : quiet ? "" : "，显示处理结果"}`,
        inPlace && quiet ? [`清空${input}中的内容`] : effects);
    }
    return base;
  }
  if (id === "bash-awk") {
    const expression = /^\{\s*print\s+\$(\d+)\s*;?\s*\}$/.exec(p[0] ?? "");
    if (!expression) return base;
    return describe(`输出${p.length > 1 ? quoted(p.slice(1)) : "标准输入"}的${expression[1] === "0" ? "每一整行" : `每行第 ${expression[1]} 个字段`}${get("-F") ? `，使用分隔符「${get("-F")}」` : ""}`, []);
  }
  if (id === "bash-cut" && get("-f", "--fields")) return describe(`从${at}中${get("-d", "--delimiter") ? `按分隔符「${get("-d", "--delimiter")}」` : "按制表符"}提取字段 ${get("-f", "--fields")}`, []);
  if (id === "bash-wc" && has("-l", "--lines") && !has("-w", "--words", "-c", "--bytes", "-m", "--chars")) return describe(`统计${at}的行数`, []);
  if (id === "bash-xargs") {
    const tool = p[0] ?? "echo";
    return describe(`将输入内容作为参数执行「${tool}」${get("-n", "--max-args") ? `，每次最多传入 ${get("-n", "--max-args")} 个参数` : ""}${has("-0", "--null") ? "，以空字符分隔输入项" : ""}`, [`执行「${tool}」，影响取决于被调用命令`]);
  }
  if (id.startsWith("git-")) {
    const directory = get("-C");
    const scope = directory ? `，仓库目录「${directory}」` : "";
    if (id === "git-bisect") {
      const action = p[0];
      if (!action) return describe(`显示 Git 二分查找用法${scope}`, []);
      if (["log", "visualize", "view", "terms"].includes(action)) return describe(`查看 Git 二分查找的${action === "log" ? "操作日志" : action === "terms" ? "判定术语" : "剩余提交"}${scope}`, []);
      if (action === "reset") return describe(`结束 Git 二分查找${p[1] ? `并切换到「${p[1]}」` : "并返回开始前的位置"}${scope}`, ["清除二分查找状态，可能切换工作树"]);
      const description = action === "start" ? `开始 Git 二分查找${p.length > 1 ? `，范围${quoted(p.slice(1))}` : ""}`
        : ["good", "bad", "skip"].includes(action) ? `将${p.length > 1 ? quoted(p.slice(1)) : "当前提交"}标记为${action === "good" ? "正常" : action === "bad" ? "有问题" : "跳过"}，继续 Git 二分查找`
          : action === "run" ? `运行${quoted(p.slice(1))}自动判断 Git 二分查找中的提交` : base.summary;
      return describe(description + (has("--no-checkout") ? "，不切换工作树" : "") + scope, [has("--no-checkout") ? "更改 Git 二分查找状态" : "更改 Git 二分查找状态，可能切换检出的提交", ...(action === "run" ? ["执行指定的测试命令"] : [])]);
    }
    if (id === "git-archive") {
      if (has("--list", "-l")) return describe(`列出 Git 支持的归档格式${scope}`, []);
      const output = get("-o", "--output");
      const remote = get("--remote");
      return describe(`将 Git ${p[0] ? `提交「${p[0]}」` : "指定提交"}中的${p.length > 1 ? quoted(p.slice(1)) : "文件"}导出为${get("--format") ? ` ${get("--format").toUpperCase()} ` : ""}归档${output ? `，保存到「${output}」` : "，写到标准输出"}${get("--prefix") ? `，归档内路径前缀「${get("--prefix")}」` : ""}${remote ? `，来源仓库「${remote}」` : ""}${scope}`,
        [...(output ? [`写入归档文件「${output}」，同名文件可能被覆盖`] : []), ...(remote ? ["连接指定仓库获取归档，远程地址可能访问网络"] : [])]);
    }
    if (id === "git-shortlog") return describe(`按${get("--group") ? `「${get("--group")}」` : "作者"}汇总 Git 提交${p.length ? `，范围${at}` : ""}${has("-s", "--summary") ? "，只显示提交数量" : ""}${has("-n", "--numbered") ? "，按提交数量排序" : ""}${has("-e", "--email") ? "，显示邮箱" : ""}${scope}`, []);
    if (id === "git-submodule-update") return describe(`更新${p.length ? quoted(p) : "Git 子模块"}到${has("--remote") ? "远程跟踪分支的提交" : "父仓库记录的提交"}${has("--init") ? "，初始化未注册的子模块" : ""}${has("--recursive") ? "，包含嵌套子模块" : ""}${has("--merge") ? "，合并到子模块当前分支" : has("--rebase") ? "，变基子模块当前分支" : ""}${has("--no-fetch") ? "，跳过获取提交" : ""}${get("--depth") ? `，克隆深度 ${get("--depth")}` : ""}${scope}`,
      ["更改子模块工作树或当前分支", ...(!has("--no-fetch") ? ["缺少提交或子模块时可能联网获取或克隆"] : has("--init") ? ["缺少子模块时仍可能联网克隆"] : []), ...(has("--force") ? ["可能覆盖子模块的本地改动"] : [])]);
    if (id === "git-log") {
      const count = get("-n", "--max-count");
      if (!count && !p.length) return base;
      return describe(`查看 Git ${count ? `最近 ${count} 条` : ""}提交记录${p.length ? `，范围${at}` : ""}${has("--oneline") ? "，每条提交显示一行" : ""}${scope}`, []);
    }
    if (id === "git-diff" && p.length) return describe(`查看 Git ${has("--staged", "--cached") ? "暂存区的" : ""}差异，范围${at}${has("--stat") ? "，显示变更统计" : ""}${has("--name-only") ? "，只列出文件名" : ""}${scope}`, []);
    if (id === "git-restore" && p.length && !has("--patch")) {
      const area = has("--staged") ? has("--worktree") ? "暂存区和工作区" : "暂存区" : "工作区";
      return describe(`恢复 Git ${area}中的${at}${get("--source", "-s") ? `，来源「${get("--source", "-s")}」` : ""}${scope}`, [`覆盖${area}中的${at}，可能丢弃其中的改动`]);
    }
    if (id === "git-reset") {
      if (a.paths.length) return describe(`重置 Git 暂存区中的${quoted(a.paths)}${p.length > a.paths.length ? `，来源「${p[0]}」` : ""}${scope}`, [`更改暂存区中的${quoted(a.paths)}`]);
      if (p.length > 1) return base;
      const target = p[0] ?? "HEAD";
      if (!p.length && !has("--soft", "--hard")) return describe(`重置 Git 暂存区到当前提交，保留工作区${scope}`, ["更改 Git 暂存区"]);
      if (p.length && !has("--soft", "--mixed", "--hard") && !/^(?:HEAD(?:[~^]\d*)*|refs\/.+|[a-f\d]{7,40})$/.test(target)) {
        return describe(`重置 Git 引用或暂存区，目标「${target}」${scope}`, [`可能更改 Git 提交位置或暂存区，取决于「${target}」是提交还是路径`]);
      }
      const mode = has("--hard") ? "同时重置暂存区和工作区" : has("--soft") ? "保留暂存区和工作区" : "重置暂存区，保留工作区";
      return describe(`将 Git 提交位置重置到「${target}」，${mode}${scope}`, [`更改 Git 提交位置到「${target}」${has("--hard") ? "，丢弃已跟踪文件的本地改动" : has("--soft") ? "" : "，更改暂存区"}`]);
    }
    if (id === "git-clean") return describe(`${has("-n", "--dry-run") ? "仅预演：" : ""}清理 Git 未跟踪的文件${p.length ? `，范围${at}` : ""}${has("-d") ? "，包含目录" : ""}${has("-x") ? "，包含忽略的文件" : has("-X") ? "，仅清理忽略的文件" : ""}${scope}`,
      has("-n", "--dry-run") ? [] : [`${has("-f", "--force") ? "删除" : "按仓库配置可能删除"}${p.length ? at : "工作树中"}未跟踪的${has("-d") ? "文件和目录" : "文件"}${has("-x", "-X") ? "，包含忽略的文件" : ""}`]);
  }
  if (id === "bash-jq") {
    const field = /^\.([\w]+)(\[\])?$/.exec(p[0] ?? "");
    if (!field) return base;
    return describe(`从${p.length > 1 ? quoted(p.slice(1)) : "标准输入"}的 JSON 数据中提取 ${field[1]} 字段${field[2] ? "，逐项输出" : ""}${has("-r", "--raw-output") ? "，字符串以文本形式输出" : ""}${has("-c", "--compact-output") ? "，每条结果压缩为一行" : ""}`, []);
  }
  if (["bash-stat", "bash-file"].includes(id) && p.length) return describe(`查看${at}的${id === "bash-stat" ? "文件属性" : "文件类型"}${get("-c", "--format") ? `，使用格式「${get("-c", "--format")}」` : ""}${has("-i", "--mime") ? "，显示 MIME 类型和编码" : ""}${has("-L", "--dereference") ? "，跟随符号链接" : ""}`, []);
  if (id === "bash-ps" && has("-e", "-A", "a")) return describe(`查看所有进程${has("-f", "u") ? "的完整信息" : ""}`, []);
  if (id === "bash-ps" && get("-p", "--pid")) return describe(`查看进程 ID 为「${get("-p", "--pid")}」的进程${get("-o", "--format") ? `，显示字段「${get("-o", "--format")}」` : ""}`, []);
  if (id === "bash-ps" && p.length === 1 && ["aux", "ax", "a"].includes(p[0])) return describe(`查看${p[0] === "a" ? "带终端的" : "所有"}进程${p[0].includes("u") ? "，包含用户和资源使用信息" : ""}`, []);
  if (id === "pip-list") return describe(`列出${has("--outdated") ? "可更新的" : "已安装的"} Python 包${get("--format") ? `，以 ${get("--format").toUpperCase()} 格式输出` : ""}`,
    has("--outdated", "--uptodate") ? ["访问软件包索引查询版本"] : []);

  if (/^(npm|pnpm|uv)-/.test(id)) {
    const folder = get("--prefix", "--dir", "-C", "--project", "--directory");
    const scope = folder ? `，项目目录「${folder}」` : "";
    const workspace = get("--workspace", "-w", "--filter");
    const finish = (summary, effects) => describe(summary + scope + (workspace ? `，工作区「${workspace}」` : ""), effects);
    const offline = has("--offline");
    const dry = has("--dry-run");
    if (id === "npm-view") return finish(`查询 npm 包${p[0] ? `「${p[0]}」` : "（当前项目）"}的${p.length > 1 ? `字段${quoted(p.slice(1))}` : "发布信息"}${has("--json") ? "，以 JSON 格式输出" : ""}${offline ? "，使用离线缓存" : ""}`,
      offline ? [] : ["访问软件包索引查询信息"]);
    if (id === "npm-pack") return finish(`${dry ? "仅预演：列出将打包的文件" : "生成 npm .tgz 归档"}${p.length ? `，来源${at}` : "，来源当前项目"}${get("--pack-destination") ? `，保存到「${get("--pack-destination")}」` : !dry ? "，保存到当前目录" : ""}${has("--ignore-scripts") ? "，跳过生命周期脚本" : ""}`,
      [...(!dry ? ["创建或覆盖 .tgz 归档文件"] : []), ...(!has("--ignore-scripts") ? ["可能执行打包生命周期脚本"] : []), ...(!offline && p.some((value) => !/^(?:[./\\]|[a-z]:)/i.test(value)) ? ["可能联网获取待打包的软件包"] : [])]);
    if (id === "npm-audit") {
      const fix = p[0] === "fix";
      return finish([fix ? `${dry ? "仅预演：" : ""}尝试修复 npm 依赖中的已知安全漏洞` : "检查 npm 依赖的已知安全漏洞并输出报告",
        has("--json") && "以 JSON 格式输出", get("--audit-level") && `失败阈值「${get("--audit-level")}」`,
        fix && has("--package-lock-only") && "只更新锁文件", fix && has("--force") && "允许超出版本约束的修复"].filter(Boolean).join("，"),
      ["向软件包索引发送依赖信息并查询漏洞报告", ...(fix && !dry ? [has("--package-lock-only") ? "更改依赖锁文件" : "更改依赖环境和锁文件", ...(!has("--ignore-scripts", "--package-lock-only") ? ["可能执行依赖生命周期脚本"] : [])] : [])]);
    }
    if (id === "uv-venv") return finish(`创建 Python 虚拟环境「${p[0] ?? ".venv"}」${get("--python", "-p") ? `，解释器「${get("--python", "-p")}」` : ""}${has("--seed") ? "，安装种子工具包" : ""}${has("--clear") ? "，先清除目标目录" : ""}`,
      [has("--clear") ? "清除目标目录内容并创建虚拟环境" : "创建或更新虚拟环境目录", ...(!offline ? ["解释器缺失时可能联网下载 Python", ...(has("--seed") ? ["可能联网下载种子工具包"] : [])] : [])]);
    if (id === "uv-pip-install") return finish(`${dry ? "仅预演：" : ""}向${get("--target") ? `目录「${get("--target")}」` : has("--system") ? "系统 Python 环境" : "Python 环境"}安装${p.length ? at : "软件包"}${get("-r", "--requirement") ? `，依赖清单「${get("-r", "--requirement")}」` : ""}${get("-e", "--editable") ? `，可编辑安装「${get("-e", "--editable")}」` : ""}${has("--upgrade", "-U") ? "，升级已有包" : ""}${get("--python", "-p") ? `，解释器「${get("--python", "-p")}」` : ""}${offline ? "，使用离线缓存" : ""}`,
      [...(!dry ? ["更改 Python 环境或指定目录中的软件包"] : []), ...(!offline ? ["可能联网解析或下载软件包"] : [])]);
    if (id === "uv-pip-show") return finish(`显示已安装 Python 包${p.length ? at : ""}的版本、安装位置和依赖信息${has("--files", "-f") ? "，列出安装文件" : ""}${get("--python", "-p") ? `，解释器「${get("--python", "-p")}」` : ""}`, []);
    if (id === "npm-outdated") return finish(`查询${p.length ? quoted(p) : "项目依赖"}的当前版本、版本约束内可用版本和最新版本${has("--global", "-g") ? "，作用于全局环境" : ""}${has("--json") ? "，以 JSON 格式输出" : ""}${offline ? "，使用离线缓存" : ""}`, offline ? [] : ["访问软件包索引查询版本"]);
    if (id === "npm-update") return finish(`${dry ? "仅预演：" : ""}在版本约束内更新${p.length ? quoted(p) : "项目依赖"}${has("--global", "-g") ? "，作用于全局环境" : ""}${has("--ignore-scripts") ? "，跳过生命周期脚本" : ""}${offline ? "，使用离线缓存" : ""}${has("--package-lock-only") ? "，只更新锁文件" : ""}${has("--save") ? "，同步更新依赖声明" : ""}`,
      [...(!offline ? ["可能访问软件包索引"] : []), ...(!dry ? [has("--package-lock-only") ? "更改依赖锁文件" : has("--global", "-g") ? "更改全局依赖环境" : `更改已安装依赖${has("--no-save") ? "" : "和锁文件"}${has("--save") ? "及依赖声明" : ""}`,
        ...(!has("--ignore-scripts", "--package-lock-only") ? ["可能执行依赖定义的生命周期脚本"] : [])] : [])]);
    if (id === "pnpm-add") return finish(`为${has("--global", "-g") ? "全局环境" : "项目"}添加依赖${p.length ? quoted(p) : ""}${has("--save-dev", "-D") ? "，作为开发依赖" : has("--save-optional", "-O") ? "，作为可选依赖" : ""}${has("--save-exact", "-E") ? "，保存精确版本" : ""}${has("--lockfile-only") ? "，只更新依赖声明和锁文件" : ""}${offline ? "，使用离线缓存" : ""}${has("--ignore-scripts") ? "，跳过生命周期脚本" : ""}`,
      [...(!offline ? ["可能访问软件包索引下载或解析依赖"] : []), has("--global", "-g") ? "更改全局依赖环境" : `更改依赖声明和锁文件${has("--lockfile-only") ? "" : "及已安装依赖"}`, ...(!has("--ignore-scripts", "--lockfile-only") ? ["可能执行依赖定义的生命周期脚本"] : [])]);
    if (id === "pnpm-remove") return finish(`从${has("--global", "-g") ? "全局环境" : "项目"}移除依赖${p.length ? quoted(p) : ""}${has("--save-dev", "-D") ? "，仅移除开发依赖声明" : has("--save-prod", "-P") ? "，仅移除生产依赖声明" : has("--save-optional", "-O") ? "，仅移除可选依赖声明" : ""}`,
      [has("--global", "-g") ? "更改全局依赖环境" : "更改依赖目录、依赖声明和锁文件"]);
    if (id === "pnpm-list") return finish(`列出${has("--global", "-g") ? "全局环境" : "项目"}已安装依赖的版本与依赖树${p.length ? `，筛选${at}` : ""}${get("--depth") ? `，显示深度 ${get("--depth")}` : ""}${has("--recursive", "-r") ? "，包含各工作区" : ""}${has("--json") ? "，以 JSON 格式输出" : ""}`, []);
    if (id === "pnpm-why") return finish(`显示哪些包依赖${p.length ? quoted(p) : "指定包"}${has("--recursive", "-r") ? "，包含各工作区" : ""}${has("--json") ? "，以 JSON 格式输出" : ""}`, []);
    if (id === "uv-remove") return finish(`从 Python 项目移除依赖${p.length ? quoted(p) : ""}${has("--dev") ? "，选择开发依赖" : ""}${get("--group", "--optional") ? `，选择依赖组「${get("--group", "--optional")}」` : ""}${has("--no-sync") ? "，不更新项目环境" : ""}${has("--frozen") ? "，保留锁文件" : ""}${offline ? "，使用离线缓存" : ""}`,
      ["更改项目依赖声明", ...(!has("--frozen", "--locked") ? ["更新项目锁文件"] : []), ...(!has("--no-sync") ? ["同步项目环境"] : []), ...(!offline && (!has("--frozen") || !has("--no-sync")) ? ["可能访问软件包索引"] : [])]);
    if (id === "uv-lock") {
      const check = has("--check", "--locked", "--check-exists");
      return finish(`${has("--check-exists") ? "检查 uv.lock 是否存在" : check ? "检查 uv.lock 是否与项目依赖一致" : "解析 Python 项目依赖并更新 uv.lock"}${has("--upgrade", "-U") ? "，尝试升级全部依赖" : ""}${get("--upgrade-package") ? `，尝试升级「${get("--upgrade-package")}」` : ""}${offline ? "，使用离线缓存" : ""}`,
        [...(!offline && !has("--check-exists") ? ["可能访问软件包索引解析依赖"] : []), ...(!check ? ["写入或更新项目锁文件 uv.lock"] : [])]);
    }
    if (id === "uv-tree") return finish(`显示 Python 项目${has("--invert") ? "的反向依赖树" : "的依赖树"}${get("--package") ? `，选择包「${get("--package")}」` : ""}${get("--depth") ? `，显示深度 ${get("--depth")}` : ""}${has("--frozen") ? "，直接使用现有锁文件" : ""}${has("--locked") ? "，要求锁文件保持最新" : ""}${offline ? "，使用离线缓存" : ""}`,
      has("--frozen") ? [] : [...(!offline ? ["可能访问软件包索引解析依赖"] : []), ...(!has("--locked") ? ["必要时更新项目锁文件 uv.lock"] : [])]);
    if (["npm-run", "pnpm-run"].includes(id)) return p[0]
      ? finish(`运行项目定义的脚本「${p[0]}」${has("--ignore-scripts") ? "，跳过关联的生命周期脚本" : ""}`, [`执行项目定义的脚本「${p[0]}」`])
      : finish("列出项目定义的脚本", []);
    if (["pnpm-exec", "npm-exec", "uv-run"].includes(id) && p[0]) return finish(`在项目环境中执行工具「${p[0]}」`,
      [`执行「${p[0]}」，影响取决于工具本身`, ...(id === "npm-exec" ? ["可能联网下载 npm 包"] : []),
        ...(id === "uv-run" && !has("--no-sync") ? ["可能同步项目环境", ...(!offline ? ["可能访问软件包索引"] : [])] : [])]);
    if (id === "uv-sync") return finish(`同步 Python 项目环境${dry ? "，仅预演" : ""}${offline ? "，使用离线缓存" : ""}`,
      [...(!offline ? [dry ? "预演仍可能访问软件包索引" : "访问软件包索引"] : []), ...(!dry ? ["更新项目环境和锁文件"] : [])]);
    if (["npm-install", "pnpm-install", "npm-uninstall", "uv-add"].includes(id)) {
      const remove = id === "npm-uninstall";
      const dev = has("--save-dev", "-D", "--dev");
      const names = p.length ? quoted(p) : "项目声明的依赖";
      const summary = `${dry ? "仅预演：" : ""}${remove ? "移除" : id === "uv-add" ? "为项目添加" : "安装"}${names}${dev ? "，作为开发依赖" : ""}${get("--group") ? `，加入依赖组「${get("--group")}」` : ""}${get("--optional") ? `，作为可选依赖「${get("--optional")}」` : ""}${has("--global", "-g") ? "，作用于全局环境" : ""}${offline ? "，使用离线缓存" : ""}${has("--ignore-scripts") ? "，跳过生命周期脚本" : ""}${has("--no-save") ? "，保留依赖声明和锁文件" : ""}`;
      const lockOnly = has("--package-lock-only", "--lockfile-only");
      return finish(summary, [...(!remove && !offline ? [dry ? "预演仍可能访问软件包索引" : "访问软件包索引下载依赖"] : []),
        ...(!dry ? [id === "uv-add" ? `更改项目依赖声明${has("--frozen") ? "" : "、锁文件"}${has("--no-sync") ? "" : "和项目环境"}` : lockOnly ? "更改依赖锁文件" : has("--global", "-g") ? "更改全局依赖环境" : has("--no-save") ? "更改已安装的依赖目录" : "更改项目依赖和锁文件",
          ...(!remove && !lockOnly && !has("--ignore-scripts") && id !== "uv-add" ? ["可能执行依赖定义的生命周期脚本"] : [])] : [])]);
    }
  }
  return base;
}
