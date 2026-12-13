import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { explainCommand, mergeRules, parseRuleMarkdown, EXPLANATION_VERSION } from "../app/src/core/explain.mjs";
import { createRuleFiles } from "../app/src/core/rule-files.mjs";

const rules = parseRuleMarkdown(await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8"), "built-in");
const cases = [
  ["git rev-list --count HEAD", /统计.*HEAD.*输出/, null],
  ["git -C repo rev-list -n 3 --all --reverse", /最多 3.*反向.*repo/, null],
  ["git cat-file -p HEAD:src/main.js", /内容.*HEAD:src\/main.js.*输出/, null],
  ["git cat-file -t HEAD", /对象类型.*HEAD/, null],
  ["git cat-file -e HEAD", /是否存在/, null],
  ["npm view react version --json", /react.*version.*JSON/, /索引/],
  ["npm view react version --offline", /离线缓存/, null],
  ["npm pack --pack-destination out --ignore-scripts", /\.tgz.*out.*跳过/, /归档文件/],
  ["npm pack --dry-run --ignore-scripts", /仅预演/, null],
  ["npm audit --json --audit-level high", /报告.*JSON.*high/, /依赖信息/],
  ["npm audit fix --dry-run --ignore-scripts", /仅预演.*修复/, /^向软件包索引/],
  ["npm audit fix --package-lock-only --ignore-scripts", /只更新锁文件/, /更改依赖锁文件/],
  ["uv venv .venv --python 3.13 --clear --offline", /\.venv.*3.13.*清除/, /清除目标目录/],
  ["uv pip install -r requirements.txt --offline", /requirements.txt.*离线缓存/, /^更改 Python/],
  ["uv pip install requests --dry-run --offline", /仅预演.*requests/, null],
  ["uv pip install -e . --system", /系统 Python.*可编辑安装/, /软件包/],
  ["uv pip show requests --files", /requests.*位置.*列出安装文件/, null],
  ["python -m compileall -q -j 2 src", /src.*检查语法.*并行任务数 2.*__pycache__/, /\.pyc/],
  ["tsc --noEmit -p tsconfig.json", /tsconfig.json.*类型.*不生成/, null],
  ["tsc --outDir dist", /输出目录「dist」/, /编译输出/],
  ["tsc --emitDeclarationOnly", /只生成类型声明/, /类型声明/],
  ["ruff check src --fix", /src.*自动修复/, /修改 Python/],
  ["ruff check src --fix --diff", /仅输出修复差异/, null],
  ["ruff format --check src", /检查.*src.*不写回/, null],
  ["ruff format src --line-length 100", /格式化.*src.*100/, /写回/],
  ["npx tsc --noEmit", /通过 npx.*不生成编译文件/, /npm 包/],
  ["npx --yes tsc --noEmit -p app.json", /app.json.*不生成/, /npm 包/],
  ["uv run --no-sync --offline ruff check --fix src", /ruff.*src.*自动修复/, /^修改 Python/],
  ["uv --project app run --no-sync --offline ruff format --check src", /app.*检查.*src.*不写回/, null],
];
for (const [command, summary, effect] of cases) {
  for (const shell of ["pwsh", "bash"]) test(`0.9.0 rule semantics (${shell}): ${command}`, () => {
    const result = explainCommand(command, shell, rules);
    assert.match(result.summaryLines.join("；"), summary);
    if (effect) assert.ok(result.effects.some((text) => effect.test(text)), JSON.stringify(result));
    else assert.deepEqual(result.effects, []);
    assert.equal(result.ruleVersion, EXPLANATION_VERSION);
  });
}

test("0.9.0 adds twelve effective rules and keeps user overrides for bare and wrapped commands", () => {
  assert.equal(rules.length, 223);
  for (const rule of rules.slice(211)) {
    for (const shell of ["pwsh", "bash"]) {
      assert.deepEqual(explainCommand(rule.examples[0], shell, rules).ruleIds, [rule.id]);
      const override = { ...rule, summary: "用户说明", effects: ["用户影响"], source: "custom" };
      const result = explainCommand(rule.examples[0], shell, mergeRules(rules, [override]));
      assert.match(result.summary, /^用户说明/);
      assert.deepEqual(result.effects, ["用户影响"]);
    }
  }
  const custom = { ...rules.find((rule) => rule.id === "tsc"), summary: "自定义编译", effects: [], source: "custom" };
  assert.match(explainCommand("npx tsc --noEmit", "bash", mergeRules(rules, [custom])).summary, /自定义编译/);
});

test("0.9.0 dictionary upgrade offers twelve rules after confirmation and preserves edited defaults, custom rules and notes", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "commandlens-rules-090-"));
  assert.equal(path.dirname(dir), path.resolve(tmpdir()));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const document = { version: 2, builtinRules: rules.slice(0, 211).map(({ source, ...rule }) => rule),
    customRules: [], processedBuiltinIds: rules.slice(0, 211).map(rule => rule.id), acceptedDefaults: "0".repeat(64) };
  document.customRules.push({ id: "tsc", shell: "any", command: "tsc", summary: "用户编译说明" });
  document.builtinRules[0].summary = "保留原默认区编辑";
  await writeFile(path.join(dir, "rules.md"), "```json\n" + JSON.stringify(document, null, 2) + "\n```\n保留笔记\n");
  const current = createRuleFiles(dir, rules);
  const updated = await current.load();
  assert.equal(updated.rules.length, 212);
  assert.equal(updated.updateAvailable, true);
  assert.equal(explainCommand("tsc", "pwsh", updated.rules).summary, "用户编译说明");
  assert.equal(updated.rules.find((rule) => rule.id === rules[0].id).summary, "保留原默认区编辑");
  const saved = await readFile(current.paths.custom, "utf8");
  await current.load();
  assert.equal(await readFile(current.paths.custom, "utf8"), saved);
  assert.match(saved, /保留笔记/);
  const accepted = await current.load(true);
  assert.equal(accepted.rules.length, 223);
  assert.equal(accepted.updateAvailable, false);
  assert.equal(await readFile(current.paths.custom, "utf8"), saved);
  assert.equal(parseRuleMarkdown(await readFile(current.paths.builtin, "utf8")).length, 223);
});
