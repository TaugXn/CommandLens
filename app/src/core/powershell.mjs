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

function findBalancedExpression(source, start, nesting = 0) {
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

export function splitPowerShell(source, allowLeadingPipe = true) {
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
    if (hereEnd === -2) return null;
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
  if (quote || stack.length || blockCommentDepth) return null;
  if ((stages.length || groupJoiner === "&&" || groupJoiner === "||")
    && skipPowerShellTrivia(source, stageStart) === source.length) return null;
  flushStage(source.length);
  if (stages.length) groups.push({ joiner: groupJoiner, stages });
  return groups;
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
