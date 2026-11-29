// Interpret invocation mode only; embedded script bodies remain opaque.
export function scriptInvocation(tokens, rule, hasInput) {
  if (!rule || rule.source !== "built-in" || rule.edited) return null;
  const command = tokens[0]?.value.toLowerCase().replace(/\.exe$/, "");
  const args = tokens.slice(1).map((token) => token.value);
  if (!["python", "python3", "py", "node", "pwsh", "powershell"].includes(command)) return null;
  const python = command !== "node" && !["pwsh", "powershell"].includes(command);
  const inline = args.findIndex((a) => python ? /^-c./.test(a) || a === "-c" : command === "node"
    ? /^(?:-[ep].*|--(?:eval|print)(?:=.*)?)$/.test(a) : /^-(?:command|c)$/i.test(a));
  if (inline >= 0 && args[inline + 1] !== "-") {
    return python ? "执行 Python 代码（含内嵌代码，仅概述外层调用）" : command === "node"
      ? /^-p|^--print/.test(args[inline]) ? "对 JavaScript 表达式求值并打印结果（含内嵌代码，仅概述外层调用）" : "执行 JavaScript 代码（含内嵌代码，仅概述外层调用）" : null;
  }
  const input = "从标准输入";
  if (python) {
    // A filename after '-' is an argument to the script. A filename before it selects a file instead.
    let index = 0;
    while (/^-(?:[23](?:\.\d+)?|[uBEsISqvO]+)$/.test(args[index] ?? "")) index += 1;
    if (args[index] !== "-") return null;
    const version = command === "py" ? args.find((a) => /^-[23](?:\.\d+)?$/.test(a))?.slice(1) : null;
    return `由 Python${version ? ` ${version}` : ""}${input}读取文本并作为脚本执行`;
  }
  if (command === "node") {
    const options = new Set(["--check", "-c", "--input-type=module", "--input-type=commonjs", "--no-warnings"]);
    let index = 0;
    while (options.has(args[index])) index += 1;
    if (args[index] !== "-" && !(index === args.length && hasInput)) return null;
    return args.includes("--check") || args.includes("-c") ? `${input}读取 JavaScript 并检查语法`
      : `${input}读取并${args.includes("--input-type=module") ? "以 ES module 模式" : ""}执行 JavaScript 脚本`;
  }
  const mode = args.findIndex((a) => /^-(?:file|f|command|c)$/i.test(a));
  if (mode < 0 || args[mode + 1] !== "-") return null;
  return `${input}读取命令并交给 PowerShell 子进程执行（${args[mode]} -）${args.some((a) => /^-noprofile$/i.test(a)) ? "，不加载配置文件" : ""}`;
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
