const bashControl = {
  if: { separator: "then", end: "fi", summary: "按条件分支" },
  for: { separator: "do", end: "done", summary: "遍历列表" },
  while: { separator: "do", end: "done", summary: "满足条件时循环" },
  until: { separator: "do", end: "done", summary: "条件未满足时循环" },
};
const bashReserved = new Set(["then", "elif", "else", "fi", "do", "done", "case", "esac", "select", "function", "coproc", "time", "!", "[["]);
const bashRedirect = /^(?:\d+)?(?:&>>|&>|<<<|<<-?|>>|>\||>&|<&|<>|>|<)/;
const bashControlOperator = /^(?:&&|\|\||\|&|[;|&\n])/;

function bashEscapedLength(source, index) {
  return source.startsWith("\r\n", index + 1) ? 3 : 2;
}

function bashWord(source, start) {
  const contexts = [];
  let value = "";
  let quoted = false;
  let dynamic = false;
  let variable = false;
  let assignment = false;
  let cursor = start;

  while (cursor < source.length) {
    const char = source[cursor];
    const next = source[cursor + 1];
    const context = contexts.at(-1);
    if (!context && /[\s;|&<>()`]/.test(char)) break;
    const literal = context === "'" || context === "$'";
    if (char === "\\" && context !== "'" && (context !== '"' || /[$`"\\\r\n]/.test(next ?? ""))) {
      if (!next) return null;
      if (context === "$'") dynamic = true;
      if (!dynamic && next !== "\r" && next !== "\n") {
        value += next;
        quoted = true;
      }
      cursor += bashEscapedLength(source, cursor);
      continue;
    }
    if (char === context || char === "'" && context === "$'") {
      contexts.pop();
    } else if (!literal && char === "$" && (next === "(" || next === "{" || next === "'" && context !== '"')) {
      if (next === "'") quoted = true;
      else dynamic = true;
      variable ||= next === "{";
      contexts.push(next === "(" ? ")" : next === "{" ? "}" : "$'");
      cursor += 2;
      continue;
    } else if (!literal && context !== '"' && (char === "'" || char === '"')) {
      if (!dynamic) quoted = true;
      contexts.push(char);
    } else if (context === ")" && char === "#" && /[\s(;|&]/.test(source[cursor - 1])) {
      const end = source.indexOf("\n", cursor);
      if (end < 0) return null;
      cursor = end;
      continue;
    } else if (context === ")" && char === "<" && next === "<") {
      return null;
    } else if (context === ")" && char === "(") {
      contexts.push(")");
    } else if (!literal && char === "`") {
      if (context === "`") contexts.pop();
      else contexts.push("`");
      dynamic = true;
    } else {
      if (!literal && char === "$" && /[\w?@*#!$-]/.test(next ?? "")) dynamic = variable = true;
      if (!context && char === "=" && !quoted && /^[a-zA-Z_]\w*$/.test(value)) assignment = true;
      if (!dynamic) value += char;
    }
    cursor += 1;
  }
  if (contexts.length || cursor === start) return null;
  return { token: { value, quoted, dynamic, variable, assignment }, end: cursor };
}

export function parseBash(source) {
  const groups = [];
  const blocks = [];
  let stages = [];
  let tokens = [];
  let redirections = [];
  let redirect = "";
  let joiner = "";
  let summary = "";
  let awaitingCommand = false;
  let atCommandStart = true;
  const hereDocuments = [];

  function finishStage() {
    if (redirect) return false;
    if (tokens.length || redirections.length || summary) {
      if (!blocks.length) stages.push({ tokens, redirections, summary });
      tokens = [];
      redirections = [];
      summary = "";
      awaitingCommand = false;
    }
    return true;
  }

  for (let index = 0; index < source.length;) {
    const char = source[index];
    if (char === "\\" && (source[index + 1] === "\n" || source.startsWith("\r\n", index + 1))) {
      index += bashEscapedLength(source, index);
      continue;
    }
    if (char !== "\n" && /\s/.test(char)) { index += 1; continue; }
    if (char === "#") {
      const end = source.indexOf("\n", index);
      index = end < 0 ? source.length : end;
      continue;
    }

    const operator = source.slice(index).match(bashRedirect)?.[0];
    if (operator) {
      if (redirect) return null;
      redirect = operator;
      index += operator.length;
      continue;
    }
    const control = source.slice(index).match(bashControlOperator)?.[0];
    if (control) {
      let afterDocument = index + 1;
      if (control === "\n" && hereDocuments.length) {
        for (const { delimiter, stripTabs } of hereDocuments.splice(0)) {
          let found = false;
          while (afterDocument < source.length) {
            const end = source.indexOf("\n", afterDocument);
            const line = source.slice(afterDocument, end < 0 ? source.length : end).replace(/\r$/, "");
            afterDocument = end < 0 ? source.length : end + 1;
            if ((stripTabs ? line.replace(/^\t+/, "") : line) === delimiter) { found = true; break; }
          }
          if (!found) return null;
        }
      }
      if (!finishStage() || control === "&" || awaitingCommand && control !== "\n") return null;
      if (control === "\n" && awaitingCommand) { index += 1; continue; }
      const pipe = control === "|" || control === "|&";
      const condition = control === "&&" || control === "||";
      if (!blocks.length && !pipe && stages.length) {
        groups.push({ joiner, stages });
        stages = [];
        joiner = control;
      }
      awaitingCommand = pipe || condition;
      atCommandStart = true;
      index = control === "\n" ? afterDocument : index + control.length;
      continue;
    }

    const word = bashWord(source, index);
    if (!word) return null;
    index = word.end;
    const { token } = word;
    if (redirect) {
      if (/^(\d+)?<<-?$/.test(redirect) && (token.dynamic || !token.value)) return null;
      if (/^(\d+)?<<-?$/.test(redirect)) hereDocuments.push({ delimiter: token.value, stripTabs: redirect.endsWith("-") });
      redirections.push({ operator: redirect, target: token });
      redirect = "";
      continue;
    }
    const keyword = !token.quoted && !token.dynamic ? token.value : "";
    if (atCommandStart && !tokens.length) {
      const block = blocks.at(-1);
      if (Object.hasOwn(bashControl, keyword)) {
        blocks.push({ ...bashControl[keyword], name: keyword, body: false });
        if (keyword !== "for") continue;
      } else if (block && keyword === block.separator && !block.body) {
        block.body = true;
        continue;
      } else if (block && keyword === block.end && block.body) {
        blocks.pop();
        if (!blocks.length) summary = block.summary;
        awaitingCommand = false;
        atCommandStart = false;
        continue;
      } else if (block?.name === "if" && block.body && (keyword === "elif" || keyword === "else")) {
        if (keyword === "elif") block.body = false;
        continue;
      } else if (bashReserved.has(keyword) || keyword === "{" || keyword === "}") {
        return null;
      }
    }
    if (summary) return null;
    tokens.push(token);
    atCommandStart = false;
  }
  if (!finishStage() || awaitingCommand || blocks.length || hereDocuments.length) return null;
  if (stages.length) groups.push({ joiner, stages });
  return groups;
}
