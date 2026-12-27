const bashRedirect = /^(?:\d+)?(?:&>>|&>|<<<|<<-?|>>|>\||>&|<&|<>|>|<)/;
const bashControlOperator = /^(?:&&|\|\||\|&|[;|&\n])/;

function bashEscapedLength(source, index) {
  return source.startsWith("\r\n", index + 1) ? 3 : 2;
}

function bashWord(source, start, one = false) {
  const contexts = [], substitutions = [], guards = [];
  let inner = -1, innerDepth;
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
    if (!context && /[\s;|&<>()]/.test(char)) break;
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
      if (inner >= 0 && contexts.length === innerDepth) {
        const body = source.slice(inner, cursor);
        substitutions.push(guards.length ? { body, guards: guards.slice() } : body);
        inner = -1;
        if (one) { contexts.pop(); cursor++; break; }
      }
      if (guards.at(-1)?.depth === contexts.length) guards.pop();
      contexts.pop();
    } else if (!literal && char === "$" && (next === "(" || next === "{" || next === "'" && context !== '"')) {
      if (next === "'") quoted = true;
      else dynamic = true;
      variable ||= next === "{";
      contexts.push(next === "(" ? ")" : next === "{" ? "}" : "$'");
      if (next === "{" && inner < 0) {
        const guard = /^([A-Za-z_]\w*)(:?[-+=?])/.exec(source.slice(cursor+2));
        if (guard) guards.push({name:guard[1],operator:guard[2],depth:contexts.length});
      }
      if (next === "(" && inner < 0) { inner = cursor + 2; innerDepth = contexts.length; }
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
      if (inner < 0) { inner = cursor + 1; innerDepth = contexts.length; }
      dynamic = true;
    } else {
      if (!literal && char === "$" && /[\w?@*#!$-]/.test(next ?? "")) dynamic = variable = true;
      if (!context && char === "=" && !quoted && /^[a-zA-Z_]\w*\+?$/.test(value)) assignment = true;
      if (!dynamic) value += char;
    }
    cursor += 1;
  }
  if (contexts.length || cursor === start) return null;
  return { token: { substitutions, value, quoted, dynamic, variable, assignment, raw: source.slice(start, cursor), start, end: cursor }, end: cursor };
}

function bashLex(source, recover = false) {
  const tokens = [], documents = [];
  const incomplete = () => recover ? [...tokens, { op: "<incomplete>", raw: "", start: source.length, end: source.length }] : null;
  let redirect = "";
  for (let i = 0; i < source.length;) {
    if (source[i] === "\\" && /[\r\n]/.test(source[i + 1] ?? "")) { i += bashEscapedLength(source, i); continue; }
    if (source[i] !== "\n" && /\s/.test(source[i])) { i++; continue; }
    if (source[i] === "#") { const end = source.indexOf("\n", i); i = end < 0 ? source.length : end; continue; }
    const start = i;
    const operator = source.slice(i).match(bashRedirect)?.[0] ?? source.slice(i).match(bashControlOperator)?.[0];
    if (operator) {
      tokens.push({ op: operator, raw: operator, start, end: i + operator.length });
      i += operator.length;
      if (/^(?:\d+)?<<-?$/.test(operator)) redirect = operator;
      if (operator === "\n") {
        for (const { delimiter, stripTabs, token } of documents.splice(0)) {
          let found = false;
          const lines = [];
          while (i < source.length) {
            const end = source.indexOf("\n", i);
            const line = source.slice(i, end < 0 ? source.length : end).replace(/\r$/, "");
            i = end < 0 ? source.length : end + 1;
            if ((stripTabs ? line.replace(/^\t+/, "") : line) === delimiter) { found = true; break; }
            lines.push(stripTabs ? line.replace(/^\t+/, "") : line);
          }
          if (token.quoted) token.body = lines.join("\n");
          else {
            const text = lines.join("\n");
            for (let j = 0; j < text.length; j++) {
              if (text[j] === "\\") { j++; continue; }
              if (text.startsWith("$(", j) || text[j] === "\x60") {
                const sub = bashWord(text, j, true);
                if (!sub) break;
                token.substitutions.push(...sub.token.substitutions);
                j = sub.end - 1;
              }
            }
          }
          if (!found) { tokens.pop(); return incomplete(); }
        }
      }
      continue;
    }
    if (source.startsWith("((", i) || source.startsWith("[[", i)) {
      const arithmetic = source.startsWith("((", i), close = arithmetic ? "))" : "]]";
      let end = i + 2, depth = 0, quote = "";
      for (; end < source.length; end++) {
        const ch = source[end];
        if (ch === "\\" && quote !== "'") { end++; continue; }
        if (quote) { if (ch === quote) quote = ""; continue; }
        if (ch === "'" || ch === '"') { quote = ch; continue; }
        if (!depth && source.startsWith(close, end)) break;
        if (arithmetic && ch === "(") depth++;
        if (arithmetic && ch === ")") depth--;
      }
      if (end === source.length) return incomplete();
      i = end + 2;
      tokens.push({ value: source.slice(start, i), raw: source.slice(start, i), start, end: i, expression: true });
      continue;
    }
    if ("(){}".includes(source[i]) && ("()".includes(source[i]) || /[\s;\n]|^$/.test(source[i + 1] ?? ""))) {
      tokens.push({ op: source[i], raw: source[i], start, end: ++i }); continue;
    }
    const word = bashWord(source, i);
    if (!word) return incomplete();
    i = word.end;
    tokens.push(word.token);
    if (redirect) {
      if (word.token.dynamic || !word.token.value) return incomplete();
      documents.push({ token: word.token, delimiter: word.token.value, stripTabs: redirect.endsWith("-") }); redirect = "";
    }
  }
  return documents.length || redirect ? incomplete() : tokens;
}

