import { splitPowerShell, tokenizePowerShell } from "./powershell.mjs";

export const EXPLANATION_VERSION = 2;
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
    if (!["powershell", "pwsh", "any"].includes(rule.shell)) throw new Error(`${ruleLocation}: shell 必须是 powershell、pwsh 或 any。`);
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

export function canonicalShell(shell) {
  const value = String(shell ?? "unknown").trim().toLowerCase();
  if (value === "powershell" || value === "pwsh") return "powershell";
  return value;
}

function subcommandFor(tokens, command) {
  const valueOptions = new Set(command === "git" ? ["-c", "--config-env", "--git-dir", "--work-tree"] : command === "npm" ? ["--prefix", "--workspace", "-w"] : []);
  for (let index = 1; index < tokens.length; index += 1) {
    const token = tokens[index];
    const lower = token.value.toLowerCase();
    if (valueOptions.has(lower)) { index += 1; continue; }
    if (token.value.startsWith("-") || token.opaque) continue;
    return lower;
  }
  return "";
}

function findRule(tokens, shell, rules) {
  let commandIndex = 0;
  if (tokens[0]?.value === "&" && !tokens[0].quoted) commandIndex = 1;
  const first = tokens[commandIndex];
  const name = first?.value.split(/[\\/]/).at(-1);
  if (!name || first.opaque || first.dynamic || (first.quoted && commandIndex === 0) || !/^[\w][\w.+-]*$/.test(name)
    || /[$@(){}=<>]/.test(first.value)) return { rule: null, command: "" };
  const command = name.toLowerCase().replace(/\.exe$/i, "");
  const subcommand = subcommandFor(tokens.slice(commandIndex), command);
  const matching = rules.filter((rule) => {
    const ruleShell = canonicalShell(rule.shell);
    return (ruleShell === "any" || ruleShell === shell)
      && rule.command.toLowerCase().replace(/\.exe$/i, "") === command
      && (!rule.subcommand || rule.subcommand.toLowerCase() === subcommand);
  });
  matching.sort((left, right) => Number(Boolean(right.subcommand)) - Number(Boolean(left.subcommand)));
  return { rule: matching[0] ?? null, command, commandIndex, name };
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
  "-file": "脚本",
  "-m": "模块",
  "--workspace": "工作区",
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
  "--staged": "查看暂存区",
  "--stat": "显示变更统计",
  "--name-only": "只列出文件名",
  "--oneline": "每条提交显示一行",
  "--dry-run": "仅预演",
  "--ignore-scripts": "跳过生命周期脚本",
};
const positionalPaths = new Set(["get-childitem", "get-content", "get-item", "test-path", "set-location", "copy-item", "move-item", "remove-item", "set-content", "out-file"]);

function optionName(token) {
  return !token.quoted && /^-{1,2}[\w-]+(?::.*)?$/.test(token.value) ? token.value.split(":", 1)[0].toLowerCase() : null;
}

function literalValue(token) {
  if (!token || token.opaque || token.dynamic || !token.value || /[\r\n]/.test(token.value)) return null;
  if (!token.quoted && /[$@(){};|&<>,]/.test(token.value)) return null;
  return token.value.length <= 80 ? token.value : null;
}

function describeValue(option, value) {
  if (option === "-tail" || option === "-totalcount") {
    return /^\d+$/.test(value) ? `读取${option === "-tail" ? "末尾" : "开头"} ${value} 行` : null;
  }
  return Object.hasOwn(pathParameters, option) ? `${pathParameters[option]}「${value}」` : null;
}

