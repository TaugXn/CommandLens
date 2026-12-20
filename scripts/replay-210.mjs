// Run with node --test-skip-pattern="imports personal rules" scripts/replay-210.mjs
import { registerHooks } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { after } from "node:test";
import { canonicalShell, explainCommand, explainFlatCommand, parseRuleMarkdown } from "../app/src/core/explain.mjs";
import { readableExplanation, titleParts } from "../app/ui/assets/explanation.mjs";

const rules = parseRuleMarkdown(readFileSync(new URL("../app/rules/builtin.md", import.meta.url), "utf8"), "built-in");
const pairs = new Map();
function capture(fn) {
  return (command, shell, ...args) => {
    if (typeof command === "string" && command.trim() && command.length <= 10000 && ["powershell","bash"].includes(canonicalShell(shell)))
      pairs.set(JSON.stringify([command, shell]), { command, shell });
    return fn(command, shell, ...args);
  };
}
globalThis.capture210 = capture;

// Intercept only direct calls from the historical tests, never recursive interpreter calls.
const hooks = registerHooks({
  load(url, context, next) {
    const result = next(url, context);
    if (!/\/test\/(core|explain-\d+)\.test\.mjs$/.test(url)) return result;
    const source = result.source.toString().replace(/import \{ (explain(?:Flat)?Command),/, (_, name) =>
      'const ' + name + ' = globalThis.capture210(original);\nimport { ' + name + ' as original,');
    return { ...result, source };
  },
});
for (const version of ["core","070","080","090","100","110","150","160"])
  await import("../test/" + (version === "core" ? version : "explain-" + version) + ".test.mjs");
hooks.deregister();
delete globalThis.capture210;
after(() => {
  function replay({command, shell}) {
    try {
      const low = explainFlatCommand(command, shell, rules);
      const result = explainCommand(command, shell, rules);
      const panel = readableExplanation(result);
      return { command, shell, low, result, panel: { title:titleParts(panel).join(""), lines:panel.summaryLines, effects:panel.effects } };
    } catch (error) { return {command, shell, error:error.message}; }
  }
  const original = [...pairs.values()].map(replay);
  const examples = rules.flatMap(r => (r.examples || []).flatMap(command =>
    (r.shell === "any" ? ["pwsh","bash"] : [r.shell]).map(shell => replay({command,shell}))));
  console.log({ commands:new Set(original.map(r=>r.command)).size, pairs:original.length,
    rules:new Set(original.flatMap(r=>r.result?.ruleIds || [])).size, examples:examples.length });
  mkdirSync("artifacts",{recursive:true});
  writeFileSync("artifacts/replay-210.json", JSON.stringify({original,examples}));
  const ids = new Set(original.flatMap(r=>r.result?.ruleIds || []));
  if (original.length < 5626 || rules.some(rule=>!ids.has(rule.id)) ||
      [...original,...examples].some(r=>r.error || r.panel.lines.filter(s=>s.length === 1).length > 3))
    throw Error("回放缺少用例、规则未命中或出现异常详情");
});