// Keep compound commands as nodes; command words and script bodies use the same lexer.
export function parseBash(source, recover = false) {
  const tokens = bashLex(source, recover);
  if (!tokens) return null;
  let cursor = 0;
  let completed = [];
  const key = (token = tokens[cursor]) => token?.op ?? (!token?.quoted && !token?.dynamic ? token?.value : "");
  const take = (expected) => { if (key() !== expected) throw new Error("syntax"); return tokens[cursor++]; };
  const skip = () => { while ([";", "\n"].includes(key())) cursor++; };
  const raw = (start, end = cursor) => tokens[start] ? source.slice(tokens[start].start, tokens[end - 1]?.end ?? tokens[start].end) : "";
  const condition = (stop, depth) => { const start = cursor; const groups = list(new Set([stop]), depth); return { text: raw(start), groups }; };
  function compound(depth) {
    if (depth > 32) throw new Error("depth");
    const type = key();
    if (type === "if") {
      cursor++;
      const branches = [];
      let test = condition("then", depth + 1);
      take("then");
      for (;;) {
        const body = list(new Set(["elif", "else", "fi"]), depth + 1);
        branches.push({ condition: test?.text ?? null, conditionGroups: test?.groups, body });
        if (key() === "fi") { cursor++; break; }
        if (key() === "else") { cursor++; test = null; }
        else { take("elif"); test = condition("then", depth + 1); take("then"); }
      }
      return { type, branches };
    }
    if (["for", "while", "until"].includes(type)) {
      cursor++;
      const start = cursor;
      let test;
      if (type === "for") {
        while (tokens[cursor] && ![";", "\n"].includes(key())) cursor++;
        test = raw(start); skip();
      } else test = condition("do", depth + 1).text;
      take("do");
      const body = list(new Set(["done"]), depth + 1); take("done");
      return { type, condition: test.replace(/[;\s]+$/, ""), body };
    }
    if (type === "case") {
      cursor++;
      const start = cursor;
      while (tokens[cursor] && key() !== "in") cursor++;
      const subject = raw(start); take("in"); skip();
      const branches = [];
      while (tokens[cursor] && key() !== "esac") {
        if (key() === "(") cursor++;
        const begin = cursor;
        while (tokens[cursor] && key() !== ")") cursor++;
        const pattern = raw(begin); take(")");
        const body = list(new Set([";;", "esac"]), depth + 1);
        branches.push({ condition: pattern, body });
        if (key() === ";" && key(tokens[cursor + 1]) === ";") cursor += 2;
        skip();
      }
      take("esac"); return { type: "switch", condition: subject, branches };
    }
    if (type === "function" || key(tokens[cursor + 1]) === "(" && key(tokens[cursor + 2]) === ")") {
      if (type === "function") cursor++;
      const name = tokens[cursor++]?.raw;
      if (key() === "(") { cursor++; take(")"); }
      skip(); take("{"); const body = list(new Set(["}"]), depth + 1); take("}");
      return { type: "function", name, body };
    }
    return null;
  }
  function list(stops = new Set(), depth = 0) {
    const groups = [];
    let stages = [], joiner = "", required = false;
    const flush = () => { if (stages.length) groups.push({ joiner, stages }); stages = []; if (!depth) completed = [...groups]; };
    skip();
    while (cursor < tokens.length) {
      if (stops.has(key()) || stops.has(";;") && key() === ";" && key(tokens[cursor + 1]) === ";") break;
      const start = cursor;
      const node = compound(depth);
      if (node) stages.push({ node, tokens: [], redirections: [], raw: raw(start) });
      else {
        if (["then", "elif", "else", "fi", "do", "done", "esac", "}", ")", "(", "{"].includes(key())) throw new Error("syntax");
        const words = [], redirections = [];
        while (cursor < tokens.length && ![";", "\n", "&&", "||", "|", "|&", "&"].includes(key())) {
          const token = tokens[cursor++];
          if (token.op) {
            if (!bashRedirect.test(token.op)) throw new Error("syntax");
            const target = tokens[cursor++];
            if (!target || target.op) throw new Error("syntax");
            redirections.push({ operator: token.op, target });
          } else words.push(token);
        }
        if (!words.length && !redirections.length) throw new Error("syntax");
        stages.push({ tokens: words, redirections, raw: raw(start) });
      }
      required = false;
      if (stops.has(key())) break;
      const op = key();
      if (!op) break;
      if (stops.has(";;") && op === ";" && key(tokens[cursor + 1]) === ";") break;
      if (![";", "\n", "&&", "||", "|", "|&"].includes(op)) throw new Error("syntax");
      cursor++;
      if (op !== "|" && op !== "|&") { flush(); joiner = op; }
      required = ["&&", "||", "|", "|&"].includes(op);
      if (required) { while (key() === "\n") cursor++; }
      else skip();
    }
    if (required) throw new Error("syntax");
    flush(); return groups;
  }
  try { const groups = list(); return cursor === tokens.length ? groups : recover ? completed : null; } catch { return recover ? completed : null; }
}
