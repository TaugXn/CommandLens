// Invocation modes used by the flat command description.
export function scriptInvocation(tokens, rule, hasInput) {
  if (!rule || rule.source !== "built-in" || rule.edited) return null;
  const command = tokens[0]?.value.toLowerCase().replace(/\.exe$/, "");
  const args = tokens.slice(1).map((token) => token.value);
  if (!["python", "python3", "py", "node", "pwsh", "powershell"].includes(command)) return null;
  const python = command !== "node" && !["pwsh", "powershell"].includes(command);
  const inline = args.findIndex((a) => python ? /^-c./.test(a) || a === "-c" : command === "node"
    ? /^(?:-[ep].*|--(?:eval|print)(?:=.*)?)$/.test(a) : /^-(?:command|c)$/i.test(a));
  if (inline >= 0 && args[inline + 1] !== "-") {
    return python ? "执行内嵌 Python 代码" : command === "node"
      ? /^-p|^--print/.test(args[inline]) ? "计算并输出内嵌 JavaScript 表达式" : "执行内嵌 JavaScript 代码" : "执行内嵌 PowerShell 代码";
  }
  const input = "从标准输入";
  if (python) {
    // A filename after '-' is an argument to the script. A filename before it selects a file instead.
    let index = 0;
    while (/^-(?:[23](?:\.\d+)?|[uBEsISqvO]+)$/.test(args[index] ?? "")) index += 1;
    if (args[index] === "--version" || args[index] === "-V") return "查看 Python 版本";
    if (args[index] === "-m") return rule.subcommand ? null : `运行 Python 模块：${args[index + 1] || "（未提供模块名）"}`;
    if (args[index] !== "-") return args[index] && !args[index].startsWith("-")
      ? `运行 Python 脚本：${tokens[index + 1].raw?.replace(/^(['"])(.*)\1$/, "$2") || args[index]}` : null;
    const version = command === "py" ? args.find((a) => /^-[23](?:\.\d+)?$/.test(a))?.slice(1) : null;
    return `运行临时 Python${version ? ` ${version}` : ""} 脚本`;
  }
  if (command === "node") {
    const options = new Set(["--check", "-c", "--input-type=module", "--input-type=commonjs", "--no-warnings"]);
    let index = 0;
    while (options.has(args[index])) index += 1;
    if (args[index] === "--version" || args[index] === "-v") return "查看 Node.js 版本";
    if (args[index] !== "-" && !(index === args.length && hasInput)) return args[index] && !args[index].startsWith("-")
      ? `${args.includes("--check") || args.includes("-c") ? "检查 JavaScript 脚本语法" : "运行 JavaScript 脚本"}：${tokens[index + 1].raw?.replace(/^(['"])(.*)\1$/, "$2") || args[index]}` : null;
    return args.includes("--check") || args.includes("-c") ? `${input}读取 JavaScript 并检查语法`
      : "运行临时 JavaScript 脚本";
  }
  const mode = args.findIndex((a) => /^-(?:file|f|command|c)$/i.test(a));
  if (mode < 0) return null;
  if (args[mode + 1] !== "-") return /^-(?:file|f)$/i.test(args[mode]) && args[mode + 1] ? `运行 PowerShell 脚本：${args[mode + 1]}` : null;
  return "运行临时 PowerShell 脚本";
}

