import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { explainCommand, parseCompleteRuleMarkdown, parseRuleMarkdown } from "../app/src/core/explain.mjs";
import { createRuleFiles } from "../app/src/core/rule-files.mjs";

const rule = (id, summary = id) => ({ id, shell: "powershell", command: id, summary });
const legacy = (rules) => "# 原规则\n\n```json\n" + JSON.stringify({ version: 1, rules }) + "\n```\n\n保留旧笔记。\n";
const complete = (document, notes = "") => "# 完整规则\r\n\r\n```json\r\n" + JSON.stringify(document) + "\r\n```\r\n" + notes;

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "command-lens-"));
  t.after(async () => {
    for (const name of await readdir(directory)) await unlink(join(directory, name));
    await rmdir(directory);
  });
  return directory;
}

test("legacy migration waits for valid input and preserves its original bytes", async (t) => {
  const directory = await fixture(t);
  const legacyPath = join(directory, "user-rules.md");
  const files = createRuleFiles(directory, [rule("base")]);
  await writeFile(legacyPath, "invalid");
  await assert.rejects(files.load(), /user-rules.md:1/);
  assert.equal(files.path, legacyPath);
  await assert.rejects(readFile(join(directory, "rules.md")), { code: "ENOENT" });

  const original = legacy([rule("base", "自定义")]);
  await writeFile(legacyPath, original);
  const migrated = await files.load();
  assert.equal(files.path, join(directory, "rules.md"));
  assert.equal(migrated.rules[0].summary, "自定义");
  assert.equal(migrated.updateAvailable, false);
  assert.equal(await readFile(legacyPath, "utf8"), original);

  const completeText = await readFile(files.path, "utf8");
  await writeFile(legacyPath, "invalid again");
  await createRuleFiles(directory, [rule("base")]).load();
  assert.equal(await readFile(files.path, "utf8"), completeText);
});

test("new defaults append once and a confirmed replacement backs up the whole file", async (t) => {
  const directory = await fixture(t);
  const old = createRuleFiles(directory, [rule("base"), rule("deleted")]);
  await old.load();
  const { document } = parseCompleteRuleMarkdown(await readFile(old.path, "utf8"));
  document.builtinRules = [rule("base", "手动改过"), rule("local")];
  document.customRules = [rule("added", "自定义覆盖新增项")];
  const notes = "\r\n笔记原文。\r\n\r\n";
  await writeFile(old.path, complete(document, notes));

  const files = createRuleFiles(directory, [rule("base", "随包新版"), rule("deleted"), rule("added")]);
  const loaded = await files.load();
  assert.equal(loaded.updateAvailable, true);
  const updatedText = await readFile(files.path, "utf8");
  const updated = parseCompleteRuleMarkdown(updatedText).document;
  assert.deepEqual(updated.builtinRules, [rule("base", "手动改过"), rule("local"), rule("added")]);
  assert.deepEqual(updated.processedBuiltinIds, ["base", "deleted", "added"]);
  assert.equal(loaded.rules.find((entry) => entry.id === "added").summary, "自定义覆盖新增项");
  assert.ok(updatedText.endsWith(notes));
  await files.load();
  assert.equal(await readFile(files.path, "utf8"), updatedText);

  const replaced = await files.load(true);
  assert.equal(replaced.updateAvailable, false);
  assert.equal(await readFile(join(directory, replaced.backup), "utf8"), updatedText);
  const replacedText = await readFile(files.path, "utf8");
  const replacement = parseCompleteRuleMarkdown(replacedText).document;
  assert.deepEqual(replacement.builtinRules, [rule("base", "随包新版"), rule("deleted"), rule("added")]);
  assert.deepEqual(replacement.customRules, [...document.customRules, rule("local")]);
  assert.ok(replacedText.endsWith(notes));
});

