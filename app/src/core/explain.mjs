import { powerShellStatement, splitPowerShell, tokenizePowerShell } from "./powershell.mjs";
import { parseBash } from "./bash.mjs";

export const EXPLANATION_VERSION = 3;
const ALLOWED_RULE_KEYS = new Set(["id", "shell", "command", "subcommand", "summary", "parameters", "switches", "effects", "examples"]);

function lineAt(text, index) {
  return text.slice(0, index).split("\n").length;
}

function validateRules(rules, sourceName, baseLine, group = "rules") {
  if (!Array.isArray(rules)) throw new Error(`${sourceName}:${baseLine}: ${group} 必须是数组。`);
  const ids = new Set();
  for (let index = 0; index < rules.length; index += 1) {
    const rule = rules[index];
    const ruleLocation = `${sourceName}:${baseLine}（${group} 第 ${index + 1} 条）`;
    if (!rule || typeof rule !== "object" || Array.isArray(rule)) throw new Error(`${ruleLocation}: 规则必须是对象。`);
    const unknown = Object.keys(rule).find((key) => !ALLOWED_RULE_KEYS.has(key));
    if (unknown) throw new Error(`${ruleLocation}: 包含未知字段 ${unknown}。`);
    if (typeof rule.id !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(rule.id)) throw new Error(`${ruleLocation}: 规则 id 格式无效。`);
    if (ids.has(rule.id)) throw new Error(`${ruleLocation}: 规则 id 重复：${rule.id}。`);
    ids.add(rule.id);
    if (!["powershell", "pwsh", "bash", "any"].includes(rule.shell)) throw new Error(`${ruleLocation}: shell 必须是 powershell、pwsh、bash 或 any。`);
    if (typeof rule.command !== "string" || !/^[\w.+-]+(?:\.exe)?$/i.test(rule.command)) throw new Error(`${ruleLocation}: command 必须是单个命令名。`);
    if (rule.subcommand !== undefined && (typeof rule.subcommand !== "string" || !rule.subcommand.trim())) throw new Error(`${ruleLocation}: subcommand 必须是非空字符串。`);
    if (typeof rule.summary !== "string" || !rule.summary.trim() || rule.summary.length > 240) throw new Error(`${ruleLocation}: summary 必须是 1–240 字符。`);
    if (rule.parameters !== undefined && (!rule.parameters || typeof rule.parameters !== "object" || Array.isArray(rule.parameters))) throw new Error(`${ruleLocation}: parameters 必须是对象。`);
    for (const [parameter, description] of Object.entries(rule.parameters ?? {})) {
      if (!/^-{1,2}[\w-]+(?::[\w-]+)?$/i.test(parameter) || typeof description !== "string" || !description.trim()) {
        throw new Error(`${ruleLocation}: parameters 中的参数名或说明无效。`);
      }
    }
    for (const key of ["switches", "effects", "examples"]) {
      if (rule[key] !== undefined && (!Array.isArray(rule[key]) || rule[key].some((item) => typeof item !== "string" || !item.trim()))) {
        throw new Error(`${ruleLocation}: ${key} 必须是非空字符串数组。`);
      }
    }
  }
}

function readRuleBlock(markdown, sourceName) {
  if (typeof markdown !== "string") throw new TypeError("规则文件内容必须是文本。");
  const blocks = [...markdown.matchAll(/^```json[ \t]*\r?\n([\s\S]*?)^```[ \t]*\r?$/gim)];
  if (blocks.length !== 1) throw new Error(`${sourceName}:1: 需要且只能有一个 JSON 围栏规则块。`);
  const block = blocks[0];
  const baseLine = lineAt(markdown, block.index);
  let parsed;
  try {
    parsed = JSON.parse(block[1]);
  } catch (error) {
    const offset = Number(error.message.match(/position\s+(\d+)/i)?.[1] ?? 0);
    throw new Error(`${sourceName}:${baseLine + lineAt(block[1], offset)}: JSON 格式错误：${error.message}`);
  }
  const start = block.index + block[0].indexOf("\n") + 1;
  return { parsed, line: baseLine + 1, start, end: start + block[1].length };
}