export function assignmentValue(text) {
  const value = text.trim();
  if (/^@['"]\r?\n/.test(value)) return `多行文本（${value[1] === '"' ? "先展开 PowerShell 变量／表达式" : "不展开变量"}）`;
  if (/^'(?:[^']|'')*'$/.test(value)) return `文本「${value.slice(1, -1).replaceAll("''", "'")}」`;
  if (/^"(?:[^"`]|`.)*"$/.test(value)) return `文本「${value.slice(1, -1)}」${/\$/.test(value) ? "（展开变量／表达式）" : ""}`;
  if (/^\$true$/i.test(value)) return "布尔值真";
  if (/^\$false$/i.test(value)) return "布尔值假";
  if (/^\$null$/i.test(value)) return "空值 null";
  if (/^[-+]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return value;
  if (/^\$(?:[\w:]+|\{[^}]+\})$/.test(value)) return `${value} 的值`;
  return null;
}

export function incrementAction(text) {
  const match = /^(?:(\+\+|--)(\$[\w:]+)|(\$[\w:]+)(\+\+|--))$/.exec(text.trim());
  if (!match) return null;
  return { variable: match[2] ?? match[3], action: (match[1] ?? match[4]) === "++" ? "增加" : "减少", before: !match[1] };
}

// Examine a small set of complete statements. Never load a path or execute code.
function scriptStatements(body, python) {
  if (!body) return [];
  const clipped = body.length > 6000;
  body = body.slice(0,6000);
  const statements = [];
  let start = 0, quote = "", stack = "";
  for (let i = 0; i <= body.length; i++) {
    const c = body[i] ?? "\n";
    if (quote) {
      if (c === "\\") i++;
      else if (body.startsWith(quote, i)) { i += quote.length - 1; quote = ""; }
      continue;
    }
    if (python && (c === "'" || c === '"') && body.startsWith(c.repeat(3), i)) {
      quote = c.repeat(3);
      i += 2;
      continue;
    }
    if ("'\"`".includes(c)) { quote = c; continue; }
    if (python ? c === "#" : body.startsWith("//", i)) {
      body = body.slice(0, i) + body.slice(i).replace(/^[^\n]*/, "");
      i--;
      continue;
    }
    if (!python && body.startsWith("/*", i)) break;
    if ("([{".includes(c)) stack += c;
    if (")]}".includes(c)) {
      if (!stack || "([{".indexOf(stack.at(-1)) !== ")]}".indexOf(c)) break;
      stack = stack.slice(0, -1);
    }
    if (!stack && (c === ";" || c === "\n")) {
      if (clipped && i === body.length || statements.length >= 100) break;
      const part = body.slice(start, i);
      if (part.trim()) statements.push({ text: part.trim(), indented: python && /^\s/.test(body.slice(body.lastIndexOf("\n", start-1)+1,i)) });
      start = i + 1;
    }
  }
  if (start <= body.length) statements.push({ text: "?" });
  return statements;
}

// Split only at the current expression level. Nested arguments are visited separately.
function expressionParts(text, separator) {
  let quote = "", depth = 0, start = 0;
  const parts = [];
  for (let i=0; i<text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = "";
    } else if ("'\"\x60".includes(ch)) quote = ch;
    else if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    else if (!depth && text.startsWith(separator,i)) {
      parts.push(text.slice(start,i).trim());
      i += separator.length - 1;
      start = i + 1;
    }
  }
  return [...parts, text.slice(start).trim()];
}