test("PowerShell 0.6.0 B06: local defaults remain edited or deleted across reloading", async (t) => {
  const directory = await fixture(t);
  const bundled = parseRuleMarkdown(await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8"), "built-in");
  const files = createRuleFiles(directory, bundled);
  await files.load();
  const { document } = parseCompleteRuleMarkdown(await readFile(files.path, "utf8"));
  document.builtinRules = document.builtinRules.filter(({ id }) => id !== "ps-measure-object");
  const select = document.builtinRules.find(({ id }) => id === "ps-select-object");
  select.summary = "手动编辑的选择";
  select.effects = ["手动添加的影响"];
  await writeFile(files.path, complete(document));
  const { rules } = await files.load();
  const explain = (command) => explainCommand(command, "pwsh", rules);
  assert.equal(explain("Select-Object -First 5").summary, "手动编辑的选择，选取开头 5 个对象");
  assert.deepEqual(explain("Select-Object -First 5").details, ["手动添加的影响"]);
  assert.equal(explain("Measure-Object").summary, "Measure-Object 词典未定义");
  assert.equal(explain("Get-Member").summary, "查看输入数据的类型、包含的信息和可用操作");
});

test("0.7.0 adds twelve rules once and applies enhancements after accepting default updates", async (t) => {
  const directory = await fixture(t);
  const bundled = parseRuleMarkdown(await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8"), "built-in").slice(0, 187);
  const previous = bundled.slice(0, -12).map((rule) => rule.id === "rg" ? { ...rule, summary: "原有搜索" } : rule);
  const old = createRuleFiles(directory, previous);
  await old.load();
  const block = parseCompleteRuleMarkdown(await readFile(old.path, "utf8"));
  block.document.customRules.push({ id: "ps-compress-archive", shell: "powershell", command: "Compress-Archive", summary: "自定义压缩" });
  await writeFile(old.path, complete(block.document, "\r\n保留笔记。"));
  const files = createRuleFiles(directory, bundled);
  const updated = await files.load();
  assert.equal(updated.rules.length, 187);
  assert.equal(updated.updateAvailable, true);
  assert.match(explainCommand("rg -n hello src", "bash", updated.rules).summary, /^原有搜索/);
  assert.equal(explainCommand("Compress-Archive a a.zip", "pwsh", updated.rules).summary, "自定义压缩");
  const before = await readFile(files.path, "utf8");
  await files.load();
  assert.equal(await readFile(files.path, "utf8"), before);
  const accepted = await files.load(true);
  assert.equal(accepted.updateAvailable, false);
  assert.equal(await readFile(join(directory, accepted.backup), "utf8"), before);
  assert.match(explainCommand("rg -n hello src", "bash", accepted.rules).summary, /src.*hello.*行号/);
  assert.equal(explainCommand("Compress-Archive a a.zip", "pwsh", accepted.rules).summary, "自定义压缩");
  assert.ok((await readFile(files.path, "utf8")).endsWith("保留笔记。"));
});

test("a write error during creation allows retry", async (t) => {
  const directory = await fixture(t);
  await rmdir(directory);
  try {
    await assert.rejects(createRuleFiles(directory, [rule("base")]).load(), { code: "ENOENT" });
  } finally {
    await mkdir(directory);
  }
  const files = createRuleFiles(directory, [rule("base")]);
  assert.deepEqual((await files.load()).rules.map((entry) => entry.id), ["base"]);
});

test("1.0.0 accepting defaults preserves additions inside the default section and backs up notes", async (t) => {
  const directory = await fixture(t), files = createRuleFiles(directory, [rule("base")]);
  await files.load();
  const { document } = parseCompleteRuleMarkdown(await readFile(files.path, "utf8"));
  document.builtinRules.push(rule("user-added", "用户新增"));
  document.customRules.push(rule("base", "用户覆盖"));
  await writeFile(files.path, complete(document, "保留笔记。"));
  const before = await readFile(files.path, "utf8");
  const upgraded = createRuleFiles(directory, [rule("base", "新版默认")]);
  const result = await upgraded.load(true);
  assert.equal(result.rules.find((r) => r.id === "user-added").summary, "用户新增");
  assert.equal(result.rules.find((r) => r.id === "base").summary, "用户覆盖");
  assert.equal(result.migrated, 1);
  assert.equal(result.preservedCustom, 2);
  const saved = parseCompleteRuleMarkdown(await readFile(files.path, "utf8")).document;
  assert.ok(saved.customRules.some((r) => r.id === "user-added"));
  assert.deepEqual(saved.builtinRules.map((r) => r.id), ["base"]);
  assert.equal(await readFile(join(directory, result.backup), "utf8"), before);
  assert.ok((await readFile(files.path, "utf8")).endsWith("保留笔记。"));
});

test("invalid upgrades preserve the complete file and allow retry", async (t) => {
  const directory = await fixture(t);
  const files = createRuleFiles(directory, [rule("base")]);
  await files.load();
  const { document } = parseCompleteRuleMarkdown(await readFile(files.path, "utf8"));
  const big = complete(document, "x".repeat(255_400));
  await writeFile(files.path, big);
  const upgraded = createRuleFiles(directory, [rule("base"), rule("added", "x".repeat(240))]);
  await assert.rejects(upgraded.load(), /rules.md: 规则文件不能超过/);
  assert.equal(await readFile(files.path, "utf8"), big);
  await writeFile(files.path, complete(document));
  assert.equal((await upgraded.load()).updateAvailable, true);

  document.customRules = [rule("base"), rule("base")];
  const invalid = complete(document);
  await writeFile(files.path, invalid);
  await assert.rejects(upgraded.load(true), /rules.md:4（customRules 第 2 条）.*重复/);
  assert.equal(await readFile(files.path, "utf8"), invalid);
});

test("1.0.0 migration keeps custom collisions and removes retired official rules without reclassifying them", async (t) => {
  const directory = await fixture(t), old = createRuleFiles(directory, [rule("base"), rule("retired")]);
  await old.load();
  const { document } = parseCompleteRuleMarkdown(await readFile(old.path, "utf8"));
  document.builtinRules.push(rule("local", "默认区新增"));
  document.customRules.push(rule("local", "已有自定义优先"));
  await writeFile(old.path, complete(document));
  const updated = createRuleFiles(directory, [rule("base", "新版默认")]);
  const result = await updated.load(true);
  assert.deepEqual(result.conflicts, ["local"]);
  assert.equal(result.rules.find((r) => r.id === "local").summary, "已有自定义优先");
  assert.equal(result.rules.some((r) => r.id === "retired"), false);
  const again = await updated.load(true);
  assert.equal(again.migrated, 0);
  assert.equal(again.rules.filter((r) => r.id === "local").length, 1);
});