export function parseRuleMarkdown(markdown, sourceName = "rules.md") {
  const { parsed, line } = readRuleBlock(markdown, sourceName);
  if (parsed?.version !== 1) throw new Error(`${sourceName}:${line}: 规则块必须使用 version: 1。`);
  validateRules(parsed.rules, sourceName, line);
  return parsed.rules.map((rule) => ({ ...rule, source: sourceName }));
}

export function parseCompleteRuleMarkdown(markdown, sourceName = "rules.md") {
  const { parsed, line, start, end } = readRuleBlock(markdown, sourceName);
  if (parsed?.version !== 2) throw new Error(`${sourceName}:${line}: 规则块必须使用 version: 2。`);
  validateRules(parsed.builtinRules, sourceName, line, "builtinRules");
  validateRules(parsed.customRules, sourceName, line, "customRules");
  const ids = parsed.processedBuiltinIds;
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(id)) || new Set(ids).size !== ids.length) {
    throw new Error(`${sourceName}:${line}: processedBuiltinIds 必须是无重复的规则 ID 数组。`);
  }
  if (typeof parsed.acceptedDefaults !== "string" || !/^[a-f0-9]{64}$/.test(parsed.acceptedDefaults)) {
    throw new Error(`${sourceName}:${line}: acceptedDefaults 必须是随包规则的有效摘要。`);
  }
  return { document: parsed, start, end };
}

export function mergeRules(builtInRules, customRules) {
  const byId = new Map(builtInRules.map((rule) => [rule.id, rule]));
  for (const rule of customRules) byId.set(rule.id, rule);
  return [...byId.values()].sort((left, right) => Number(right.source !== "built-in") - Number(left.source !== "built-in"));
}

export function shellVariant(shell) {
  const value = String(shell ?? "unknown").trim().toLowerCase().split(/[\\/]/).at(-1);
  if (value === "powershell.exe" || value === "powershell-5.1") return "powershell-5.1";
  if (value === "pwsh.exe" || value === "pwsh") return "pwsh";
  if (["bash.exe", "git-bash", "git-bash.exe"].includes(value)) return "bash";
  return value;
}

export function canonicalShell(shell) {
  const variant = shellVariant(shell);
  return variant === "pwsh" || variant === "powershell-5.1" ? "powershell" : variant;
}

