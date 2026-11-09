const OPEN_TO_CLOSE = new Map([["(", ")"], ["[", "]"], ["{", "}"]]);

function skipLineEnd(source, index) {
  while (index < source.length && source[index] !== "\n") index += 1;
  return index;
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
    if (line.startsWith(terminator)) return cursor + 2;
    cursor = lineEnd + (lineEnd < source.length ? 1 : 0);
  }
  return source.length;
}

function findBalancedExpression(source, start) {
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
      else if (char === '"') quote = "";
      continue;
    }
    const hereEnd = char === "@" ? findHereStringEnd(source, index) : -1;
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

export function splitPowerShell(source) {
  const groups = [];
  let stages = [];
  let stageStart = 0;
  let groupJoiner = "";
  let quote = "";
  let blockCommentDepth = 0;
  const stack = [];

  const flushStage = (end) => {
    const text = source.slice(stageStart, end).trim();
    if (text) stages.push(text);
  };
  const flushGroup = (end, nextJoiner) => {
    flushStage(end);
    if (stages.length) groups.push({ joiner: groupJoiner, stages });
    stages = [];
    stageStart = end + nextJoiner.length;
    groupJoiner = nextJoiner;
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
      else if (char === '"') quote = "";
      continue;
    }

    const hereEnd = char === "@" ? findHereStringEnd(source, index) : -1;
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
    if (stack.length && char === stack.at(-1)) { stack.pop(); continue; }
    if (stack.length) continue;

    if ((char === "&" || char === "|") && next === char) {
      flushGroup(index, char + next);
      index += 1;
      continue;
    }
    if (char === "|") {
      flushStage(index);
      stageStart = index + 1;
      continue;
    }
    if (char === "\n" && /(?:\||&&|\|\|)[\t ]*\r?$/.test(source.slice(0, index))) continue;
    if (char === ";" || char === "\n") {
      const delimiter = char === "\n" && source[index - 1] === "\r" ? "\r\n" : char;
      const end = char === "\n" && delimiter === "\r\n" ? index - 1 : index;
      flushGroup(end, delimiter);
      if (delimiter === "\r\n") { /* stageStart already skips both characters */ }
      continue;
    }
  }
  flushStage(source.length);
  if (stages.length) groups.push({ joiner: groupJoiner, stages });
  return groups;
}

function readQuoted(source, start) {
  const quote = source[start];
  let value = "";
  let dynamic = false;
  for (let index = start + 1; index < source.length; index += 1) {
    const char = source[index];
    if (quote === "'" && char === "'" && source[index + 1] === "'") { value += "'"; index += 1; continue; }
    if (quote === '"' && char === "`") {
      if (index + 1 < source.length) value += source[++index];
      continue;
    }
    if (char === quote) return { value, end: index + 1, dynamic };
    if (quote === '"' && char === "$") dynamic = true;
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
      tokens.push({ value: "<内嵌多行文本>", opaque: true });
      index = hereEnd;
      continue;
    }
    if ((char === "$" || char === "@") && OPEN_TO_CLOSE.has(source[index + 1])) {
      const end = findBalancedExpression(source, index);
      tokens.push({ value: "<动态表达式>", opaque: true });
      index = end;
      continue;
    }
    if (char === "{") {
      const end = findBalancedExpression(source, index);
      tokens.push({ value: "<脚本块>", opaque: true });
      index = end;
      continue;
    }
    if (char === "'" || char === '"') {
      const token = readQuoted(source, index);
      tokens.push({ value: token.value, quoted: true, dynamic: token.dynamic });
      index = token.end;
      continue;
    }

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
    if (value) tokens.push({ value, ...(inlineQuoted ? { inlineQuoted, dynamic } : {}) });
    else index += 1;
  }
  return tokens;
}