function summarizeArguments(tokens, match, inline) {
  const parameters = new Set(Object.keys(match.rule.parameters ?? {}).map((name) => name.toLowerCase()));
  const switches = new Set((match.rule.switches ?? []).map((name) => name.toLowerCase()));
  const parts = [];
  const positionals = [];
  let hasUnknownOption = false;
  let hasNamedPath = false;

  for (let index = match.commandIndex + 1; index < (inline?.flagIndex ?? tokens.length); index += 1) {
    const token = tokens[index];
    const name = optionName(token);
    if (token.opaque || token.value.startsWith("@") && !token.quoted) hasUnknownOption = true;
    if (!name) {
      positionals.push(token);
      continue;
    }
    const colon = token.value.indexOf(":");
    if (parameters.has(name)) {
      if (["-path", "-literalpath", "-filepath"].includes(name)) hasNamedPath = true;
      const next = tokens[index + 1];
      const valueToken = colon >= 0
        ? { ...token, value: token.value.slice(colon + 1), quoted: token.inlineQuoted }
        : next && !optionName(next) && index + 1 !== inline?.flagIndex ? tokens[++index] : null;
      const value = literalValue(valueToken);
      const phrase = value && describeValue(name, value);
      if (phrase) parts.push(phrase);
    } else if (switches.has(name)) {
      if (colon >= 0 && token.value.slice(colon + 1).toLowerCase() !== "$true") continue;
      const phrase = name === "-force" && match.command === "get-childitem"
        ? "包含隐藏项"
        : Object.hasOwn(switchPhrases, name) ? switchPhrases[name] : null;
      if (phrase) parts.push(phrase);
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

function explainStage(stage, rules) {
  const tokens = tokenizePowerShell(stage);
  if (!tokens.length) return null;
  if (/^\s*\$[^\s=]+\s*=/.test(stage)) return { summary: "为 PowerShell 变量赋值", details: [] };
  const match = findRule(tokens, "powershell", rules);
  if (!match.rule) {
    return match.command
      ? { summary: `${match.name} 未定义`, details: [], unknown: match.command }
      : { summary: "无法可靠识别命令名", details: [] };
  }

  const inline = inlineCodeOption(tokens, match.command, match.commandIndex);
  const argumentsSummary = summarizeArguments(tokens, match, inline);
  const summary = [
    match.rule.summary.trim().replace(/[。！？；]+$/, ""),
    ...argumentsSummary,
  ].join("，");
  const details = argumentsSummary.includes("仅预演") ? [] : (match.rule.effects ?? []).filter((effect) => !summary.includes(effect));
  return { summary, details, ruleId: match.rule.id };
}

export function explainCommand(command, shell, rules, maxLength = 10000) {
  const result = (summary, details = [], ruleIds = []) => ({ summary, details, ruleVersion: EXPLANATION_VERSION, ruleIds });
  if (typeof command !== "string" || !command.trim()) return result("没有可解释的命令文本。");
  if (command.length > maxLength) return result(`命令超过 ${maxLength.toLocaleString("zh-CN")} 字符解析预算。`);
  if (canonicalShell(shell) !== "powershell") {
    return result(`当前不解析 ${shell ? `「${shell}」` : "未知 Shell"} 命令。`);
  }

  const groups = splitPowerShell(command);
  const summaries = [];
  const details = new Set();
  const ruleIds = new Set();
  let previousUnknown = null;
  for (const { joiner, stages } of groups) {
    const stageSummaries = [];
    const seenUnknown = new Set();
    for (const stage of stages) {
      const explained = explainStage(stage, rules);
      if (!explained || (explained.unknown && seenUnknown.has(explained.unknown))) continue;
      if (explained.unknown) seenUnknown.add(explained.unknown);
      stageSummaries.push(explained);
      for (const detail of explained.details) details.add(detail);
      if (explained.ruleId) ruleIds.add(explained.ruleId);
    }
    if (!stageSummaries.length) continue;
    const onlyUnknown = stageSummaries.length === 1 ? stageSummaries[0].unknown : null;
    if (onlyUnknown && previousUnknown === onlyUnknown && joiner !== "&&" && joiner !== "||") continue;
    const summary = stageSummaries.map((stage) => stage.summary).join(" → ");
    const relation = !summaries.length ? "" : joiner === "&&" ? "成功后再" : joiner === "||" ? "失败后再" : "再";
    summaries.push(relation + summary);
    previousUnknown = onlyUnknown;
  }
  return result(summaries.join("，") || "没有可解释的命令文本。", [...details], [...ruleIds]);
}

