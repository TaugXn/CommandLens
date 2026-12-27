import { describeOperations } from "./operations.mjs";
import { powerShellAssignment, powerShellStatement, splitPowerShell, tokenizePowerShell } from "./powershell.mjs";
import { parseBash } from "./bash.mjs";
import { enhanceKnownCommand } from "./command-specific.mjs";
import { assignmentValue, incrementAction, scriptInvocation } from "./script-input.mjs";

export const EXPLANATION_VERSION = 15;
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
  return { parsed, line: baseLine + 1 };
}

export function parseRuleMarkdown(markdown, sourceName = "rules.md") {
  const { parsed, line } = readRuleBlock(markdown, sourceName);
  if (parsed?.version !== 1) throw new Error(`${sourceName}:${line}: 规则块必须使用 version: 1。`);
  validateRules(parsed.rules, sourceName, line);
  return parsed.rules.map((rule) => ({ ...rule, source: sourceName }));
}

export function parseLegacyCustomRules(markdown, sourceName = "rules.md") {
  const { parsed, line } = readRuleBlock(markdown, sourceName);
  if (parsed?.version !== 2) throw new Error(`${sourceName}:${line}: 规则块必须使用 version: 2。`);
  validateRules(parsed.customRules, sourceName, line, "customRules");
  return parsed.customRules;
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
const pnpmValueOptions = new Set(["--dir", "-C", "--filter"]);
const uvValueOptions = new Set(["--project", "--directory"]);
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
  const valueOptions = command === "git" ? gitValueOptions : command === "npm" ? npmValueOptions
    : command === "pnpm" ? pnpmValueOptions : command === "uv" ? uvValueOptions : null;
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
  "-literalpath": "路径",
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

function bashOutputFiles(redirections) {
  const files = [], bindings = new Map([["1","stdout"],["2","stderr"]]);
  for (const {operator, target} of redirections) {
    const fd = operator.match(/^\d+/)?.[0] || "1";
    const path = target.dynamic ? target.raw : target.value;
    if (operator.endsWith(">&") && /^(?:\d+|-)$/.test(path)) {
      bindings.set(fd,bindings.get(path));
      continue;
    }
    if (operator.endsWith(">&") && target.dynamic) { bindings.delete(fd); continue; }
    const both = operator.startsWith("&") || operator === ">&" && !target.dynamic;
    if (!both && !/^(?:\d+)?(?:>|>>|>\|)$/.test(operator)) continue;
    const file = { path, append:operator.includes(">>"), fd };
    if (path !== "/dev/null") files.push(file);
    bindings.set(fd,file);
    if (both) bindings.set("2",file);
  }
  for (const file of files) {
    const ids = [...bindings].filter(([,f])=>f===file).map(([id])=>id);
    file.unbound = !ids.length;
    file.stream = ids.includes("1") && ids.includes("2") ? "标准输出和错误输出" :
      ids.includes("1") ? "标准输出" : ids.includes("2") ? "错误输出" : "文件描述符 " + file.fd;
  }
  return { files, stdout:bindings.get("1"), stderr:bindings.get("2") };
}

function bashRedirectionSummary({ operator, target }) {
  const op = operator.replace(/^\d+/, "");
  if (op === ">&" || op === "<&") return "重定向文件描述符";
  if (op === "<<<") return "从字符串提供输入";
  if (op === "<<" || op === "<<-") return `从 here-document 多行文本提供输入${target.quoted ? "（不展开变量）" : "（展开变量／表达式）"}`;
  const literal = literalValue(target);
  if (op === "<") return literal ? `从「${literal}」读取输入` : "重定向输入";
  if (op === "<>") return literal ? `打开「${literal}」供读写` : "打开文件供读写";
  if (!literal) return "重定向输出";
  return />>$/.test(op) ? `将输出追加到「${literal}」` : `将输出写入「${literal}」`;
}

function explainStage(stage, rules, shell, variant, atGroupStart) {
  const bash = shell === "bash";
  let tokens = bash ? stage.tokens : tokenizePowerShell(stage);
  const extras = bash ? stage.redirections.map(bashRedirectionSummary) : [];
  const psRedirects = [];
  const routing = bash ? bashOutputFiles(stage.redirections) : null;
  const outputs = routing?.files ?? [];
  if (!bash) {
    const kept = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const redirect = !token.quoted && !token.opaque && /^(\d*|\*)(>>?)(.*)$/.exec(token.raw);
      if (!redirect) { kept.push(token); continue; }
      const destination = redirect[3] || tokens[++i]?.raw;
      if (!destination) { kept.push(token); continue; }
      if (/^&\d$/.test(destination)) extras.push(`将输出流 ${redirect[1] || "1"} 合并到 ${destination.slice(1)}`);
      else {
        const path = destination.replace(/^(['"])(.*)\1$/, "$2");
        if (/^\$null$/i.test(destination)) continue;
        outputs.push({ path, append: redirect[2] === ">>", stream:redirect[1] === "*" ? "各输出流" : redirect[1] === "2" ? "错误输出" : undefined });
        const text = `${redirect[2] === ">>" ? "追加输出到" : "写入输出到"} ${path}${redirect[2] === ">" ? "，覆盖原内容" : ""}`;
        extras.push(text); psRedirects.push(text);
      }
    }
    tokens = kept;
  }
  const statement = bash ? (stage.node ? ({ if: "按条件分支", for: "遍历列表", while: "满足条件时循环" })[stage.node.type] : stage.summary) : powerShellStatement(stage, atGroupStart);
  const redirects = bash ? stage.redirections.filter(({ operator, target }) => target.value !== "/dev/null" && (/^(?:\d+)?(?:>|>>|>\||&>|&>>|<>)$/.test(operator) || operator === ">&" && !target.dynamic && !/^(?:\d+|-)$/.test(target.value)))
    .map(({ operator, target }) => `${operator.includes(">>") ? "追加输出到" : "写入"}${literalValue(target) ? `「${literalValue(target)}」` : "指定文件"}${operator.includes(">>") ? "" : "，已有内容可能被覆盖"}`) : psRedirects;
  const result = (summary, effects = [], ruleId) => ({ summary: [summary, ...extras].filter(Boolean).join("，"), effects: [...effects, ...redirects], ruleId, redirects, outputs, routing, description: summary });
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
  if (!match.rule) return { ...result(`${match.name} 词典未定义`), program:target.value, args:tokens.slice(commandIndex+1) };

  const inline = inlineCodeOption(tokens, match.command, match.commandIndex);
  const argumentsSummary = summarizeArguments(tokens, match, inline, shell);
  const checksPatch = match.rule.id === "git-apply" && argumentsSummary.includes("检查 Git 补丁能否应用");
  const listsSearchFiles = match.rule.id === "rg" && argumentsSummary.includes("列出可搜索的文件");
  const base = checksPatch ? "检查 Git 补丁能否应用" : listsSearchFiles ? "列出可搜索的文件"
    : match.rule.summary.trim().replace(/[。！？；]+$/, "");
  const summary = [base, ...argumentsSummary.filter((part) => part !== base)].join("，");
  let effects = [...(match.rule.effects ?? [])];
  const defaultRule = match.rule.source === "built-in" && !match.rule.edited;
  if (defaultRule && (checksPatch || argumentsSummary.includes("仅预演"))) {
    effects = ["git-fetch", "git-push", "git-pull"].includes(match.rule.id) ? ["预演仍可能联系远端"]
      : ["pip-install", "uv-sync"].includes(match.rule.id) ? ["预演仍可能访问软件包索引"] : [];
  } else if (defaultRule && argumentsSummary.includes("追加到末尾") && match.rule.id === "ps-out-file") {
    effects = ["向文件追加格式化输出"];
  } else if (defaultRule && argumentsSummary.includes("保护已有文件") && match.rule.id === "ps-out-file") {
    effects = ["目标不存在时写入文件"];
  }
  const enhanced = enhanceKnownCommand({ summary, effects, ruleId: match.rule.id, match, args: tokens.slice(commandIndex + 1) }, shell);
  if (defaultRule && ["npx", "uv-run"].includes(match.rule.id)) {
    let nestedIndex = match.rule.id === "uv-run" ? tokens.findIndex((token, index) => index > commandIndex && token.value === "run") + 1 : commandIndex + 1;
    while (nestedIndex < tokens.length) {
      const value = literalValue(tokens[nestedIndex]);
      if (!value) break;
      if (value === "--") { nestedIndex += 1; break; }
      if (Object.hasOwn(match.rule.parameters ?? {}, value.split("=")[0])) nestedIndex += value.includes("=") ? 1 : 2;
      else if (match.rule.switches?.includes(value)) nestedIndex += 1;
      else break;
    }
    const nestedTokens = tokens.slice(nestedIndex);
    const nestedMatch = findRule(nestedTokens, shell, variant, rules, 0);
    if (["tsc", "ruff-check", "ruff-format"].includes(nestedMatch?.rule?.id) || nestedMatch?.rule && !["npx","uv-run"].includes(nestedMatch.rule.id) && (nestedMatch.rule.edited || nestedMatch.rule.source !== "built-in")) {
      const nested = explainStage(bash ? { tokens: nestedTokens, redirections: [] } : nestedTokens.map((token) => token.raw).join(" "), rules, shell, variant, false);
      const wrapperEffects = enhanced.effects.filter((effect) => !effect.includes("影响取决于工具本身"));
      return { ...enhanced, ...result(`${match.rule.id === "npx" ? "通过 npx 执行" : enhanced.summary}：${nested.summary}`,
        [...new Set([...wrapperEffects, ...nested.effects])], match.rule.id), nestedRuleIds: [nested.ruleId] };
    }
  }
  const invocation = scriptInvocation(tokens.slice(commandIndex), match.rule, bash && (!atGroupStart || stage.redirections.some(({ operator }) => /<$|<<<$/.test(operator))));
  const action = { ...enhanced, ...result(invocation ?? enhanced.summary, invocation?.includes("检查语法") ? [] : enhanced.effects, match.rule.id) };
  const notes = [];
  if (invocation?.includes("临时") || invocation?.includes("从标准输入")) {
    notes.push("从标准输入读取脚本，仅解释调用方式");
    if (tokens.some(t=>t.value === "--input-type=module")) notes.push("按 ES module 模式运行");
    if (tokens.some(t=>/^-noprofile$/i.test(t.value))) notes.push("不加载 PowerShell 配置文件");
    const mode = tokens.find(t=>/^-(?:file|command)$/i.test(t.value));
    if (mode) notes.push(`PowerShell 使用 ${mode.value} - 模式`);
  }
  if (defaultRule && match.rule.id === "ps-get-content" && tokens.some(t=>!t.quoted && /^-raw$/i.test(t.raw))) notes.push("将文件内容作为单个字符串读取");
  if (notes.length) action.summaryLines = [action.summary, ...notes];
  return action;
}

const psInteger = /^[-+]?\d+$/;
const psNumber = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[-+]?\d+)?$/i;
const psField = /^[\p{L}\p{N}_]+$/u;
const psReference = /^(\$[\p{L}\p{N}_]+)(?:\.([\p{L}\p{N}_]+))?$/u;

function psLiteral(token) {
  if (!token || token.opaque || token.dynamic || /[\r\n]/.test(token.value)) return null;
  if (token.raw?.startsWith('"') ? /\x60/.test(token.raw.replace(/\x60["$\x60]/g, ""))
    : !token.raw?.startsWith("'") && /\x60/.test(token.raw ?? "")) return null;
  return token.quoted || !/[$@(){};|&<>,"'\[\]]/.test(token.value) ? token.value : null;
}

function psSingle(text) {
  if (text == null) return null;
  const tokens = tokenizePowerShell(text);
  return tokens.length === 1 ? tokens[0] : null;
}

function psScalar(text) {
  const token = psSingle(text);
  const value = psLiteral(token);
  if (value !== null && token.quoted) return `「${value}」`;
  if (psNumber.test(token?.raw ?? "") || psReference.test(token?.raw ?? "")) return token.raw;
  return null;
}

function psList(text, read) {
  if (!text?.trim()) return null;
  const item = /\s*('(?:[^']|'')*'|"(?:[^"\x60]|\x60.)*"|[^\s,'"]+)\s*(,|$)/gy;
  const values = [];
  for (let match; (match = item.exec(text));) {
    const value = read(match[1]);
    if (value === null) return null;
    values.push(value);
    if (!match[2]) return item.lastIndex === text.length ? values : null;
  }
  return null;
}

function psFieldList(text) {
  return psList(text, (item) => {
    const value = psLiteral(psSingle(item));
    return psField.test(value ?? "") ? value : null;
  });
}

function psOptions(tokens, parameters = [], switches = []) {
  const values = new Map();
  const positional = [];
  let active = null;
  for (const token of tokens) {
    const name = optionName({ ...token, dynamic: false }, false, "powershell");
    if (name) {
      if (values.has(name) || !parameters.includes(name) && !switches.includes(name)) return null;
      const attached = token.raw.indexOf(":");
      if (switches.includes(name) && attached >= 0) return null;
      active = parameters.includes(name) ? name : null;
      values.set(name, attached < 0 ? [] : [token.raw.slice(attached + 1)].filter(Boolean));
    } else (active ? values.get(active) : positional).push(token.raw ?? token.value);
  }
  if ([...values].some(([name, parts]) => parameters.includes(name) && !parts.length)) return null;
  return { has: (name) => values.has(name), get: (name) => values.get(name)?.join(" "), positional: positional.join(" ") };
}

function psTable(text) {
  if (!text.startsWith("@{") || !text.endsWith("}")) return null;
  const groups = splitPowerShell(text.slice(2, -1));
  if (!groups) return null;
  const entries = new Map();
  for (const { joiner, stages } of groups) {
    if (joiner === "&&" || joiner === "||" || stages.length !== 1) return null;
    const pair = /^\s*('(?:[^']|'')*'|"[^"]*"|[\p{L}\p{N}_]+)\s*=\s*([\s\S]+)$/u.exec(stages[0]);
    if (!pair) return null;
    const key = psLiteral(psSingle(pair[1]));
    const value = psScalar(pair[2]);
    if (key === null || value === null || entries.has(key.toLowerCase())) return null;
    entries.set(key.toLowerCase(), { key, stringValue: psSingle(pair[2]).quoted });
  }
  return [...entries.values()];
}

function psText(token, context) {
  if (!token?.quoted) return null;
  const value = psLiteral(token);
  if (value !== null) return { summary: `输出文本「${value}」`, text: `文本「${value}」`, safe: true };
  if (!token.raw?.startsWith('"') || /\x60/.test(token.raw)) return null;
  const counted = /^"([^"$]*)\$\(\((Get-ChildItem\s+Env:)\)\.Count\)([^"$]*)"$/i.exec(token.raw);
  if (counted) {
    const query = context.nested(counted[2]);
    if (query?.ruleId !== "ps-get-child-item" || query.match.rule.source !== "built-in") return null;
    const text = `文本「${counted[1]}〈数量〉${counted[3]}」`;
    const beforeText = "统计环境变量数量，并";
    return { summary: `${beforeText}输出${text}`, text, beforeText,
      effects: query.effects, nestedRuleIds: [query.ruleId], safe: true };
  }
  const variables = [...token.value.matchAll(/\$[\p{L}\p{N}_]+/gu)].map(([name]) => name);
  if (!variables.length || /\$[(\{]/.test(token.raw) || token.value.replace(/\$[\p{L}\p{N}_]+/gu, "").includes("$")
    || /\$[\p{L}\p{N}_]+:/u.test(token.value)) return null;
  const text = `文本「${token.value}」（插入 ${[...new Set(variables)].join("、")} 的值）`;
  return { summary: `输出${text}`, text, safe: true };
}

function psExpression(source, context) {
  const tokens = tokenizePowerShell(source);
  const [first, operator, operand] = tokens;
  if (!first) return null;
  const text = tokens.length === 1 ? first.raw ?? "" : source.trim();
  const range = /^([-+]?\d+)\s*\.\.\s*([-+]?\d+)$/.exec(text);
  if (range) {
    const [, start, end] = range;
    const descending = BigInt(start) > BigInt(end);
    return { summary: `生成从 ${start} 到 ${end} 的${descending ? "降序" : ""}整数序列`, range: { start, end }, safe: true };
  }
  const collection = /^(?:\[(ordered|pscustomobject)\]\s*)?(@\{[\s\S]*\}|\$[\p{L}\p{N}_]+)$/iu.exec(text);
  if (collection && (collection[1] || collection[2].startsWith("@{"))) {
    const kind = collection[1]?.toLowerCase();
    const input = collection[2];
    const reference = input.startsWith("$");
    const fields = reference ? context.sources.get(input.toLowerCase())?.fields : psTable(input)?.map(({ key }) => key);
    if (!reference && !fields || reference && kind !== "pscustomobject") return null;
    const labels = fields?.length ? `，字段：${fields.join("、")}` : "";
    const summary = kind === "pscustomobject" ? `将${reference ? ` ${input} ` : "键值集合"}整理成一条记录${labels}`
      : `创建${kind === "ordered" ? "保留添加顺序的" : ""}${fields.length ? "" : "空"}键值集合${labels}`;
    return { summary, fields, safe: true };
  }
  if (tokens.length === 1 && first.raw?.startsWith("@(") && first.raw.endsWith(")")) {
    const input = first.raw.slice(2, -1).trim();
    if (!input) return { summary: "创建空列表", safe: true };
    const items = psList(input, psScalar);
    if (items) return { summary: `创建包含 ${items.length} 项的列表：${items.join("、")}`, safe: true };
    const command = context.nested(input);
    if (!command?.ruleId) return null;
    return { summary: `收集命令结果：${command.summary}`, effects: command.effects,
      nestedRuleIds: [command.ruleId], safe: false };
  }
  if (tokens.length === 1 && first.quoted) return psText(first, context);
  if (tokens.length === 3 && /^-f$/i.test(operator.raw) && (psInteger.test(operand.raw ?? "") || /^\$_$/.test(operand.raw))) {
    const template = psLiteral(first);
    const format = first.quoted && /^([^{}]*)\{0(?::(000))?\}([^{}]*)$/.exec(template ?? "");
    if (format) {
      const [, prefix, padding, suffix] = format;
      const input = operand.raw === "$_" ? "当前项" : ` ${operand.raw} `;
      const example = padding && operand.raw === "$_" ? `，例如「${prefix}001${suffix}」` : "";
      return { summary: `用${input}按模板「${template}」生成文本${padding ? "（数字补零至至少三位）" : ""}${example}`,
        eachFormat: operand.raw === "$_", safe: true };
    }
  }
  const count = /^\((Get-ChildItem\s+Env:)\)\.Count$/i.exec(text);
  if (count) {
    const query = context.nested(count[1]);
    if (query?.ruleId === "ps-get-child-item" && query.match.rule.source === "built-in") {
      return { summary: "统计环境变量数量", effects: query.effects, nestedRuleIds: [query.ruleId], safe: true };
    }
  }
  return null;
}

const psComparisons = { "-eq": "等于", "-ne": "不等于", "-gt": "大于", "-ge": "大于或等于", "-lt": "小于", "-le": "小于或等于" };

function psComparison(text) {
  const condition = /^\s*\$_\.\s*([\p{L}_][\p{L}\p{N}_]*)\s*(-eq|-ne|-gt|-ge|-lt|-le|-match)(?![\p{L}_])/iu.exec(text);
  if (!condition) return null;
  const [, field, operator] = condition;
  const comparison = operator.toLowerCase();
  const operand = psSingle(text.slice(condition[0].length));
  const value = psLiteral(operand);
  if (comparison === "-match" && operand?.quoted && value && /^[^.*+?^${}()[\]\\|]+(?:\|[^.*+?^${}()[\]\\|]+)*$/u.test(value)) {
    const words = value.split("|").map((word) => `「${word}」`);
    return `${field} 包含${words.slice(0, -1).join("")}${words.length > 1 ? "或" : ""}${words.at(-1)}`;
  }
  if (Object.hasOwn(psComparisons, comparison) && value !== null) {
    if (!operand.quoted && psInteger.test(operand.raw)) return `${field} ${psComparisons[comparison]} ${value}`;
    if (operand.quoted && ["-eq", "-ne"].includes(comparison)) return `${field} ${psComparisons[comparison]}「${value}」`;
  }
  return null;
}

function psFilter(args, source, previous) {
  if (args.length === 3 && psField.test(args[0].raw ?? "") && /^-(eq|ne|gt|ge|lt|le)$/i.test(args[1].raw ?? "") && psScalar(args[2].raw) !== null) {
    const phrase = { eq: "等于", ne: "不等于", gt: "大于", ge: "大于或等于", lt: "小于", le: "小于或等于" }[args[1].raw.slice(1).toLowerCase()];
    return { summary: `筛选 ${args[0].raw}${args[0].raw.toLowerCase() === "length" && previous?.fileList ? "（文件长度，字节）" : ""}${phrase} ${psScalar(args[2].raw)} 的条目`, filtered: "这些条目", consumesSource: true, safe: true };
  }
  const block = args.length === 1 ? args[0] : args.length === 2 && /^-filterscript:?$/i.test(args[0].raw) ? args[1] : null;
  if (block?.value !== "<脚本块>") return null;
  const condition = block.raw.slice(1, -1);
  const parts = tokenizePowerShell(condition);
  const connectors = parts.filter(({ raw }) => /^-(and|or)$/i.test(raw ?? ""));
  let predicate;
  if (!connectors.length) predicate = psComparison(condition);
  else if (connectors.length === 1) {
    const index = parts.indexOf(connectors[0]);
    const first = psComparison(parts.slice(0, index).map(({ raw }) => raw).join(" "));
    const second = psComparison(parts.slice(index + 1).map(({ raw }) => raw).join(" "));
    if (first && second) predicate = `${first}${connectors[0].raw.toLowerCase() === "-and" ? "，且 " : "，或 "}${second}`;
  }
  return predicate ? { summary: `${source?.origin ? `从${source.origin}中` : ""}筛选 ${predicate}的条目`,
    filtered: "这些条目", consumesSource: true, safe: true } : null;
}

function psRequest(base) {
  const options = psOptions(base.args, ["-uri", "-method", "-outfile", "-headers", "-contenttype", "-body"],
    ["-usebasicparsing", "-passthru"]);
  if (!options || options.positional || !options.has("-uri") || options.has("-passthru")) return null;
  const value = (name) => psLiteral(psSingle(options.get(name)));
  const uri = value("-uri");
  const url = /^https?:\/\//i.test(uri ?? "") ? URL.parse(uri) : null;
  const address = url && `${url.host}${url.pathname === "/" && !url.search ? "" : url.pathname}${url.search}`;
  const target = url && (url.search || address.length > 80 ? url.host : address);
  const method = options.has("-method") ? value("-method")?.toUpperCase() : "GET";
  const knownMethod = /^(GET|POST|HEAD|PUT|DELETE|TRACE|OPTIONS|MERGE|PATCH)$/.test(method ?? "");
  const outFile = value("-outfile");
  const contentType = value("-contenttype");
  const staticHeaders = !options.has("-headers") || psTable(options.get("-headers"))?.every(({ stringValue }) => stringValue);
  const unknown = [
    ...(!url ? ["-Uri"] : []), ...(!knownMethod ? ["-Method"] : []),
    ...(options.has("-outfile") && !outFile ? ["-OutFile"] : []),
    ...(!staticHeaders ? ["-Headers"] : []),
    ...(options.has("-contenttype") && !contentType ? ["-ContentType"] : []),
    ...(options.has("-body") && psScalar(options.get("-body")) === null ? ["-Body"] : []),
  ];
  const notes = [];
  if (target && target !== address) notes.push(`请求地址：${url.protocol}//${address}`);
  if (contentType) notes.push(`内容类型：${contentType}`);
  if (options.has("-body")) notes.push("请求携带请求体");
  if (unknown.length) notes.push(`这些请求参数需以原文为准：${unknown.join("、")}`);
  const effects = [`访问网络${target ? `：${target}` : ""}`];
  if (options.has("-outfile")) effects.push(`将响应写入${outFile ? `「${outFile}」` : "指定文件"}，同名文件可能被覆盖`);
  if (!url || !knownMethod) {
    if (target) notes.unshift(`请求目标：${target}`);
    return { summary: [base.summary, ...notes].join("，"), effects };
  }
  const getting = base.ruleId === "ps-invoke-restmethod" ? "获取数据" : "获取网页响应";
  const summary = method === "GET" ? `从 ${target} ${getting}` : `向 ${target} 发送 ${method} 请求`;
  const output = options.has("-outfile") ? `，将响应保存到${outFile ? `「${outFile}」` : "指定文件（路径见原文）"}` : "";
  return { summary: [summary + output, ...notes].join("，"), effects,
    request: !options.has("-outfile") && !unknown.length, safe: !unknown.length };
}

function psForEach(args, context) {
  const block = args.length === 1 ? args[0] : args.length === 2 && /^-process:?$/i.test(args[0].raw) ? args[1] : null;
  if (block?.value !== "<脚本块>") return null;
  const body = block.raw.slice(1, -1);
  const groups = splitPowerShell(body);
  if (groups?.length !== 1 || groups[0].stages.length !== 1) return null;
  const stage = groups[0].stages[0];
  const assign = powerShellAssignment(stage);
  if (assign?.operator === "=") {
    const input = psScalar(assign.value);
    if (input === null || /\.\w+/.test(assign.member) && !assign.member.startsWith("[")) return null;
    const dynamicKey = /^\["([\p{L}\p{N}_]+)\$_"\]$/u.exec(assign.member)?.[1];
    const range = context.previous?.range;
    if (dynamicKey) {
      const keys = range ? `${dynamicKey}${BigInt(range.start)} 至 ${dynamicKey}${BigInt(range.end)}` : `名称由 ${dynamicKey} 加当前项组成`;
      return { summary: `依次在 ${assign.variable} 中写入条目（${keys}），值为${input === "$_" ? range ? "对应数字" : "当前项" : input}` };
    }
    if (assign.member && !/^\[(?:"[^"$]+"|'[^']+'|\d+)\]$/.test(assign.member)) return null;
    return { summary: `对每一项，将${input === "$_" ? "当前项" : input}保存到 ${assign.variable}${assign.member}` };
  }
  const formatted = psExpression(stage, context);
  if (formatted?.eachFormat) return { ...formatted, summary: formatted.summary.replace("用当前项", context.previous?.range ? "用每个数字" : "用每一项") };
  const command = context.nested(stage, true);
  if (!command?.ruleId) return null;
  const subject = context.previous?.fileList ? "对每个文件" : "对每一项";
  return { summary: `${subject}：${command.summary}`, effects: command.effects, nestedRuleIds: [command.ruleId] };
}

function psInputLabel(input) {
  if (!input) return null;
  const scalar = psScalar(input);
  if (scalar !== null) return scalar;
  const text = input.trim();
  if (/^@\(\s*\)$/.test(text)) return "空列表";
  const items = psList(text.startsWith("@(") && text.endsWith(")") ? text.slice(2, -1) : text, psScalar);
  return items?.length ? `列表（${items.join("、")}）` : null;
}

function psRuleAction(base, context) {
  if (!base?.match || base.match.rule.source !== "built-in" || base.match.rule.edited) return null;
  const { args, ruleId } = base;
  const { source, previous, hasNext, assigned } = context;
  const options = (parameters, switches) => psOptions(args, parameters, switches);
  const literal = (text) => psLiteral(psSingle(text));
  const field = (text) => {
    const list = psFieldList(text);
    return list?.length === 1 ? list[0] : null;
  };
  const action = (summary, effects = base.effects) => ({ summary, effects, safe: true });
  switch (ruleId) {
    case "ps-join-path": {
      if (args.length === 2 && /^\$PWD$/i.test(args[0].raw) && literal(args[1].raw) !== null) return action(`在当前目录下拼接「${literal(args[1].raw)}」路径`);
      return null;
    }
    case "ps-invoke-webrequest":
    case "ps-invoke-restmethod": return psRequest(base);
    case "ps-where-object": return psFilter(args, source, previous);
    case "ps-foreach-object": return psForEach(args, context);
    case "ps-select-object": {
      const parsed = options(["-expandproperty", "-first", "-last", "-skip", "-property"]);
      if (!parsed || parsed.positional || args.filter((token) => optionName(token, false, "powershell")).length !== 1) return null;
      if (parsed.has("-expandproperty")) {
        const property = field(parsed.get("-expandproperty"));
        if (!property) return null;
        const input = source?.origin ?? previous?.filtered ?? (previous || source ? "上一阶段结果" : "输入数据");
        return { ...action(`${hasNext || assigned ? "取出" : "显示"}${input}的 ${property} 值${hasNext ? "并交给下一步" : ""}`),
          consumesSource: true };
      }
      if (parsed.has("-property")) {
        const fields = psFieldList(parsed.get("-property"));
        return fields && action(`${hasNext || assigned ? "保留" : "显示"}每项的字段：${fields.join("、")}`);
      }
      const selector = ["-first", "-last", "-skip"].find(parsed.has);
      const count = selector && literal(parsed.get(selector));
      return /^\d+$/.test(count ?? "") ? action(`${selector === "-skip" ? "跳过开头" : selector === "-first" ? "只取前" : "只取末尾"} ${count} 项`) : null;
    }
    case "ps-sort-object":
    case "ps-group-object": {
      const sort = ruleId === "ps-sort-object";
      const parsed = options(["-property"], sort ? ["-descending"] : []);
      if (!parsed || parsed.positional && parsed.has("-property")) return null;
      const property = field(parsed.get("-property") ?? parsed.positional);
      if (!property) return null;
      return action(sort ? `按 ${property} 字段从${parsed.has("-descending") ? "大到小" : "小到大"}排列` : `将 ${property} 字段相同的条目放到同一组`);
    }
    case "ps-measure-object": {
      if (!args.length) return action("统计输入一共有多少项");
      const kinds = { "-sum": "合计", "-average": "平均值", "-minimum": "最小值", "-maximum": "最大值" };
      const parsed = options(["-property"], Object.keys(kinds));
      if (!parsed || parsed.positional) return null;
      const property = field(parsed.get("-property"));
      const measures = Object.keys(kinds).filter(parsed.has);
      return property && measures.length === 1 ? action(`计算 ${property} 字段的${kinds[measures[0]]}`) : null;
    }
    case "ps-compare-object": {
      const parsed = options(["-referenceobject", "-differenceobject", "-property"]);
      if (!parsed || parsed.positional) return null;
      const left = psInputLabel(parsed.get("-referenceobject"));
      const right = psInputLabel(parsed.get("-differenceobject"));
      const property = field(parsed.get("-property"));
      return left && right && property ? action(`按 ${property} 字段比较参考数据 ${left} 和待比较数据 ${right}`) : null;
    }
    case "ps-get-member": {
      const parsed = options(["-name"]);
      if (!parsed || parsed.positional) return null;
      const name = literal(parsed.get("-name"));
      if (parsed.has("-name") && !name) return null;
      return action(`查看输入数据的类型、包含的信息和可用操作${name ? `，筛选名称「${name}」` : ""}`);
    }
    case "ps-write-output": {
      const parsed = options(["-inputobject"]);
      if (!parsed || parsed.positional && parsed.has("-inputobject")) return null;
      const raw = parsed.get("-inputobject") ?? parsed.positional;
      const token = psSingle(raw);
      const value = psScalar(raw);
      if (value === null) return null;
      const input = token.quoted ? `文本${value}` : ` ${value}`;
      return action(hasNext ? `把${input}${token.quoted ? "" : " "}交给下一步` : `输出${input}`);
    }
    case "ps-tee-object": {
      const parsed = options(["-filepath", "-literalpath", "-variable"], ["-append"]);
      if (!parsed || parsed.positional) return null;
      const targets = ["-filepath", "-literalpath", "-variable"].filter(parsed.has);
      if (targets.length !== 1) return null;
      const [kind] = targets;
      const target = literal(parsed.get(kind));
      if (!target || parsed.has("-append") && kind !== "-filepath") return null;
      const keep = hasNext ? "把一份结果交给下一步" : "输出一份结果";
      if (kind === "-variable") return psField.test(target) ? { ...action(`${keep}，另一份保存到变量 $${target}`, []), safe: false } : null;
      return action(`${keep}，另一份${parsed.has("-append") ? "追加到" : "写入（覆盖同名文件）"}「${target}」`,
        [`${parsed.has("-append") ? "追加输出到" : "写入并覆盖"}「${target}」`]);
    }
    case "ps-out-string": return args.length ? null : action("把前面的显示结果整理成文本");
    case "ps-convertfrom-json":
    case "ps-convertto-json": {
      const from = ruleId === "ps-convertfrom-json";
      const parsed = options(from ? ["-inputobject"] : ["-inputobject", "-depth"], from ? [] : ["-compress"]);
      if (!parsed || parsed.positional || !parsed.has("-inputobject") && !previous && !source) return null;
      const input = psInputLabel(parsed.get("-inputobject"));
      const depth = literal(parsed.get("-depth"));
      if (parsed.has("-inputobject") && input === null || parsed.has("-depth") && !/^\d+$/.test(depth ?? "")) return null;
      const subject = input ? ` ${input} ` : from ? "前面文本" : "前面的数据";
      const summary = from ? `读出${subject}中的 JSON 数据` : `将${subject}整理成 JSON 文本`;
      return action([summary, depth && `序列化深度 ${depth}`, parsed.has("-compress") && "压缩输出格式"].filter(Boolean).join("，"));
    }
    case "ps-import-csv":
    case "ps-export-csv": {
      const importing = ruleId === "ps-import-csv";
      const parsed = options(["-path", "-literalpath", "-delimiter", "-encoding"],
        importing ? [] : ["-append", "-noclobber", "-whatif", "-notypeinformation"]);
      if (!parsed || parsed.has("-append") && parsed.has("-noclobber")
        || [parsed.has("-path"), parsed.has("-literalpath"), Boolean(parsed.positional)].filter(Boolean).length !== 1) return null;
      const path = literal(parsed.get("-path") ?? parsed.get("-literalpath") ?? parsed.positional);
      const delimiter = literal(parsed.get("-delimiter"));
      const encoding = literal(parsed.get("-encoding"));
      if (!path || parsed.has("-delimiter") && [...(delimiter ?? "")].length !== 1 || parsed.has("-encoding") && !encoding) return null;
      const summary = importing ? `读取 CSV 表格「${path}」中的各行`
        : `${parsed.has("-whatif") ? "仅预演：" : ""}把前面的数据按列${parsed.has("-append") ? "追加到" : "写入"} CSV 表格「${path}」`;
      const effects = importing || parsed.has("-whatif") ? [] : [`${parsed.has("-append") ? "追加 CSV 数据到" : parsed.has("-noclobber") ? "仅在文件不存在时写入" : "写入 CSV 数据并可能覆盖"}「${path}」`];
      return action([summary, delimiter !== null && `使用分隔符「${delimiter}」`, encoding && `编码「${encoding}」`,
        parsed.has("-noclobber") && "保护已有文件", parsed.has("-notypeinformation") && "不写入类型信息"].filter(Boolean).join("，"), effects);
    }
    default: return null;
  }
}

function psNestedCommand(source, rules, variant, perItem) {
  const groups = splitPowerShell(source);
  if (groups?.length !== 1 || groups[0].stages.length !== 1) return null;
  const base = explainStage(groups[0].stages[0], rules, "powershell", variant, true);
  if (!base?.match || base.args.some(({ opaque, dynamic, raw }) => opaque || dynamic || !raw || /^[>@]/.test(raw))) return null;
  if (perItem && base.ruleId === "ps-get-content" && base.match.rule.source === "built-in" && !base.match.rule.edited) {
    const options = psOptions(base.args, ["-literalpath", "-path", "-tail"]);
    const path = options && !options.positional && options.has("-literalpath") !== options.has("-path")
      && (options.get("-literalpath") ?? options.get("-path"));
    const tail = options?.get("-tail");
    if (path?.toLowerCase() === "$_.fullname" && /^\d+$/.test(tail ?? "")) {
      return { ...base, summary: tail === "1" ? "读取最后一行" : `读取末尾 ${tail} 行` };
    }
  }
  if (base.args.some(({ raw, quoted }) => !quoted && /[$@{}()<>]/.test(raw))) return null;
  return base;
}

function psPreference(value) {
  return value.toLowerCase() === "stop" ? "设置为遇到 PowerShell 错误时停止" : `将 $ErrorActionPreference 设置为「${value}」`;
}

function psAssignmentAction(assignment, context, rules, variant, singleStage) {
  if (!assignment.value) return null;
  const target = assignment.variable + assignment.member;
  const value = assignmentValue(assignment.value);
  const change = incrementAction(assignment.value);
  if (singleStage && assignment.operator === "=" && /^\$LASTEXITCODE$/i.test(assignment.value))
    return { summary: "将上一个外部程序的退出码保存到 " + target, safe:true, assigned:true };
  if (assignment.operator === "??=") return { summary: variant === "powershell-5.1" ? "PowerShell 5.1 不支持 ??=（需要 PowerShell 7）"
    : `仅在 ${target} 为 null 时，将${value ?? assignment.value}保存到 ${target}（PowerShell 7）`, safe: true, assigned: true };
  if (/^\$env:/i.test(assignment.variable)) {
    const base = value === null ? explainStage(assignment.value, rules, "powershell", variant, false) : null;
    const right = base?.ruleId ? { ...base, ...psRuleAction(base, context) } : base;
    return { summary: `${right ? `${right.summary}，将输出${assignment.operator === "+=" ? "追加到" : "保存到"}` : assignment.operator === "+=" ? "追加到" : "设置"}环境变量 ${assignment.variable.slice(5)}${right ? "" : `：${value ?? assignment.value}`}；影响当前 PowerShell 进程及其后续子进程环境`, effects: right?.effects ?? [], nestedRuleIds: right?.ruleId ? [right.ruleId] : [], safe: value !== null, assigned: singleStage };
  }
  if (assignment.operator !== "=") {
    const right = explainStage(assignment.value, rules, "powershell", variant, false);
    const type = context.types.get(assignment.variable.toLowerCase());
    const verb = { "+=": "加上", "-=": "减去", "*=": "乘以", "/=": "除以", "%=": "除以并取余数" }[assignment.operator];
    return { summary: assignment.operator === "+=" && type === "array" ? `向 ${target} 追加元素 ${value ?? assignment.value}`
      : assignment.operator === "+=" && type === "string" ? `向 ${target} 追加${value ?? assignment.value}`
      : assignment.operator === "+=" && type !== "number" ? `对 ${target} 相加或追加 ${value ?? assignment.value}，具体行为取决于变量类型`
      : `将 ${target} ${verb} ${value ?? assignment.value}，并写回 ${target}`, effects: right?.effects ?? [], nestedRuleIds: right?.ruleId ? [right.ruleId] : [], safe: true, assigned: true };
  }
  if (change) return { summary: `将 ${change.variable} ${change.action} 1，并将${change.action}${change.before ? "前" : "后"}的值保存到 ${target}`, safe: true, assigned: true };
  if (assignment.member && value !== null) {
    const key = /^\[['"](.*)['"]\]$/.exec(assignment.member)?.[1];
    const index = /^\[(\d+)\]$/.exec(assignment.member)?.[1];
    return { summary: `将 ${assignment.variable} 的${key !== undefined ? `键「${key}」` : index !== undefined ? `第 ${Number(index) + 1} 个元素` : ` ${assignment.member.slice(1)} 属性`}设为${value}`, safe: true, assigned: true };
  }
  if (singleStage && value !== null && (assignment.type || /^\$(?:global:|script:|\{)/i.test(target) || /^\$(true|false|null)$/i.test(assignment.value) || /^@['"]/.test(assignment.value))) return { summary: `${assignment.type ? `按 ${assignment.type} 类型约束／转换，` : ""}${/^\$global:/i.test(target) ? "在全局作用域，" : /^\$script:/i.test(target) ? "在脚本作用域，" : ""}将 ${value} 保存到 ${target}`, safe: true, assigned: true };
  const branch = /^if\s*\(([^)]+)\)\s*\{([\s\S]*)\}\s*else\s*\{([\s\S]*)\}$/i.exec(assignment.value);
  if (branch) return { summary: `根据条件 ${branch[1]} 选择结果（成立：${branch[2]}；否则：${branch[3]}），保存到 ${target}`, safe: false, assigned: true };
  const chained = powerShellAssignment(assignment.value);
  if (chained?.operator === "=" && singleStage) {
    const action = psAssignmentAction(chained, context, rules, variant, true);
    if (action) return { ...action, summary: `${action.summary}，再将同一值保存到 ${target}`, assigned: true };
  }
  const nested = explainStage(assignment.value, rules, "powershell", variant, false);
  let action = nested?.ruleId ? { ...nested, ...psRuleAction(nested, context) } : psExpression(assignment.value, context);
  const token = !action && psSingle(assignment.value);
  if (singleStage && assignment.operator === "=" && !action && token) {
    const value = psScalar(assignment.value);
    if (!token.quoted && value !== null) {
      action = { summary: `将 ${value} 保存到 ${assignment.variable}${assignment.member}`, safe: true, assigned: true };
    }
  }
  if (!action) return { ...nested, summary: `${nested?.summary === "无法可靠识别命令名" ? `右侧表达式「${assignment.value}」尚无详细解释` : nested?.summary ?? assignment.value}，将${nested?.summary === "无法可靠识别命令名" ? "表达式的结果" : "该命令的输出"}保存到 ${target}`, safe: false, assigned: singleStage };
  if (action.text && assignment.operator === "=" && singleStage) {
    return { ...action, summary: `${action.beforeText ?? ""}将${action.text}保存到 ${assignment.variable}${assignment.member}`, assigned: true };
  }
  return action;
}

function psGroupActions(groups, rules, variant, types = new Map()) {
  const sources = new Map();
  const steps = [];
  const preferences = [];
  let inConditionalChain = false;
  const nested = (source, perItem) => psNestedCommand(source, rules, variant, perItem);
  for (const [groupIndex, { joiner, stages }] of groups.entries()) {
    const conditional = joiner === "&&" || joiner === "||";
    if (conditional) types.clear();
    const assignment = powerShellAssignment(stages[0]);
    const variableKey = assignment?.variable.toLowerCase();
    const preference = assignment?.operator === "=" && !assignment.member && stages.length === 1 && variableKey === "$erroractionpreference"
      ? psSingle(assignment.value) : null;
    const preferenceValue = preference?.quoted ? psLiteral(preference) : null;
    if (conditional) sources.clear();
    if (preferenceValue !== null && !conditional && !["&&", "||"].includes(groups[groupIndex + 1]?.joiner)) {
      preferences.push(preferenceValue);
      continue;
    }
    const actions = [];
    let inputSource;
    for (const [index, stage] of stages.entries()) {
      const first = index === 0;
      const base = explainStage(stage, rules, "powershell", variant, first);
      const previous = actions.at(-1);
      const source = inputSource ?? (previous?.request ? { origin: "返回的数据" } : null);
      const context = { nested, sources, types, previous, source, assigned: Boolean(assignment), hasNext: index < stages.length - 1 };
      const reference = first && !assignment && psReference.exec(psSingle(stage)?.raw ?? "");
      if (reference) {
        const [, variable, field] = reference;
        const request = sources.get(variable.toLowerCase())?.request;
        inputSource = {
          summary: field?.toLowerCase() === "count" ? `读取 ${variable} 的 Count（数量）` : `读取 ${reference[0]}`,
          origin: request && (field ? `返回的 ${field} ` : "返回的数据"),
          link: request, safe: true, effects: [],
        };
        continue;
      }
      let enhancement;
      const change = first && !assignment && incrementAction(stage);
      const multi = first && !assignment && /^(\$[\w]+(?:\s*,\s*\$[\w]+)+)\s*=\s*([\s\S]+)$/.exec(stage);
      if (first && assignment) {
        enhancement = preferenceValue !== null ? { summary: psPreference(preferenceValue), safe: true }
          : psAssignmentAction(assignment, context, rules, variant, stages.length === 1);
      } else if (change) enhancement = { summary: `将 ${change.variable} ${change.action} 1`, safe: true };
      else if (multi && psList(multi[2], assignmentValue)) {
        const values = psList(multi[2], assignmentValue);
        const variables = multi[1].split(/\s*,\s*/);
        enhancement = { summary: variables.map((v, i) => `将${i === variables.length - 1 && values.length > variables.length ? `列表 ${values.slice(i).join("、")}` : values[i] ?? "空值 null"}保存到 ${v}`).join("；"), safe: true };
      } else if (first && tokenizePowerShell(stage)[0]?.hereString) enhancement = { summary: `提供${assignmentValue(stage)}`, safe: true };
      else enhancement = base?.ruleId ? psRuleAction(base, context) : first ? psExpression(stage, context) : null;
      const action = enhancement ? { ...base, ...enhancement } : base;
      if (!action) continue;
      if (!first && base?.match) {
        const invocation = scriptInvocation(tokenizePowerShell(stage), base.match.rule, true);
        if (invocation) action.summary = invocation;
        if (base.ruleId === "ps-convertfrom-json" && !base.match.rule.edited && base.match.rule.source === "built-in" && previous?.summary.includes("多行文本")) action.summary = "将前面的 JSON 文本解析为对象";
      }
      if (base?.ruleId === "ps-where-object" && !enhancement) {
        action.filtered = "筛选结果";
        action.consumesSource = base.match.rule.source === "built-in" && !base.match.rule.edited;
      }
      if (action.ruleId === "ps-get-child-item" && action.match.rule.source === "built-in" && !action.match.rule.edited
        && action.args.length === 1 && /^-file$/i.test(action.args[0].raw)) action.fileList = true;
      if (inputSource) {
        if (inputSource.link && action.consumesSource) action.link = inputSource.link;
        else actions.push(inputSource);
      }
      actions.push({ effects: [], ...action });
      inputSource = undefined;
    }
    if (inputSource) actions.push(inputSource);
    if (!actions.length) continue;

    if (assignment) {
      sources.delete(variableKey);
      if (!actions[0].assigned && assignment.operator === "=" && preferenceValue === null) actions.at(-1).summary += `，将${stages.length > 1 ? "整条管道的最终" : ""}结果保存到 ${assignment.variable}${assignment.member}`;
      if (assignment.operator === "=" && !assignment.member && !conditional) types.set(variableKey,
        /^@\(/.test(assignment.value) ? "array" : assignment.type === "string" || /^['"]|^@['"]/.test(assignment.value) ? "string" : /^[-+]?\d+(?:\.\d+)?$/.test(assignment.value) || assignment.type === "int" ? "number" : types.get(assignment.value.toLowerCase()) ?? "unknown");
    }
    if (preferences.length) {
      actions[0].summaryLines = [...preferences.splice(0).map(psPreference), actions[0].summary];
      actions[0].summary = actions[0].summaryLines.join("；");
    }
    if (conditional || actions.some(({ safe }) => !safe)) sources.clear();
    if (!conditional && assignment?.operator === "=" && !assignment.member && actions.length === 1
      && (actions[0].request || actions[0].fields)) {
      sources.set(variableKey, { request: actions[0].request ? actions[0] : null, fields: actions[0].fields });
    }
    const condition = joiner === "&&" ? "成功" : joiner === "||" ? "失败" : "";
    const relation = condition ? `若${inConditionalChain ? "前面的条件链" : ""}${condition}，` : "";
    const separator = !steps.length ? "" : !conditional && actions[0].link === steps.at(-1) ? " → " : "；";
    actions[0].prefix = separator + relation;
    for (const action of actions.slice(1)) action.prefix = " → ";
    for (const action of actions) action.condition = relation;
    steps.push(...actions);
    inConditionalChain = conditional;
  }
  for (const value of preferences) steps.push({ prefix: steps.length ? "；" : "", summary: psPreference(value), effects: [] });
  return steps;
}

function collectEffects(actions) {
  const contexts = new Map();
  for (const action of actions) {
    for (const effect of action.effects) {
      if (!contexts.has(effect)) contexts.set(effect, new Set());
      contexts.get(effect).add(action.summary);
    }
  }
  return [...new Set(actions.flatMap((action) => action.effects.map((effect) =>
    `${action.condition ?? ""}${contexts.get(effect).size > 1 ? `${action.summary}时：` : ""}${effect}`)))];
}

// Mask the interpretation copy only, including repeated literal uses in later stages.
function maskArguments(command, family) {
  const values = new Set(), sources = new Set();
  const key = name=>family === "powershell" ? name.toLowerCase() : name;
  const sensitive = /(?:^|[\s;|&?({])(?:\$(?:env:)?|--?)?[\w-]*?(?:password|passwd|secret|token|api[_-]?key|private[_-]?key|access[_-]?key|authorization)(?:\s*\+?=\s*|:\s*|\s+-[ic]?eq\s+|\s+)(?:Bearer\s+)?(?:'([^'\r\n]+)'|"([^"\r\n]+)"|([^\s;|&)'"]+))/gi;
  for (const match of command.matchAll(sensitive)) {
    const value = match[1] ?? match[2] ?? match[3];
    if (/^\$[\w:]+$/.test(value)) sources.add(key(value.slice(1)));
    else if (!value.startsWith("-")) values.add(value);
  }
  if (sources.size) {
    const assignments = [...command.matchAll(/(?:^|[\s;|&])\$?([\w:]+)\s*\+?=\s*(?:'([^'\r\n]*)'|"([^"\r\n]*)"|([^\s;|&)'"]+))/g)];
    for (const [,name,single,double,plain] of assignments.reverse()) {
      if (!sources.has(key(name))) continue;
      const value = single ?? double ?? plain;
      if (single == null && /^\$[\w:]+$/.test(value)) sources.add(key(value.slice(1)));
      else if (value) values.add(value);
    }
  }
  if (!values.size) return command;
  const pattern = [...values].sort((a,b)=>b.length-a.length).map(v=>v.replace(/[.*+?^$(){}|[\]\\]/g,"\\$&")).join("|");
  return command.replace(new RegExp("(?<![\\w])(?:" + pattern + ")(?![\\w])","g"), "已隐藏");
}

export function explainFlatCommand(command, shell, rules, maxLength = 10000) {
  const result = (summary, effects = [], ruleIds = [], summaryLines = [summary]) => ({ summary, summaryLines, details: effects, effects, ruleVersion: EXPLANATION_VERSION, ruleIds });
  if (typeof command !== "string" || !command.trim()) return result("没有可解释的命令文本。");
  const family = canonicalShell(shell);
  if (family !== "powershell" && family !== "bash") return result("");
  if (command.length > maxLength) return result(`命令超过 ${maxLength.toLocaleString("zh-CN")} 字符解析预算。`);

  command = maskArguments(command, family);
  const variant = shellVariant(shell);
  const groups = family === "bash" ? parseBash(command) : splitPowerShell(command, variant !== "powershell-5.1");
  if (!groups || variant === "powershell-5.1" && groups.some(({ joiner }) => joiner === "&&" || joiner === "||")) {
    return result("无法可靠识别此 Shell 语法");
  }
  if (family === "powershell") {
    const steps = psGroupActions(groups, rules, variant);
    const effects = collectEffects(steps);
    const ruleIds = steps.flatMap(({ ruleId, nestedRuleIds = [] }) => [ruleId, ...nestedRuleIds]).filter(Boolean);
    const summaryLines = [];
    for (const { prefix, summary, summaryLines: lines = [summary] } of steps) {
      if (prefix.startsWith(" → ")) summaryLines[summaryLines.length - 1] += prefix + lines[0];
      else summaryLines.push(prefix.replace(/^；/, "") + lines[0]);
      summaryLines.push(...lines.slice(1));
    }
    return result(steps.map(({ prefix, summary }) => prefix + summary).join("") || "没有可解释的命令文本。",
      [...new Set(effects)], [...new Set(ruleIds)], summaryLines);
  }
  const summaries = [];
  const actions = [];
  const ruleIds = new Set();
  let inConditionalChain = false;
  for (const { joiner, stages } of groups) {
    const condition = joiner === "&&" ? "成功" : joiner === "||" ? "失败" : "";
    const relation = condition ? `若${inConditionalChain ? "前面的条件链" : ""}${condition}，` : "";
    const stageSummaries = [];
    for (const [index, stage] of stages.entries()) {
      const explained = explainStage(stage, rules, family, variant, index === 0);
      if (!explained) continue;
      stageSummaries.push(explained.summary);
      actions.push({ ...explained, condition: relation });
      if (explained.ruleId) ruleIds.add(explained.ruleId);
      for (const id of explained.nestedRuleIds ?? []) ruleIds.add(id);
    }
    if (!stageSummaries.length) continue;
    summaries.push(relation + stageSummaries.join(" → "));
    inConditionalChain = Boolean(condition);
  }
  return result(summaries.join("；") || "没有可解释的命令文本。", collectEffects(actions), [...ruleIds], summaries);
}


export function explainCommand(command, shell, rules, maxLength = 10000) {
  const family = canonicalShell(shell);
  const variant = shellVariant(shell);
  const flat = (text) => explainFlatCommand(text, shell, rules, maxLength);
  if (typeof command !== "string" || !command.trim() || !["powershell", "bash"].includes(family) || command.length > maxLength) return flat(command);
  command = maskArguments(command, family);
  const ctx = context(shell);
  const groups = ctx.parse(command);
  if (!groups?.length && /^\s*python(?:3)?\s+-c\s+/i.test(command))
    return { label:"尝试", title:"运行内嵌 Python 代码", summary:"尝试运行内嵌 Python 代码",
      summaryLines:["命令中的引号或语法可能有误，无法确认传给 Python 的完整代码"],
      details:[], effects:[], ruleIds:[], ruleVersion:EXPLANATION_VERSION };
  if (!groups?.length && family === "bash") {
    const sub = /^\s*cat\s+<\((grep\s+[^()<>;&|\x60$]+)\)\s*$/.exec(command);
    if (sub) {
      const inner = explainCommand(sub[1],shell,rules,maxLength);
      if (inner.label === "搜索") return { ...inner, summaryLines:[...inner.summaryLines,"把匹配行交给 cat 输出"] };
    }
  }
  if (!groups?.length || variant === "powershell-5.1" && groups.some(g => ["&&", "||"].includes(g.joiner))) return flat(command);
  function context(shell) {
    const family = canonicalShell(shell), variant = shellVariant(shell);
    return { family, variant, rules, comparisons:psComparisons, context,
      parse:text=>family === "bash" ? parseBash(text) : splitPowerShell(text, variant !== "powershell-5.1"),
      stage:(input, first = true)=>explainStage(input, rules, family, variant, first),
      flat:text=>explainFlatCommand(text, shell, rules, maxLength),
      assignmentAction:(stages,types)=>psGroupActions([{stages}],rules,variant,types)[0] };
  }
  const result = describeOperations(groups, ctx);
  return { ...result, details: result.effects, ruleVersion: EXPLANATION_VERSION };
}
