import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { mkdtemp, readFile, readdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { explainCommand, parseRuleMarkdown } from "../app/src/core/explain.mjs";
import { ruleAction } from "../integrations/rule-actions.mjs";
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

const bundled = parseRuleMarkdown(await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8"), "built-in");
const override = { id: "git-status", shell: "any", command: "git", subcommand: "status", summary: "我的改动" };
const git = (result) => explainCommand("git status", "bash", result.rules).summary;

test("two editable files, inactive example, whole overrides, deletion, empty files and restart", async t => {
  const dir = await fixture(t);
  const files = createRuleFiles(dir, bundled);
  const { builtin, custom } = files.paths;
  assert.equal((await files.load()).rules.length, 223);
  const template = await readFile(custom, "utf8");
  const example = JSON.parse(template.match(/~~~text\n([\s\S]*?)\n~~~/)[1]);
  assert.equal(parseRuleMarkdown(template).length, 0);
  await writeFile(custom, legacy([example]));
  assert.equal(explainCommand("mytool inspect", "pwsh", (await files.load()).rules).summary, example.summary);
  await writeFile(custom, legacy([override]));
  const active = await files.load();
  assert.equal(active.rules.length, 223);
  assert.equal(git(active), override.summary);
  assert.deepEqual(active.rules[0], { ...override, source: "custom.md" });
  await writeFile(builtin, legacy([{ ...override, summary: "改写默认" }]));
  await writeFile(custom, legacy([]));
  assert.equal(git(await files.load()), "改写默认");
  await writeFile(custom, legacy([override]));
  await writeFile(builtin, legacy([]));
  assert.equal((await files.load()).rules.length, 1);
  await writeFile(custom, legacy([]));
  assert.equal((await files.load()).rules.length, 0);
  await unlink(builtin);
  const next = createRuleFiles(dir, [...bundled, rule("new")]);
  assert.deepEqual((await next.load()).rules, []);
  await assert.rejects(readFile(builtin), { code: "ENOENT" });
  assert.equal(await next.openPath("builtin"), builtin);
  assert.deepEqual(parseRuleMarkdown(await readFile(builtin, "utf8")), []);
  await assert.rejects(next.openPath("../other"), /类型/);
  await unlink(custom);
  assert.match((await next.load()).error, /custom.md/);
  await assert.rejects(next.openPath("custom"), /custom.md/);
  await assert.rejects(readFile(custom), { code: "ENOENT" });
});

test("failed reload and restart retain the last valid pair until both files are repaired", async t => {
  const dir = await fixture(t);
  const files = createRuleFiles(dir, bundled);
  const { builtin, custom } = files.paths;
  await files.load();
  await writeFile(custom, legacy([override]));
  await files.load();
  await writeFile(builtin, legacy([]));
  for (const invalid of ["", "broken", legacy([override, override]), legacy([{ ...override, summary: "" }]), "x".repeat(262145)]) {
    await writeFile(custom, invalid);
    const failed = await createRuleFiles(dir, bundled).load();
    assert.equal(failed.ok, false);
    assert.match(failed.error, /custom.md/);
    assert.equal(failed.rules.length, 223);
    assert.equal(git(failed), override.summary);
    assert.equal(await readFile(custom, "utf8"), invalid);
  }
  await writeFile(custom, legacy([]));
  assert.equal((await files.load()).rules.length, 0);
});

test("upgrade retries a transient state-file lock without changing migrated rules", async t => {
  const dir = await fixture(t);
  await writeFile(join(dir, "user-rules.md"), legacy([override]));
  const original = fs.rename;
  let blocked = 0;
  fs.rename = async (from, to) => {
    if (to === join(dir, "rules-state.json") && blocked++ === 0)
      throw Object.assign(new Error("state busy"), { code: "EPERM" });
    return original(from, to);
  };
  syncBuiltinESMExports();
  try {
    const result = await createRuleFiles(dir, bundled).load();
    assert.ok(result.ok, result.error);
    assert.equal(git(result), "我的改动");
    assert.equal(blocked, 2);
  } finally {
    fs.rename = original;
    syncBuiltinESMExports();
  }
});

test("Hana v2 concurrent migration, notes, deletion, update state and conflicts", async t => {
  const dir = await fixture(t);
  const path = join(dir, "rules.md");
  const previous = complete({ version: 2, builtinRules: [rule("base", "手改"), rule("mine"), rule("clash")],
    customRules: [rule("clash", "自定义优先")], processedBuiltinIds: ["base", "deleted", "retired"], acceptedDefaults: "0".repeat(64) }, "我的笔记。\r\n");
  await writeFile(path, previous);
  const open = () => createRuleFiles(dir, [rule("base"), rule("deleted"), rule("new")]);
  const pair = await Promise.all([open().load(), open().load()]);
  for (const loaded of pair) {
    assert.equal(loaded.ok, true, loaded.error);
    assert.equal(loaded.updateAvailable, true);
    assert.equal(loaded.rules.length, 3);
    assert.equal(loaded.rules.find(r => r.id === "base").edited, true);
  }
  const files = open();
  const { builtin, custom } = files.paths;
  const before = await readFile(builtin, "utf8");
  assert.match(await readFile(custom, "utf8"), /我的笔记/);
  const updated = await files.load(true);
  assert.equal(updated.ok, true, updated.error);
  assert.equal(updated.updateAvailable, false);
  assert.deepEqual(updated.conflicts, ["clash"]);
  assert.equal(updated.migrated, 1);
  assert.equal(updated.preservedCustom, 2);
  assert.equal(await readFile(updated.backup, "utf8"), before);
  assert.equal(updated.rules.find(r => r.id === "clash").summary, "自定义优先");
  assert.match(await readFile(custom, "utf8"), /我的笔记/);
  assert.equal(await readFile(path, "utf8"), previous);
  assert.equal((await open().load()).updateAvailable, false);
  await writeFile(builtin, before);
  assert.equal((await open().load()).rules.length, 3);
});

test("legacy user-rules waits for repair, retains source and ignores later legacy changes", async t => {
  const dir = await fixture(t), path = join(dir, "user-rules.md");
  const files = createRuleFiles(dir, bundled);
  await writeFile(path, "invalid");
  const failure = await files.load();
  assert.equal(failure.ok, false);
  assert.equal(failure.rules.length, 0);
  assert.ok(failure.error.includes(path));
  await assert.rejects(readFile(files.paths.builtin), { code: "ENOENT" });
  await writeFile(path, legacy([override]));
  assert.equal(git(await files.load()), override.summary);
  assert.equal(await readFile(path, "utf8"), legacy([override]));
  await writeFile(path, "broken");
  assert.equal(git(await files.load()), override.summary);
});

test("Windows imports an exact backup and validates independent rules before enabling", async t => {
  const dir = await fixture(t);
  const files = createRuleFiles(dir, bundled, "windows");
  await writeFile(join(dir, "legacy-builtin.bak"), legacy([override]));
  await writeFile(join(dir, "rules.md"), legacy([rule("personal")]));
  await writeFile(files.paths.custom, legacy([rule("other")]));
  assert.match((await files.load()).error, /custom.md/);
  assert.equal(await readFile(files.paths.custom, "utf8"), legacy([rule("other")]));
  await unlink(files.paths.custom);
  const migrated = await files.load();
  assert.equal(migrated.rules.length, 2);
  assert.equal(git(migrated), override.summary);
  assert.equal(await readFile(files.paths.builtin, "utf8"), legacy([override]));
  await writeFile(files.paths.builtin, legacy([]));
  assert.equal((await files.load()).rules.length, 1);
});

test("PowerShell hand edits and deletions survive reloading and upgrading", async t => {
  const dir = await fixture(t), files = createRuleFiles(dir, bundled);
  await files.load();
  const rules = bundled.filter(r => r.id !== "ps-measure-object").map(({ source, ...r }) => r);
  Object.assign(rules.find(r => r.id === "ps-select-object"), { summary: "手动编辑的选择", effects: ["手动添加的影响"] });
  await writeFile(files.paths.builtin, legacy(rules));
  const loaded = await createRuleFiles(dir, [...bundled, rule("new")]).load();
  assert.equal(loaded.rules.length, 222);
  assert.equal(loaded.updateAvailable, true);
  const explain = command => explainCommand(command, "pwsh", loaded.rules);
  assert.equal(explain("Select-Object -First 5").summary, "手动编辑的选择，选取开头 5 个对象");
  assert.deepEqual(explain("Select-Object -First 5").details, ["手动添加的影响"]);
  assert.equal(explain("Measure-Object").summaryLines[0], "Measure-Object 词典未定义");
  assert.equal(explain("Get-Member").summaryLines[0], "查看输入数据的类型、包含的信息和可用操作");
});

test("only two backend paths can be opened and failures expose the exact editor path", async t => {
  const files = createRuleFiles(await fixture(t), bundled, "windows");
  await files.load();
  const calls = [];
  for (const kind of ["builtin", "custom"]) {
    const result = await ruleAction(files, kind, path => calls.push(path));
    assert.equal(result.path, files.paths[kind]);
  }
  assert.deepEqual(calls, [files.paths.builtin, files.paths.custom]);
  await assert.rejects(ruleAction(files, "other.md"), /未知/);
  const denied = await ruleAction(files, "custom", () => { throw new Error("宿主拒绝"); });
  assert.equal(denied.ok, false);
  assert.equal(denied.path, files.paths.custom);
  assert.match(denied.error, /宿主拒绝/);
});

test("resuming interrupted creation never overwrites an edited target or imports twice", async t => {
  const dir = await fixture(t);
  const files = createRuleFiles(dir, [rule("base")]);
  const note = "我的新笔记";
  await writeFile(join(dir, "rules-state.json"), JSON.stringify({ initializing: true,
    acceptedDefaults: "0".repeat(64), processedBuiltinIds: ["base"], builtin: legacy([rule("base")]), custom: legacy([override]) }));
  await writeFile(files.paths.builtin, legacy([]) + note);
  for (let i = 0; i < 2; i++) {
    assert.equal((await files.load()).rules.length, 1);
    assert.equal(await readFile(files.paths.builtin, "utf8"), legacy([]) + note);
    assert.equal(await readFile(files.paths.custom, "utf8"), legacy([override]));
  }
});

test("an invalid or oversized update leaves edited defaults and custom notes untouched", async t => {
  const dir = await fixture(t);
  const first = createRuleFiles(dir, [rule("base")]);
  await first.load();
  const previous = legacy([rule("base"), rule("personal")]);
  await writeFile(first.paths.builtin, previous);
  const personal = legacy([]) + "x".repeat(262000);
  await writeFile(first.paths.custom, personal);
  const files = createRuleFiles(dir, [rule("base", "新版")]);
  const result = await files.load(true);
  assert.equal(result.ok, false);
  assert.match(result.error, /custom.md/);
  assert.equal(await readFile(first.paths.builtin, "utf8"), previous);
  assert.equal(await readFile(first.paths.custom, "utf8"), personal);
  await writeFile(first.paths.custom, legacy([]));
  assert.equal((await files.load(true)).migrated, 1);
});

test("previously accepted retired IDs are not imported as private additions", async t => {
  const dir = await fixture(t);
  await createRuleFiles(dir, [rule("base"), rule("retired")]).load();
  const files = createRuleFiles(dir, [rule("base"), rule("introduced")]);
  const before = await files.load();
  assert.equal(before.updateAvailable, true);
  assert.deepEqual(before.rules.map(rule => rule.id), ["base", "retired"]);
  const result = await files.load(true);
  assert.equal(result.migrated, 0);
  assert.deepEqual(result.rules.map(rule => rule.id), ["base", "introduced"]);
});

test("a failed backup or simultaneous edit prevents default replacement", async t => {
  const dir = await fixture(t);
  const first = createRuleFiles(dir, [rule("base")]);
  await first.load();
  const files = createRuleFiles(dir, [rule("base", "新版")]);
  const previous = await readFile(files.paths.builtin, "utf8");
  const link = fs.link;
  let denyBackup = true;
  const changed = legacy([override]);
  const stub = t.mock.method(fs, "link", async (temporary, file) => {
    if (file.endsWith(".bak")) {
      if (denyBackup) throw new Error("备份失败");
      await writeFile(files.paths.custom, changed);
    }
    return link(temporary, file);
  });
  syncBuiltinESMExports();
  try {
    assert.match((await files.load(true)).error, /备份失败/);
    assert.equal(await readFile(files.paths.builtin, "utf8"), previous);
    denyBackup = false;
    assert.match((await files.load(true)).error, /已更改/);
    assert.equal(await readFile(files.paths.builtin, "utf8"), previous);
    assert.equal(await readFile(files.paths.custom, "utf8"), changed);
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal((await files.load(true)).ok, true);
});

test("Windows recognizes an independent dual-section file and keeps its own deleted IDs", async t => {
  const dir = await fixture(t);
  const previous = complete({ version: 2, builtinRules: [], customRules: [override],
    processedBuiltinIds: ["git-status"], acceptedDefaults: "0".repeat(64) }, "保留的笔记");
  await writeFile(join(dir, "rules.md"), previous);
  const files = createRuleFiles(dir, bundled, "windows");
  assert.equal((await files.load()).rules.length, 1);
  assert.match(await readFile(files.paths.custom, "utf8"), /保留的笔记/);
  assert.equal(await readFile(join(dir, "rules.md"), "utf8"), previous);
});