function scriptActions(body, python) {
  const statements = scriptStatements(body, python);
  let path = false, image = false, os = false, browser, chromium, folder, fs, page, partial = false;
  const actions = [];
  const paths = new Map();
  const imports = new Map(), constants = new Map();
  let names, candidate, condition, handle, json = false, visited = 0;
  const literal = text => /^(['"])([^'"\\]*)\1$/.exec(text)?.[2];
  function visit(call, when = "", depth = 0) {
    if (depth > 12 || ++visited > 400) return false;
    const next = (s, guard = when) => visit(s, guard, depth+1);
    const add = action => actions.push({ ...action, when });
    if (python) {
      const choice = expressionParts(call," if ");
      if (choice.length === 2) {
        const branches = expressionParts(choice[1]," else ");
        if (branches.length !== 2) return false;
        const exists = path && /^Path\((['"])([^'"\\]+)\1\)\.exists\(\)$/.exec(branches[0]);
        const ok = next(choice[0], "仅当 " + (exists ? exists[2] + " 存在" : branches[0] + " 成立") + "时");
        return next(branches[1],"否则") && ok;
      }
    } else {
      for (const op of ["||","&&","+"]) {
        const parts = expressionParts(call,op);
        if (parts.length < 2) continue;
        let ok = true;
        for (const [i,part] of parts.entries()) {
          const guard = i && op !== "+" ? (when ? when + "，且" : "") + "前一结果为" + (op === "&&" ? "真值" : "假值") + "时" : when;
          if (!next(part,guard)) ok = false;
        }
        return ok;
      }
    }
    const wrapper = /^(print|len|json\.loads|console\.log|JSON\.parse)\((.*)\)$/s.exec(call);
    if (wrapper && (python ? ["print","len"].includes(wrapper[1]) || json && wrapper[1] === "json.loads" : ["console.log","JSON.parse"].includes(wrapper[1]))) {
      const start = actions.length;
      const args = expressionParts(wrapper[2],",");
      const output = ["print","console.log"].includes(wrapper[1]);
      if (output && when && args.length === 1 && (literal(args[0]) != null || /^\d+$/.test(args[0]))) {
        add({label:"输出",target:args[0]});
        return true;
      }
      let ok = true;
      for (const arg of args) if (!next(arg)) ok = false;
      if (actions.length === start) return false;
      const last = actions.at(-1);
      const length = wrapper[1] === "len";
      const meaning = output ? "输出结果" : length ? last.unit || "长度" : "解析 JSON";
      last.scope = [last.scope, length ? "计算" + meaning : meaning].filter(Boolean).join("，");
      if (length) last.count = meaning;
      return ok;
    }
    const chain = expressionParts(call,".");
    let mode, target, scope, unit, data;
    if (python) {
      const receiver = chain.shift();
      const direct = path && /^Path\(\s*([rR]?)(['"])([^'"]+)\2\s*\)$/.exec(receiver);
      const opened = /^open\((.*)\)$/s.exec(receiver);
      if (opened || handle && receiver === handle.name) {
        const args = opened ? expressionParts(opened[1],",") : handle.args;
        target = literal(args[0]);
        const option = args[1]?.replace(/^mode\s*=\s*/,"");
        const flag = !option || /^encoding\s*=/.test(option) ? "r" : literal(option);
        if (!target || !flag || !/^[warx]b?$/.test(flag)) return false;
        mode = flag[0];
        const method = /^(read|write)\((.*)\)$/s.exec(chain.shift() || "");
        if (method?.[1] === "write") {
          if (mode === "r") return false;
          data = method[2];
          if (/open\(|\.read/.test(data)) {
            add({label:"打开",target,suffix:mode==="w" ? "（同名时覆盖）" : "（准备写入）"});
            if (!next(data)) partial = true;
            mode = "update";
          }
        } else if (method && mode !== "r") return false;
        unit = flag.endsWith("b") ? "字节数" : "字符数";
      } else if (direct || paths.has(receiver)) {
        if (direct && !direct[1] && direct[3].includes("\\")) return false;
        target = direct ? direct[3] : paths.get(receiver);
        const method = /^(read_text|read_bytes|write_text|write_bytes|iterdir|glob|unlink|exists)\((.*)\)$/s.exec(chain.shift() || "");
        if (!method) return false;
        mode = ["glob","iterdir"].includes(method[1]) ? "dir" : method[1][0];
        if (mode === "w") data = expressionParts(method[2],",")[0];
        if (method[1] === "glob") scope = "按条件查找 " + method[2];
        unit = method[1] === "read_text" ? "字符数" : "字节数";
      } else if (os && receiver === "os") {
        target = /^(?:listdir|scandir)\(\s*(['"])([^'"\\]+)\1\s*\)$/.exec(chain.shift() || "")?.[2];
        mode = "dir";
      }
    } else {
      let method = chain.shift();
      if (method === fs || /^require\(['"](?:node:)?fs['"]\)$/.test(method)) {
        if (chain[0] === "promises") chain.shift();
        method = chain.shift();
      } else {
        const id = method.split("(")[0];
        if (!imports.has(id)) return false;
        method = imports.get(id) + method.slice(id.length);
      }
      const node = /^(readFile|writeFile|appendFile|readdir)(?:Sync)?\((.*)\)$/s.exec(method || "");
      if (!node) return false;
      const args = expressionParts(node[2],",");
      target = literal(args[0]) || constants.get(args[0]);
      mode = node[1] === "readdir" ? "dir" : node[1][0];
      if (["w","a"].includes(mode)) {
        data = args[1];
        if (!data || args.length > 3 || data.startsWith("...")) mode = "unknown";
        if (args[2] && !literal(args[2])) {
          const obj = /^\{(.*)\}$/s.exec(args[2]);
          const flags = obj && expressionParts(obj[1],",").filter(x=>x && !/^encoding\s*:\s*['"][\w-]+['"]$/.test(x));
          if (!flags || flags.length) mode = flags?.length === 1 && /^flag\s*:\s*['"](a|w|ax|wx)['"]$/.exec(flags[0])?.[1] || "unknown";
        }
      }
    }
    if (!target) return false;
    if (data && mode !== "update" && literal(data) == null && !/^(?:\w+|b['"].*['"]|JSON\.stringify\(\{[^()]*\}\))$/.test(data) && !next(data)) partial = true;
    const label = { u:"删除", dir:"查看", r:"读取", w:"写入", update:"写入", a:"追加", wx:"新建", ax:"新建", x:"新建", unknown:"写入", e:"检查" }[mode];
    const suffix = { dir:" 文件夹中的内容", w:"（同名时覆盖）", unknown:"（写入方式未知）", e:" 是否存在" }[mode] || "";
    for (const part of chain) {
      const meaning = { "trim()":"去除首尾空白", "toString()":"转换为文本", "splitlines()":"分行", length:"计算长度" }[part] || (/^split\(.*\)$/.test(part) && "分割文本");
      if (!meaning) { partial = true; break; }
      scope = [scope,meaning].filter(Boolean).join("，");
    }
    add({label,target,suffix,scope,unit});
    return true;
  }
  for (let { text, indented } of statements) {
    if (!indented) condition = handle = null;
    if (indented && (condition || handle)) {
      if (/^(?:def |class |if |from |import |\w+\s*(?:,|[-+*/]?=))/.test(text)) { partial = true; break; }
      if (!visit(text,condition)) partial = true;
      continue;
    }
    if (indented) {
      const child = names && /^(\w+)\s*=\s*(\w+)\s*\/\s*(['"])([^'"\\]+)\3\s*\/\s*(\w+)$/.exec(text);
      if (child && child[5] === names.item && paths.has(child[2])) {
        candidate = { name: child[1], folder: paths.get(child[2]) + "/" + child[4] };
        paths.delete(child[1]);
        continue;
      }
      const remove = candidate && /^if (\w+)\.exists\(\):\s*\1\.unlink\(\)$/.exec(text);
      if (remove && remove[1] === candidate.name) {
        actions.push({label:"删除", target:candidate.folder, suffix:" 中存在的指定文件", scope:"逐项检查，仅在存在时删除 " + names.files});
        candidate = null;
        continue;
      }
      candidate = null;
      const assigned = /^(\w+)\s*=(?!=)/.exec(text);
      if (assigned) paths.delete(assigned[1]);
      if (folder && image && /^Image\.open\(\s*\w+\s*\)\.size$/.test(text.replace(/^\w+\s*=\s*/, "").replace(/^print\((.*)\)$/, "$1")) &&
        text.includes("open(" + folder.item + ")")) {
        actions.push({ label: "查看", target: folder.dir, suffix: " 文件夹中的图片尺寸", scope: `逐个读取匹配 ${folder.filter} 的图片尺寸` });
      } else partial = true;
      continue;
    }
    candidate = names = folder = null;
    const batch = python && path && /^for (\w+) in \[((?:\s*['"][^'"\\/:]+['"]\s*,)*\s*['"][^'"\\/:]+['"]\s*)\]:$/.exec(text);
    if (batch) {
      names = {item:batch[1],files:batch[2]};
      paths.delete(batch[1]);
      continue;
    }
    if (python && text === "import json") { json = true; continue; }
    const withOpen = python && /^with open\((.*)\) as (\w+):$/.exec(text);
    if (withOpen) {
      handle = {name:withOpen[2],args:expressionParts(withOpen[1],",")};
      if (handle.args[1] && !/^encoding\s*=|^['"]r[b]?['"]$/.test(handle.args[1])) {
        if (!visit("open(" + withOpen[1] + ")")) partial = true;
      }
      continue;
    }
    const branch = python ? /^if ([^:]+):\s*(.*)$/.exec(text) : /^if\s*\((\w+)\)\s*(.+)$/.exec(text);
    if (branch) {
      const exists = /^(\w+)\.exists\(\)$/.exec(branch[1]);
      condition = "仅当 " + (exists && paths.has(exists[1]) ? paths.get(exists[1]) + " 存在" : branch[1] + " 成立") + "时";
      if (/^\w+\s*(?:,|[-+*/]?=)/.test(branch[2])) { partial = true; break; }
      if (branch[2] && !visit(branch[2],condition)) partial = true;
      continue;
    }
    if (python && /^(?:def|async def|class|if|elif|else|while|try|except|with)\b/.test(text)) { partial = true; break; }
    if (python && text === "from pathlib import Path") { path = true; continue; }
    if (python && text === "from PIL import Image") { image = true; continue; }
    if (python && text === "import os") { os = true; continue; }
    const loop = python && path && /^for (\w+) in Path\((['"])([^'"\\]+)\2\)\.(glob|iterdir)\((?:(['"])([^'"]+)\5)?\):$/.exec(text);
    if (loop) { folder = { item: loop[1], dir: loop[3], filter: loop[6] || "全部文件" }; continue; }
    const mod = !python && /^(?:(?:const|let|var)\s+(\w+)\s*=\s*require\(\s*['"](?:node:)?fs(?:\/promises)?['"]\s*\)|import\s+(?:\*\s+as\s+)?(\w+)\s+from\s+['"](?:node:)?fs(?:\/promises)?['"])$/.exec(text);
    if (mod) { fs = mod[1] || mod[2]; continue; }
    if (!python && /^(?:const\s*\{\s*chromium\s*\}\s*=\s*require\(['"]playwright['"]\)|import\s*\{\s*chromium\s*\}\s*from\s*['"]playwright['"])$/.test(text)) { chromium = true; continue; }
    const named = !python && /^(?:(?:const|let|var)\s*\{([^}]+)\}\s*=\s*require\(['"](?:node:)?fs(?:\/promises)?['"]\)|import\s*\{([^}]+)\}\s*from\s*['"](?:node:)?fs(?:\/promises)?['"])$/.exec(text);
    if (named) {
      for (const entry of (named[1] || named[2]).split(",")) {
        const [method, alias] = entry.trim().split(/\s*(?::|\bas\b)\s*/);
        imports.set(alias || method,method);
      }
      continue;
    }
    if (python && (/^(?:from|import)\b/.test(text) || /^\w+\s*(?:,|[-+*/]=)/.test(text))) { partial = true; break; }
    if (!python && (/^\w+\s*(?:\.\w+\s*=|[-+*/]=)/.test(text) || /^(?:\(?\{.*\}\s*=|import\b)/.test(text))) { partial = true; break; }
    const assignment = /^(?:(?:const|var|let)\s+)?(\w+)\s*=\s*(?!=)/.exec(text);
    const dest = assignment?.[1];
    let call = text.slice(assignment?.[0].length || 0).replace(/^await\s+/, "");
    if (!python && dest) {
      if (dest === "require" || dest === fs) { partial = true; break; }
      imports.delete(dest);
      constants.delete(dest);
      if (literal(call)) { constants.set(dest,literal(call)); continue; }
    }
    if (python && dest && ["Path","open","os","json","Image"].includes(dest)) { partial = true; break; }
    if (python && path) {
      const direct = /^Path\((['"])([^'"\\]+)\1\)$/.exec(call) || /^Path\([rR](['"])([^'"]+)\1\)$/.exec(call);
      const child = /^(\w+)\s*\/\s*(['"])([^'"\\/:][^'"\\:]*)\2$/.exec(call);
      if (dest && dest !== "Path" && child && paths.has(child[1])) {
        paths.set(dest, paths.get(child[1]) + "/" + child[3]);
        continue;
      }
      const composed = /^\((\w+)\s*\/\s*(['"])([^'"\\/:][^'"\\:]*)\2\)(\..*)$/s.exec(call);
      const receiver = /^(\w+)(\..*)$/s.exec(call);
      if (composed && paths.has(composed[1])) call = `Path(r'${paths.get(composed[1])}/${composed[3]}')${composed[4]}`;
      if (receiver && paths.has(receiver[1])) call = `Path(r'${paths.get(receiver[1])}')${receiver[2]}`;
      paths.delete(dest);
      if (dest && direct && dest !== "Path") { paths.set(dest, direct[2]); continue; }
    }
    if (!python && chromium && dest && /^chromium\.launch\([^;]*\)$/.test(call)) { browser = dest; continue; }
    if (!python && browser && dest && call === browser + ".newPage()") { page = dest; continue; }
    if (!python && page && call.startsWith(page + ".")) {
      const web = /^(goto|click)\(\s*(['"])([^'"\\]+)\2(?:,.*)?\)$/.exec(call.slice(page.length + 1));
      const shot = /^screenshot\(\s*\{\s*path\s*:\s*(['"])([^'"\\]+)\1\s*(?:,[^{}]*)?\}\s*\)$/.exec(call.slice(page.length + 1));
      if (web) { actions.push({ label: web[1] === "goto" ? "打开网页" : "点击", target: web[3] }); continue; }
      if (shot) { actions.push({ label: "截图", target: shot[2], suffix: "（同名时覆盖）" }); continue; }
    }
    if (!visit(call,condition) && !/^(?:print|console\.log)\((?:['"][^'"]*['"]|[\w.]+)\)$/.test(call)) partial = true;
    if (dest && [fs,page,browser,"Path","os","Image","open","require"].includes(dest)) break;
  }
  return { actions, partial };
}

export function scriptOperation(step, input, make, shorten) {
  const python = step.ruleId !== "node";
  const lang = python ? "Python" : "JavaScript";
  const args = [...step.args];
  let check = false;
  while (args.length && (python ? /^-(?:[23](?:\.\d+)?|[uBEsISqvO]+)$/ : /^(?:--check|-c|--input-type=(?:module|commonjs)|--no-warnings)$/).test(args[0].value)) {
    if (!python && ["--check","-c"].includes(args[0].value)) check = true;
    args.shift();
  }
  const first = args[0]?.value;
  if (first === "--version" || first === (python ? "-V" : "-v")) return make("查看", python ? "Python 版本" : "Node.js 版本");
  if (python && first === "-m") return make("运行", `Python 模块 ${args[1]?.value || "（未知）"}`);
  const inline = (python ? /^-c(.*)$/s : /^(?:-[ep]|--(?:eval|print)(?:=|$))(.*)$/s).exec(first || "");
  if (check) {
    const name = first && first !== "-" ? first : null;
    return make("检查", name ? shorten(name) + " 的语法" : "临时 JavaScript 脚本语法", `只检查 ${name || "临时 JavaScript 脚本"} 的语法，不执行代码`);
  }
  if (!inline && first && first !== "-" && !first.startsWith("-")) return make("运行", shorten(first), `使用 ${lang} 运行脚本 ${first}`, [], 3);
  if (!inline && input?.path && !input.range) return make("运行", shorten(input.path), `使用 ${lang} 运行从 ${input.path} 读取的代码`, [], 3);
  const kind = inline ? "内嵌" : "临时";
  const body = inline ? (inline[1] || (!args[1]?.dynamic && args[1]?.value)) : (!first || first === "-") && input?.body;
  const { actions, partial } = scriptActions(body, python);
  if (!actions.length) return make("运行", `${kind} ${lang} 脚本`, `运行${kind} ${lang} 脚本（具体操作未知）`, [], 1);
  const write = actions.find(a => a.label === "删除") || actions.find(a => ["写入","追加","新建","截图"].includes(a.label));
  const main = write || actions[0];
  const lines = actions.map(a => (a.when ? a.when + "，" : "") + `${lang} 脚本${a.label} ${a.target}${a.suffix || ""}${a.scope ? "，" + a.scope : ""}`);
  if (main.count && !write && !partial && actions.length === 1)
    return make("统计", shorten(main.target) + " 的" + main.count, lines, [], 2);
  const opened = actions.find(a => a.label === "打开" && a.target === main.target);
  const title = (main.label === "删除" && main.scope ? "指定文件（仅存在时）" : shorten(main.target) + (main.suffix || opened?.suffix || "")) + (main.when ? "（" + main.when + "）" : "");
  if (partial) return make("运行", `脚本（含${main.label} ${title} 等操作）`, [...lines, "其余操作未完全识别"], [], write ? 5 : 3);
  if (actions[0].label === "打开网页" && actions.every(a => ["打开网页","点击","截图"].includes(a.label)) && actions.length > 1)
    return make("打开", "网页并" + actions.slice(1).map(a => a.label).join("、"), lines, [], write ? 5 : 3);
  return make(main.label, title + (actions.length > 1 && !write ? " 等操作" : ""), lines, [], write ? 5 : 2);
}