const powerShellAliases = {
  cd: "set-location", pwd: "get-location", ls: "get-childitem", dir: "get-childitem", gci: "get-childitem",
  cat: "get-content", gc: "get-content", sls: "select-string", where: "where-object", "?": "where-object",
  "%": "foreach-object", foreach: "foreach-object", select: "select-object", sort: "sort-object",
  cp: "copy-item", mv: "move-item", rm: "remove-item", del: "remove-item",
};
const gitValueOptions = new Set(["-C", "-c", "--config-env", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--attr-source"]);
const npmValueOptions = new Set(["--prefix", "--workspace", "-w", "--userconfig", "--registry", "--cache"]);
const commandFamilies = new Set(["git", "npm", "pnpm", "pip", "uv", "gh", "docker", "dotnet", "cargo", "go", "ruff", "yarn", "bun", "winget"]);
const gitNested = new Set(["stash", "worktree", "submodule", "remote"]);

function subcommandWords(tokens, command, commandIndex) {
  const after = commandIndex + 1;
  const first = tokens[after];
  if (["python", "python3", "py"].includes(command)) {
    const module = tokens[after + 1];
    return first?.value === "-m" && module && !module.dynamic && !module.opaque ? [first, module] : [];
  }
  if (command === "command") {
    return first?.value === "-v" ? [first] : [];
  }
  const valueOptions = command === "git" ? gitValueOptions : command === "npm" ? npmValueOptions : null;
  let index = after;
  if (valueOptions) {
    for (; index < tokens.length; index += 1) {
      const value = tokens[index].value;
      if (valueOptions.has(value)) { index += 1; continue; }
      if (!value.startsWith("-") || value === "--version" || value === "--") break;
    }
  }
  const words = [];
  for (const token of tokens.slice(index)) {
    if (token.dynamic || token.opaque || !token.value || /\s/.test(token.value) || token.value === "--") break;
    words.push(token);
  }
  return words;
}

function findRule(tokens, shell, variant, rules, commandIndex) {
  const first = tokens[commandIndex];
  const name = first?.value.split(shell === "bash" ? "/" : /[\\/]/).at(-1);
  if (!name || first.opaque || first.dynamic || shell === "powershell" && first.quoted && commandIndex === 0
    || !/^(?:[\w][\w.+-]*|[?%])$/.test(name) || !first.quoted && /[$@(){}=<>]/.test(first.value)) return null;
  if (shell === "powershell" && commandIndex === 0 && /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(name)) return null;
  const lower = shell === "powershell" ? name.toLowerCase() : name;
  const alias = shell === "powershell" && lower === first.value.toLowerCase();
  const command = alias && Object.hasOwn(powerShellAliases, lower) ? powerShellAliases[lower]
    : alias && lower === "curl" && variant === "powershell-5.1" ? "invoke-webrequest" : lower.replace(/\.exe$/i, "");
  const words = subcommandWords(tokens, command, commandIndex);
  const ignoreSubcommandCase = shell === "powershell" && !commandFamilies.has(command) && !["python", "python3", "py"].includes(command);
  const subcommandCase = (word) => ignoreSubcommandCase ? word?.toLowerCase() : word;
  let rule = null;
  let specificity = -1;
  for (const candidate of rules) {
    const ruleShell = canonicalShell(candidate.shell);
    if (ruleShell !== "any" && ruleShell !== shell) continue;
    const candidateName = shell === "powershell" ? candidate.command.toLowerCase() : candidate.command;
    if (candidateName.replace(/\.exe$/i, "") !== command
      && (candidate.source === "built-in" || candidateName !== lower)) continue;
    const subcommand = candidate.subcommand?.trim().split(/\s+/) ?? [];
    if (subcommand.length <= specificity || subcommand.some((word, index) =>
      subcommandCase(word) !== subcommandCase(words[index]?.value))) continue;
    specificity = subcommand.length;
    rule = candidate;
  }
  const firstWord = words[0]?.value;
  const secondWord = words[1]?.value;
  const knownSubcommand = commandFamilies.has(command) && firstWord && (/^[\w][\w-]*$/.test(firstWord) || firstWord === "--version")
    ? [firstWord, command === "git" && gitNested.has(firstWord) && secondWord && /^[\w][\w-]*$/.test(secondWord) ? secondWord : ""].filter(Boolean)
    : [];
  return { rule, command, commandIndex, variant, name: [name, ...knownSubcommand].join(" ") };
}

function inlineCodeOption(tokens, command, commandIndex) {
  const node = ["node"].includes(command);
  const python = ["python", "python3", "py"].includes(command);
  const powershell = ["powershell", "pwsh"].includes(command);
  if (!node && !python && !powershell) return null;
  for (let index = commandIndex + 1; index < tokens.length; index += 1) {
    const value = tokens[index].value.toLowerCase();
    const nodeOption = node && (value === "-e" || value === "-p" || value === "--eval" || value === "--print" || value.startsWith("--eval=") || value.startsWith("--print=") || /^-[ep].+/.test(value));
    const pythonOption = python && (value === "-c" || value === "--command" || value.startsWith("--command=") || /^-c.+/.test(value));
    const powershellOption = powershell && (["-command", "-c", "-encodedcommand", "-e"].includes(value.split(/[=:]/, 1)[0]) || value.startsWith("-command=") || value.startsWith("-encodedcommand="));
    if (nodeOption || pythonOption || powershellOption) {
      const hasInlineValue = value.includes("=") || value.startsWith("-e", 1) || value.startsWith("-p", 1) || (python && /^-c.+/.test(value));
      return { flagIndex: index, bodyIndex: hasInlineValue ? -1 : index + 1 };
    }
  }
  return null;
}

const pathParameters = {
  "-path": "路径",
  "-literalpath": "字面路径",
  "-filepath": "文件",
  "-destination": "目标",
  "-name": "名称",
  "-id": "ID",
  "-filter": "筛选名称",
  "-depth": "递归深度",
  "-encoding": "编码",
  "-pathtype": "路径类型",
  "-pattern": "匹配",
  "-itemtype": "类型",
  "-childpath": "子路径",
  "-newname": "新名称",
  "-stackname": "位置栈",
  "-algorithm": "算法",
  "-property": "属性",
  "-expandproperty": "展开属性",
  "-method": "方法",
  "-outfile": "输出文件",
  "-count": "次数",
  "-seconds": "秒数",
  "-milliseconds": "毫秒数",
  "-timeout": "超时秒数",
  "-scope": "作用域",
  "-file": "脚本",
  "-include": "包含模式",
  "-exclude": "排除模式",
  "-computername": "远程计算机",
  "--workspace": "工作区",
  "--glob": "路径模式",
  "--extension": "扩展名",
  "--output": "输出文件",
};
const switchPhrases = {
  "-recurse": "包含子目录",
  "-file": "只列出文件",
  "-directory": "只列出目录",
  "-name": "只列出名称",
  "-raw": "作为单个字符串读取",
  "-wait": "等待新内容",
  "-append": "追加到末尾",
  "-noclobber": "保护已有文件",
  "-whatif": "仅预演",
  "-isvalid": "检查路径格式",
  "-simplematch": "按字面文本匹配",
  "-casesensitive": "区分大小写",
  "--short": "使用简短格式",
  "--branch": "包含分支信息",
  "--stat": "显示变更统计",
  "--name-only": "只列出文件名",
  "--oneline": "每条提交显示一行",
  "--dry-run": "仅预演",
  "--ignore-scripts": "跳过生命周期脚本",
  "--line-number": "包含行号",
  "--ignore-case": "忽略大小写",
  "--fixed-strings": "按字面文本匹配",
  "--invert-match": "选择不匹配的行",
  "--human-readable": "以易读单位显示大小",
};
const searchCommands = new Set(["grep", "rg", "git"]);
const searchShortSwitches = { "-n": "--line-number", "-i": "--ignore-case", "-F": "--fixed-strings", "-v": "--invert-match" };
const positionalPaths = new Set(["get-childitem", "get-content", "get-item", "test-path", "set-location", "copy-item", "move-item", "remove-item", "set-content", "out-file",
  "resolve-path", "split-path", "push-location", "rename-item", "add-content", "clear-content", "get-itemproperty", "get-filehash", "import-csv", "export-csv"]);

function optionName(token, native, shell) {
  if (token.dynamic || token.quoted && shell === "powershell") return null;
  const name = token.value.split(native ? "=" : ":", 1)[0];
  if (!/^-{1,2}[\w-]+$/.test(name)) return null;
  return native ? name : name.toLowerCase();
}

function literalValue(token) {
  if (!token || token.opaque || token.dynamic || !token.value || /[\r\n]/.test(token.value)) return null;
  if (!token.quoted && /[$@(){};|&<>,]/.test(token.value)) return null;
  return token.value.length <= 80 ? token.value : null;
}

function describeValue(option, value, match) {
  if (option === "-tail" || option === "-totalcount") {
    return /^\d+$/.test(value) ? `读取${option === "-tail" ? "末尾" : "开头"} ${value} 行` : null;
  }
  if (option === "-first" || option === "-last") {
    return /^\d+$/.test(value) ? `选取${option === "-first" ? "开头" : "末尾"} ${value} 个对象` : null;
  }
  if (match.rule.id === "windows-ping" && option === "-n" && /^\d+$/.test(value)) return `发送 ${value} 次`;
  if (["python", "python3", "py"].includes(match.command) && option === "-m") return `模块「${value}」`;
  if (["bash-head", "bash-tail"].includes(match.rule.id) && /^[-+]?\d+$/.test(value)) {
    const unit = ["-n", "--lines"].includes(option) ? "行数" : "字节数";
    return `${unit}「${value}」`;
  }
  return Object.hasOwn(pathParameters, option) ? `${pathParameters[option]}「${value}」` : null;
}

function summarizeArguments(tokens, match, inline, shell) {
  const native = shell === "bash" || match.rule.shell === "any";
  const normalize = (name) => native ? name : name.toLowerCase();
  const parameters = new Set(Object.keys(match.rule.parameters ?? {}).map(normalize));
  const switches = new Set((match.rule.switches ?? []).map(normalize));
  const parts = [];
  const positionals = [];
  let hasUnknownOption = false;
  let hasNamedPath = false;

  for (let index = match.commandIndex + 1; index < (inline?.flagIndex ?? tokens.length); index += 1) {
    const token = tokens[index];
    if (native && token.value === "--" && !token.dynamic && (!token.quoted || shell === "bash")) break;
    const name = optionName(token, native, shell);
    if (token.opaque || token.value.startsWith("@") && !token.quoted) hasUnknownOption = true;
    if (!name) {
      positionals.push(token);
      continue;
    }
    const separator = token.value.indexOf(native ? "=" : ":");
    if (parameters.has(name)) {
      if (["-path", "-literalpath", "-filepath"].includes(name)) hasNamedPath = true;
      const next = tokens[index + 1];
      const valueToken = separator >= 0
        ? { ...token, value: token.value.slice(separator + 1), quoted: token.inlineQuoted || token.quoted }
        : next && (!optionName(next, native, shell) || /^-\d+$/.test(next.value))
          && index + 1 !== inline?.flagIndex ? tokens[++index] : null;
      if (name === "-computername" && match.command === "get-process" && match.variant !== "powershell-5.1") continue;
      const value = literalValue(valueToken);
      const phrase = value && describeValue(name, value, match);
      if (phrase) parts.push(phrase);
      if (searchCommands.has(match.command) && (match.command !== "git" || match.rule.id === "git-grep")
        && Object.hasOwn(searchShortSwitches, name)) parts.push(switchPhrases[searchShortSwitches[name]]);
    } else if (switches.has(name)) {
      if (!native && separator >= 0 && token.value.slice(separator + 1).toLowerCase() !== "$true") continue;
      const phrase = name === "-force" && match.command === "get-childitem"
        ? "包含隐藏项"
        : Object.hasOwn(switchPhrases, name) ? switchPhrases[name] : null;
      if (phrase) parts.push(phrase);
      if (match.rule.id === "git-diff" && ["--staged", "--cached"].includes(name)) parts.push("查看已暂存的变更");
      if (match.rule.id === "git-apply" && name === "--check") parts.push("检查 Git 补丁能否应用");
      if (match.rule.id === "rg" && name === "--files") parts.push("列出可搜索的文件");
      if (match.command === "git" && ["git-clean", "git-rm", "git-mv"].includes(match.rule.id) && name === "-n") parts.push("仅预演");
      if (match.rule.id === "git-status") {
        if (/^-[sb]+$/.test(name) && name.includes("s")) parts.push(switchPhrases["--short"]);
        if (/^-[sb]+$/.test(name) && name.includes("b")) parts.push(switchPhrases["--branch"]);
      }
    } else {
      hasUnknownOption = true;
    }
  }

  const positional = !hasNamedPath && !hasUnknownOption && positionals.length === 1
    && positionalPaths.has(match.command) && literalValue(positionals[0]);
  if (positional) parts.unshift(`路径「${positional}」`);
  if (match.command === "select-string" && !hasUnknownOption && positionals.length === 1
    && !parts.some((part) => part.startsWith("匹配「"))) {
    const pattern = literalValue(positionals[0]);
    if (pattern) parts.unshift(`匹配「${pattern}」`);
  }
  if (inline) parts.push("含内嵌代码，仅概述外层调用");
  return [...new Set(parts)];
}

function bashRedirectionSummary({ operator, target }) {
  const op = operator.replace(/^\d+/, "");
  if (op === ">&" || op === "<&") return "重定向文件描述符";
  if (op === "<<<") return "从字符串提供输入";
  const literal = literalValue(target);
  if (op === "<") return literal ? `从「${literal}」读取输入` : "重定向输入";
  if (op === "<>") return literal ? `打开「${literal}」供读写` : "打开文件供读写";
  if (!literal) return "重定向输出";
  return />>$/.test(op) ? `将输出追加到「${literal}」` : `将输出写入「${literal}」`;
}

function explainStage(stage, rules, shell, variant, atGroupStart) {
  const bash = shell === "bash";
  const tokens = bash ? stage.tokens : tokenizePowerShell(stage);
  const extras = bash ? stage.redirections.map(bashRedirectionSummary) : [];
  const statement = bash ? stage.summary : powerShellStatement(stage, atGroupStart);
  const result = (summary, details = [], ruleId) => ({ summary: [summary, ...extras].filter(Boolean).join("，"), details, ruleId });
  if (statement) return result(statement);
  if (!tokens.length) return extras.length ? result("") : null;
  let commandIndex = 0;
  if (bash) {
    while (tokens[commandIndex]?.assignment) commandIndex += 1;
    if (commandIndex === tokens.length) return result("为 Bash 变量赋值");
  } else if (["&", "."].includes(tokens[0].value) && !tokens[0].quoted) {
    commandIndex = 1;
  }
  const target = tokens[commandIndex];
  if (target && (bash || commandIndex > 0)) {
    if (target.variable || !bash && !target.quoted && target.value.startsWith("$") && !target.opaque) {
      return result("动态调用，目标由变量决定");
    }
    if (target.dynamic || target.opaque) return result("动态调用，目标由表达式决定");
  }
  const match = findRule(tokens, shell, variant, rules, commandIndex);
  if (!match) return result("无法可靠识别命令名");
  if (variant === "powershell" && target.value.toLowerCase() === "curl") {
    return result("curl 的含义取决于 PowerShell 版本");
  }
  if (!match.rule) return result(`${match.name} 词典未定义`);

  const inline = inlineCodeOption(tokens, match.command, match.commandIndex);
  const argumentsSummary = summarizeArguments(tokens, match, inline, shell);
  const checksPatch = match.rule.id === "git-apply" && argumentsSummary.includes("检查 Git 补丁能否应用");
  const listsSearchFiles = match.rule.id === "rg" && argumentsSummary.includes("列出可搜索的文件");
  const base = checksPatch ? "检查 Git 补丁能否应用" : listsSearchFiles ? "列出可搜索的文件"
    : match.rule.summary.trim().replace(/[。！？；]+$/, "");
  const summary = [base, ...argumentsSummary.filter((part) => part !== base)].join("，");
  let details = (match.rule.effects ?? []).filter((effect) => !summary.includes(effect));
  if (checksPatch || argumentsSummary.includes("仅预演")) {
    details = ["git-fetch", "git-push", "git-pull"].includes(match.rule.id) ? ["预演仍可能联系远端"]
      : ["pip-install", "uv-sync"].includes(match.rule.id) ? ["预演仍可能访问软件包索引"] : [];
  } else if (argumentsSummary.includes("追加到末尾") && match.rule.id === "ps-out-file") {
    details = ["向文件追加格式化输出"];
  } else if (argumentsSummary.includes("保护已有文件") && match.rule.id === "ps-out-file") {
    details = ["目标不存在时写入文件"];
  }
  return result(summary, details, match.rule.id);
}

export function explainCommand(command, shell, rules, maxLength = 10000) {
  const result = (summary, details = [], ruleIds = []) => ({ summary, details, ruleVersion: EXPLANATION_VERSION, ruleIds });
  if (typeof command !== "string" || !command.trim()) return result("没有可解释的命令文本。");
  const family = canonicalShell(shell);
  if (family !== "powershell" && family !== "bash") return result("");
  if (command.length > maxLength) return result(`命令超过 ${maxLength.toLocaleString("zh-CN")} 字符解析预算。`);

  const variant = shellVariant(shell);
  const groups = family === "bash" ? parseBash(command) : splitPowerShell(command, variant !== "powershell-5.1");
  if (!groups || variant === "powershell-5.1" && groups.some(({ joiner }) => joiner === "&&" || joiner === "||")) {
    return result("无法可靠识别此 Shell 语法");
  }
  const summaries = [];
  const details = new Set();
  const ruleIds = new Set();
  let inConditionalChain = false;
  for (const { joiner, stages } of groups) {
    const stageSummaries = [];
    for (const [index, stage] of stages.entries()) {
      const explained = explainStage(stage, rules, family, variant, index === 0);
      if (!explained) continue;
      stageSummaries.push(explained.summary);
      for (const detail of explained.details) details.add(detail);
      if (explained.ruleId) ruleIds.add(explained.ruleId);
    }
    if (!stageSummaries.length) continue;
    const condition = joiner === "&&" ? "成功" : joiner === "||" ? "失败" : "";
    const relation = condition ? `若${inConditionalChain ? "前面的条件链" : ""}${condition}，` : "";
    summaries.push(relation + stageSummaries.join(" → "));
    inConditionalChain = Boolean(condition);
  }
  return result(summaries.join("；") || "没有可解释的命令文本。", [...details], [...ruleIds]);
}

