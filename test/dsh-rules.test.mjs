import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Script } from "node:vm";
import { explainCommand } from "../app/src/core/explain.mjs";
import { createDshRuleLoader } from "../integrations/dsh/rules.mjs";

const markdown = (rules) => '```json\n' + JSON.stringify({ version: 1, rules }) + '\n```\n';
const override = { id: "git-status", shell: "any", command: "git", subcommand: "status", summary: "查看项目当前改动" };

async function fixture(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "command-lens-dsh-rules-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { dir, load: createDshRuleLoader(dir) };
}

test("DSH creates an empty custom file outside the plugin and keeps profiles separate", async (t) => {
  const { dir, load } = await fixture(t);
  const initial = await load();
  assert.equal(initial.ok, true);
  assert.equal(initial.customCount, 0);
  assert.equal(initial.path, path.join(dir, "command-lens", "custom.md"));
  assert.ok(initial.rules.length > 200);
  const original = await readFile(initial.path, "utf8");
  const example = JSON.parse(original.match(/~~~text\n([\s\S]*?)\n~~~/)[1]);
  assert.ok(!initial.rules.some(rule => rule.id === example.id));
  const enabled = original.replace('"rules": []', `"rules": [${JSON.stringify(example)}]`);
  await writeFile(initial.path, enabled);
  const withExample = await load();
  assert.equal(withExample.ok, true, withExample.error);
  assert.equal(withExample.customCount, 1);
  assert.equal(explainCommand("mytool inspect", "bash", withExample.rules).summary, example.summary);
  await writeFile(initial.path, original);
  await load();
  assert.equal(await readFile(initial.path, "utf8"), original);
  const second = await createDshRuleLoader(path.join(dir, "another-profile"))();
  assert.notEqual(second.path, initial.path);
});

test("DSH reload adds and overrides rules, survives a new loader and restores deleted overrides", async (t) => {
  const { dir, load } = await fixture(t);
  const initial = await load();
  const custom = { id: "user-project-check", shell: "any", command: "project-check", summary: "运行项目自定义检查" };
  const text = "用户笔记\n\n" + markdown([custom, override]);
  await writeFile(initial.path, text);
  const loaded = await load();
  assert.equal(loaded.ok, true);
  assert.equal(loaded.customCount, 2);
  assert.equal(loaded.rules.length, initial.rules.length + 1);
  assert.equal(explainCommand("project-check", "pwsh", loaded.rules).summary, custom.summary);
  assert.equal(explainCommand("git status", "bash", loaded.rules).summary, override.summary);
  const restarted = await createDshRuleLoader(dir)();
  assert.equal(restarted.customCount, 2);
  const supplemented = await readFile(initial.path, "utf8");
  assert.ok(supplemented.startsWith(text), "keep existing rules and notes byte for byte");
  assert.equal(supplemented, text);
  await load();
  assert.equal(await readFile(initial.path, "utf8"), supplemented);
  await writeFile(initial.path, markdown([]));
  const restored = await load();
  assert.equal(restored.customCount, 0);
  assert.equal(explainCommand("git status", "bash", restored.rules).summary, explainCommand("git status", "bash", initial.rules).summary);
});

test("DSH invalid reloads preserve valid rules and report the file, then recover after correction", async (t) => {
  const { dir, load } = await fixture(t);
  const initial = await load();
  await writeFile(initial.path, markdown([override]));
  const valid = await load();
  for (const invalid of ['```json\n{broken}\n```\n', markdown([override, override]), markdown([{ ...override, summary: "" }]), "x".repeat(256 * 1024 + 1)]) {
    await writeFile(initial.path, invalid);
    const failed = await load();
    assert.equal(failed.ok, false);
    assert.equal(failed.rules, valid.rules);
    assert.equal(failed.customCount, 1);
    assert.ok(failed.error.includes(initial.path));
    assert.equal(await readFile(initial.path, "utf8"), invalid);
  }
  const restarted = await createDshRuleLoader(dir)();
  assert.equal(restarted.ok, false);
  assert.deepEqual(restarted.rules, valid.rules);
  await writeFile(initial.path, markdown([]));
  assert.equal((await load()).ok, true);
});

test("DSH rule examples in its README produce their documented explanations", async (t) => {
  const { load } = await fixture(t);
  const initial = await load();
  const readme = await readFile(new URL("../integrations/dsh/README.md", import.meta.url), "utf8");
  await writeFile(initial.path, readme);
  const result = await load();
  assert.equal(result.ok, true);
  assert.equal(explainCommand("project-check", "pwsh", result.rules).summary, "运行项目自定义检查");
  assert.equal(explainCommand("git status", "bash", result.rules).summary, "查看项目当前改动");
});

test("DSH opens only the current profile rules with the native text-file API", async (t) => {
  const { dir } = await fixture(t);
  const signal = new AbortController().signal;
  const calls = [], methods = [];
  let fail = false;
  const source = (await readFile(new URL("../integrations/dsh/rules-service.mjs", import.meta.url), "utf8"))
    .replace(/^import .*;\r?\n/gm, "").replace("export class ", "class ");
  const Service = new Script(source + "\nDshRulesService;").runInNewContext({
    TypertRemoteService: class { constructor(ctx) { this.ctx = ctx; } },
    Remote: (method, context) => methods.push(context.name), path, createDshRuleLoader, AbortController,
    openNativeTextFile: async (...args) => { if (fail) throw new Error("cannot open editor"); calls.push(args); },
  });
  const service = new Service({ profileContext: { dir }, invocation: { signal } });
  const loaded = await service.rules();
  assert.deepEqual(methods, ["rules", "openBuiltin", "openCustom", "programUpdate"]);
  await service.openCustom();
  assert.equal(calls[0][0], loaded.path);
  assert.equal(calls[0][1], signal);
  await service.openBuiltin();
  assert.equal(calls[1][0], loaded.paths.builtin);
  await assert.rejects(service.openFile("../file"), /类型/);
  fail = true;
  await assert.rejects(service.openCustom(), /cannot open editor/);
});

test("DSH migrates only its own profile rules and keeps the original intact", async t => {
  const { dir, load } = await fixture(t);
  const old = path.join(dir, "command-lens", "rules.md");
  await mkdir(path.dirname(old));
  const text = "我的标记\n" + markdown([override]);
  await writeFile(old, text);
  const result = await load();
  assert.equal(result.customCount, 1);
  assert.equal(await readFile(old, "utf8"), text);
  assert.match(await readFile(result.paths.custom, "utf8"), /我的标记/);
  await writeFile(result.paths.builtin, markdown([]));
  assert.equal((await createDshRuleLoader(dir)()).rules.length, 1);
  assert.equal((await createDshRuleLoader(path.join(dir, "web"))()).rules.length, 223);
});

test("U01 DSH cold starts with a pre-existing invalid custom file",async t=>{
  const {dir}=await fixture(t);
  const folder=path.join(dir,"command-lens");
  await mkdir(folder);
  const custom=path.join(folder,"custom.md");
  await writeFile(custom,"broken");
  for (let i=0;i<2;i++) {
    const r=await createDshRuleLoader(dir)();
    assert.equal(r.ok,false);
    assert.equal(r.rules.length,223);
    assert.match(r.error,/个人项未启用/);
    assert.equal(await readFile(custom,"utf8"),"broken");
  }
  await writeFile(custom,markdown([override]));
  assert.equal((await createDshRuleLoader(dir)()).customCount,1);
});
