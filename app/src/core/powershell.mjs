const OPEN_TO_CLOSE = new Map([["(", ")"], ["[", "]"], ["{", "}"]]);
const blockStatements = {
  if: "按条件分支", switch: "按匹配项分支", foreach: "遍历集合", for: "按循环条件迭代",
  while: "满足条件时循环", try: "捕获并处理异常", function: "定义函数",
};
const simpleStatements = {
  throw: "引发异常", return: "从当前作用域返回", exit: "退出 PowerShell",
  break: "跳出当前循环或分支", continue: "继续下一次迭代",
};

function skipLineEnd(source, index) {
  while (index < source.length && source[index] !== "\n") index += 1;
  return index;
}

function skipPowerShellTrivia(source, index) {
  while (index < source.length) {
    if (/\s/.test(source[index])) index += 1;
    else if (source[index] === "#") index = skipLineEnd(source, index);
    else if (source.startsWith("<#", index)) {
      const end = source.indexOf("#>", index + 2);
      index = end < 0 ? source.length : end + 2;
    } else break;
  }
  return index;
}

function statementHead(source) {
  const start = skipPowerShellTrivia(source, 0);
  return source.slice(start).match(/^([a-z]+)(?=[\s({;]|$)/i)?.[1].toLowerCase() ?? "";
}

export function powerShellAssignment(source) {
  const text = source.slice(skipPowerShellTrivia(source, 0));
  const match = /^(?:\[([\w.\[\]]+)\]\s*)?(\$(?:\{[^}\r\n]+\}|[\p{L}\p{N}_]+(?::[\p{L}\p{N}_]+)?))((?:\.[\p{L}\p{N}_]+|\[(?:"[^"\r\n]*"|'[^'\r\n]*'|[\w$]+)\])*)\s*(\?\?=|[+*/%-]?=)(?!=)\s*/u.exec(text);
  if (!match) return null;
  const [, type, variable, member, operator] = match;
  return { type, variable, member, operator, value: text.slice(match[0].length) };
}

export function powerShellStatement(source, atGroupStart) {
  if (!atGroupStart) return "";
  const start = skipPowerShellTrivia(source, 0);
  const statement = source.slice(start);
  if (/^\$(?:[\w:]+|\{[^}\r\n]+\})\s*(?:[+*/%-]?=)(?!=)/.test(statement)) return "为 PowerShell 变量赋值";
  const head = statementHead(statement);
  if (Object.hasOwn(simpleStatements, head)) return simpleStatements[head];
  if (head === "param" && /^param\s*\(/i.test(statement)) return "声明脚本参数";
  if (head === "do" && /^do\s*{/i.test(statement)) {
    const body = findBalancedExpression(statement, statement.indexOf("{"));
    const condition = statement.slice(skipPowerShellTrivia(statement, body));
    if (/^until\s*\(/i.test(condition)) return "重复执行直到条件成立";
    if (/^while\s*\(/i.test(condition)) return "重复执行直到条件不成立";
  }
  if (!Object.hasOwn(blockStatements, head)) return "";
  if (["if", "for", "foreach", "while"].includes(head) && !/^\w+\s*\(/i.test(statement)) return "";
  const tokens = tokenizePowerShell(statement);
  if (tokens.at(-1)?.value !== "<脚本块>") return "";
  if (head === "try" && !tokens.some((token) => !token.quoted && /^(?:catch|finally)$/i.test(token.value))) return "";
  return blockStatements[head];
}

function findHereStringEnd(source, index) {
  if (source[index] !== "@" || (source[index + 1] !== "'" && source[index + 1] !== '"')) return -1;
  const quote = source[index + 1];
  let cursor = index + 2;
  if (source[cursor] === "\r") cursor += 1;
  if (source[cursor] !== "\n") return -1;
  cursor += 1;
  const terminator = quote === "'" ? "'@" : '"@';

  while (cursor < source.length) {
    const lineEnd = skipLineEnd(source, cursor);
    const line = source.slice(cursor, lineEnd).replace(/\r$/, "");
    if (line.startsWith(terminator) && /^(?:\s|[;|)\]}]|$)/.test(line.slice(2))) return cursor + 2;
    cursor = lineEnd + (lineEnd < source.length ? 1 : 0);
  }
  return -2;
}

export function findBalancedExpression(source, start, nesting = 0) {
  if (nesting >= 64) return source.length;
  const opening = source[start] === "@" || source[start] === "$" ? source[start + 1] : source[start];
  const close = OPEN_TO_CLOSE.get(opening);
  if (!close) return start + 1;
  let depth = 0;
  let quote = "";
  let blockCommentDepth = 0;

  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (blockCommentDepth) {
      if (char === "<" && next === "#") { blockCommentDepth += 1; index += 1; }
      else if (char === "#" && next === ">") { blockCommentDepth -= 1; index += 1; }
      continue;
    }
    if (quote === "'") {
      if (char === "'" && next === "'") index += 1;
      else if (char === "'") quote = "";
      continue;
    }
    if (quote === '"') {
      if (char === "`") index += 1;
      else if (char === "$" && (next === "(" || next === "{")) index = findBalancedExpression(source, index, nesting + 1) - 1;
      else if (char === '"') quote = "";
      continue;
    }
    const hereEnd = char === "@" ? findHereStringEnd(source, index) : -1;
    if (hereEnd === -2) return source.length;
    if (hereEnd >= 0) { index = hereEnd - 1; continue; }
    if (char === "<" && next === "#") { blockCommentDepth = 1; index += 1; continue; }
    if (char === "#") { index = skipLineEnd(source, index); continue; }
    if (char === "`") { index += 1; continue; }
    if (char === "'") { quote = "'"; continue; }
    if (char === '"') { quote = '"'; continue; }
    if (char === opening) depth += 1;
    else if (char === close && --depth === 0) return index + 1;
  }
  return source.length;
}

// Read only outer syntax. The existing scanner keeps strings, comments and embedded code opaque.
export function powerShellStructure(source) {
  let cursor = skipPowerShellTrivia(source, 0);
  const keyword = () => source.slice(cursor).match(/^[\w-]+/)?.[0].toLowerCase();
  const word = () => { const text = source.slice(cursor).match(/^[\w-]+/)?.[0] ?? ""; cursor = skipPowerShellTrivia(source, cursor + text.length); return text; };
  const part = (opening) => {
    cursor = skipPowerShellTrivia(source, cursor);
    if (source[cursor] !== opening) return null;
    const end = findBalancedExpression(source, cursor);
    if (source[end - 1] !== OPEN_TO_CLOSE.get(opening)) return null;
    const text = source.slice(cursor + 1, end - 1);
    cursor = skipPowerShellTrivia(source, end);
    return text;
  };
  const head = keyword();
  if (!["if", "foreach", "for", "while", "do", "switch", "try", "function", "filter"].includes(head)) return null;
  word();
  let node;
  if (head === "if") {
    const branches = [];
    let type = "if";
    do {
      const condition = type === "else" ? null : part("(");
      const body = part("{");
      if (body === null || type !== "else" && condition === null) return null;
      branches.push({ condition, body });
      type = keyword();
      if (!["elseif", "else"].includes(type)) break;
      word();
    } while (true);
    node = { type: "if", branches };
  } else if (["foreach", "for", "while"].includes(head)) {
    const condition = part("("), body = part("{");
    if (condition === null || body === null) return null;
    node = { type: head, condition, body };
  } else if (head === "do") {
    const body = part("{"), test = keyword();
    if (body === null || !["while", "until"].includes(test)) return null;
    word();
    const condition = part("(");
    if (condition === null) return null;
    node = { type: "do", test, condition, body };
  } else if (head === "try") {
    const body = part("{"), branches = [];
    if (body === null) return null;
    while (["catch", "finally"].includes(keyword())) {
      const type = word();
      const start = cursor;
      if (source[cursor] === "[") { cursor = findBalancedExpression(source, cursor); cursor = skipPowerShellTrivia(source, cursor); }
      const condition = source.slice(start, cursor).trim();
      const branch = part("{");
      if (branch === null) return null;
      branches.push({ type, condition, body: branch });
    }
    node = { type: "try", body, branches };
  } else if (["function", "filter"].includes(head)) {
    const name = source.slice(cursor).match(/^[\w:-]+/)?.[0];
    if (!name) return null;
    cursor = skipPowerShellTrivia(source, cursor + name.length);
    if (source[cursor] === "(") part("(");
    const body = part("{");
    if (body === null) return null;
    node = { type: "function", name, body };
  } else {
    const modes = [];
    while (/^-(?:wildcard|regex|exact|casesensitive)\b/i.test(source.slice(cursor))) {
      const mode = source.slice(cursor).match(/^-[\w]+/)[0];
      modes.push(mode.toLowerCase()); cursor = skipPowerShellTrivia(source, cursor + mode.length);
    }
    const condition = part("(");
    if (condition === null) return null;
    const body = part("{");
    if (body === null) return null;
    const tokens = tokenizePowerShell(body), branches = [];
    for (let i = 0; i < tokens.length; i += 2) {
      if (tokens[i + 1]?.value !== "<脚本块>") return null;
      branches.push({ condition: tokens[i].raw, body: tokens[i + 1].raw.slice(1, -1) });
    }
    node = { type: "switch", condition, branches, modes };
  }
  return cursor === source.length ? node : null;
}

export function splitPowerShell(source, allowLeadingPipe = true, recover = false) {
  const groups = [];
  let stages = [];
  let stageStart = 0;
  let groupJoiner = "";
  let quote = "";
  let blockCommentDepth = 0;
  let lastTopLevelBlockEnd = -1;
  const stack = [];

  const flushStage = (end) => {
    const text = source.slice(stageStart, end).trim();
    if (skipPowerShellTrivia(text, 0) < text.length) stages.push(text);
  };
  const flushGroup = (end, nextJoiner) => {
    flushStage(end);
    if (stages.length) groups.push({ joiner: groupJoiner, stages });
    const keepCondition = !stages.length && (groupJoiner === "&&" || groupJoiner === "||");
    stages = [];
    stageStart = end + nextJoiner.length;
    if (!keepCondition) groupJoiner = nextJoiner;
  };

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (blockCommentDepth) {
      if (char === "<" && next === "#") { blockCommentDepth += 1; index += 1; }
      else if (char === "#" && next === ">") { blockCommentDepth -= 1; index += 1; }
      continue;
    }
    if (quote === "'") {
      if (char === "'" && next === "'") index += 1;
      else if (char === "'") quote = "";
      continue;
    }
    if (quote === '"') {
      if (char === "`") index += 1;
      else if (char === "$" && (next === "(" || next === "{")) index = findBalancedExpression(source, index) - 1;
      else if (char === '"') quote = "";
      continue;
    }

    const hereEnd = char === "@" ? findHereStringEnd(source, index) : -1;
    if (hereEnd === -2) return recover ? groups : null;
    if (hereEnd >= 0) { index = hereEnd - 1; continue; }
    if (char === "<" && next === "#") { blockCommentDepth = 1; index += 1; continue; }
    if (char === "#" && (index === 0 || /\s/.test(source[index - 1]) || "([{,;|".includes(source[index - 1]))) { index = skipLineEnd(source, index) - 1; continue; }
    if (char === "`") {
      if (next === "\r" && source[index + 2] === "\n") index += 2;
      else if (next === "\n") index += 1;
      else index += 1;
      continue;
    }
    if (char === "'") { quote = "'"; continue; }
    if (char === '"') { quote = '"'; continue; }
    if (OPEN_TO_CLOSE.has(char)) { stack.push(OPEN_TO_CLOSE.get(char)); continue; }
    if (stack.length && char === stack.at(-1)) {
      stack.pop();
      if (!stack.length && char === "}") lastTopLevelBlockEnd = index;
      continue;
    }
    if (")]}".includes(char)) return null;
    if (stack.length) continue;

    if ((char === "&" || char === "|") && next === char) {
      if (skipPowerShellTrivia(source.slice(stageStart, index), 0) >= index - stageStart) return null;
      flushGroup(index, char + next);
      index += 1;
      continue;
    }
    if (char === "|") {
      if (skipPowerShellTrivia(source.slice(stageStart, index), 0) >= index - stageStart) return null;
      flushStage(index);
      stageStart = index + 1;
      continue;
    }
    if (char === "\n") {
      const following = skipPowerShellTrivia(source, index + 1);
      const head = statementHead(source.slice(stageStart, index));
      const nextHead = statementHead(source.slice(following));
      const assignment = !stages.length && powerShellAssignment(source.slice(stageStart, index));
      if (following < source.length && (allowLeadingPipe && source[following] === "|" && source[following + 1] !== "|"
        || assignment && skipPowerShellTrivia(assignment.value, 0) === assignment.value.length
        || source[following] === "{" && (Object.hasOwn(blockStatements, head) || head === "do")
        || lastTopLevelBlockEnd >= stageStart && (
          head === "if" && ["elseif", "else"].includes(nextHead)
          || head === "try" && ["catch", "finally"].includes(nextHead)
          || head === "do" && ["while", "until"].includes(nextHead)
        ))) continue;
      if (skipPowerShellTrivia(source.slice(stageStart, index), 0) >= index - stageStart && stages.length) continue;
    }
    if (char === ";" || char === "\n") {
      const delimiter = char === "\n" && source[index - 1] === "\r" ? "\r\n" : char;
      const end = char === "\n" && delimiter === "\r\n" ? index - 1 : index;
      flushGroup(end, delimiter);
      continue;
    }
  }
  if (quote || stack.length || blockCommentDepth) return recover ? groups : null;
  if ((stages.length || groupJoiner === "&&" || groupJoiner === "||")
    && skipPowerShellTrivia(source, stageStart) === source.length) return null;
  flushStage(source.length);
  if (stages.length) groups.push({ joiner: groupJoiner, stages });
  return groups;
}

export function powerShellSubstitutions(source) {
  const commands = [];
  for (const token of tokenizePowerShell(source)) {
    const text = token.raw;
    if (text.startsWith("$(")) commands.push(text.slice(2,-1));
    else if (token.expandable || token.dynamic && text.includes('"')) {
      let expand = token.expandable;
      for (let i = token.expandable ? 2 : 0; i < text.length; i++) {
        if (text[i] === "\x60") { i++; continue; }
        if (!token.expandable && text[i] === '"') expand = !expand;
        if (!expand || !text.startsWith("$(", i)) continue;
        const end = findBalancedExpression(text, i);
        if (text[end-1] === ")") commands.push(text.slice(i+2, end-1));
        i = end - 1;
      }
    }
  }
  return commands;
}

function readQuoted(source, start) {
  const quote = source[start];
  let value = "";
  let dynamic = false;
  let variable = false;
  for (let index = start + 1; index < source.length; index += 1) {
    const char = source[index];
    if (char === quote && source[index + 1] === quote) { value += quote; index += 1; continue; }
    if (quote === '"' && char === "`") {
      if (index + 1 < source.length) value += source[++index];
      continue;
    }
    if (char === quote) return { value, end: index + 1, dynamic, variable };
    if (quote === '"' && char === "$") {
      const next = source[index + 1];
      if (next === "(" || next === "{") {
        dynamic = true;
        variable ||= next === "{";
        index = findBalancedExpression(source, index) - 1;
        continue;
      }
      if (/[\w?$^]/.test(next ?? "")) dynamic = variable = true;
    }
    value += char;
  }
  return { value, end: source.length, dynamic: true };
}

export function tokenizePowerShell(source) {
  const tokens = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) { index += 1; continue; }
    if (char === "\x60" && source[index + 1] === "\n") { index += 2; continue; }
    if (char === "\x60" && source.slice(index + 1, index + 3) === "\r\n") { index += 3; continue; }
    if (char === "#") { index = skipLineEnd(source, index); continue; }
    if (char === "<" && source[index + 1] === "#") {
      index += 2;
      let depth = 1;
      while (index < source.length && depth) {
        if (source.startsWith("<#", index)) { depth += 1; index += 2; }
        else if (source.startsWith("#>", index)) { depth -= 1; index += 2; }
        else index += 1;
      }
      continue;
    }
    const hereEnd = char === "@" ? findHereStringEnd(source, index) : -1;
    if (hereEnd >= 0) {
      tokens.push({ value: "<内嵌多行文本>", opaque: true, raw: source.slice(index, hereEnd), hereString: true, expandable: source[index + 1] === '"' });
      index = hereEnd;
      continue;
    }
    if ((char === "$" || char === "@") && OPEN_TO_CLOSE.has(source[index + 1])) {
      const end = findBalancedExpression(source, index);
      tokens.push({ value: "<动态表达式>", opaque: true, raw: source.slice(index, end), variable: char === "$" && source[index + 1] === "{" });
      index = end;
      continue;
    }
    if (char === "{") {
      const end = findBalancedExpression(source, index);
      tokens.push({ value: "<脚本块>", opaque: true, raw: source.slice(index, end) });
      index = end;
      continue;
    }
    if (char === "'" || char === '"') {
      const token = readQuoted(source, index);
      tokens.push({ value: token.value, quoted: true, dynamic: token.dynamic, variable: token.variable, raw: source.slice(index, token.end) });
      index = token.end;
      continue;
    }

    const start = index;
    let value = "";
    let inlineQuoted = false;
    let dynamic = false;
    while (index < source.length && !/\s/.test(source[index])) {
      const current = source[index];
      if ((current === "'" || current === '"') && /[:=]$/.test(value)) {
        const quoted = readQuoted(source, index);
        value += quoted.value;
        inlineQuoted = true;
        dynamic = quoted.dynamic;
        index = quoted.end;
        break;
      }
      if (current === "`") {
        if (index + 1 < source.length && source[index + 1] !== "\r" && source[index + 1] !== "\n") value += source[index + 1];
        index += 2;
        continue;
      }
      if (current === "#") {
        if (value) { value += current; index += 1; continue; }
        break;
      }
      if (current === "<" && source[index + 1] === "#") break;
      if ((current === "@" || current === "$") && OPEN_TO_CLOSE.has(source[index + 1])) break;
      if (current === "{") break;
      value += current;
      index += 1;
    }
    if (value) tokens.push({ value, raw: source.slice(start, index), ...(inlineQuoted ? { inlineQuoted, dynamic } : {}) });
    else index += 1;
  }
  return tokens;
}
