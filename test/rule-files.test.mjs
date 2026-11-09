import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parseCompleteRuleMarkdown } from "../app/src/core/explain.mjs";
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
  assert.deepEqual(replacement.customRules, document.customRules);
  assert.ok(replacedText.endsWith(notes));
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
