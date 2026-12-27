import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { mkdtemp, readFile, readdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { explainCommand, parseRuleMarkdown } from "../app/src/core/explain.mjs";
import { ruleAction } from "../integrations/rule-actions.mjs";
import pkg from "../package.json" with { type: "json" };
import { createRuleFiles as openRuleFiles } from "../app/src/core/rule-files.mjs";

const createRuleFiles = (dir, rules, host = "hana", version = pkg.version) => openRuleFiles(dir, rules, host, version);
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

for (const [customSub, defaultSub, expected] of [
  ["", "", "personal"],
  ["inspect", "inspect", "personal"],
  ["inspect", "", "personal"],
  ["", "inspect", "default"],
]) {
  test(`upgrade matches mytool: custom=${customSub || "*"}, default=${defaultSub || "*"}`, async t => {
    const dir = await fixture(t);
    const makeRule = (id, subcommand, summary) => ({
      id, shell: "any", command: "mytool", ...(subcommand && { subcommand }), summary,
    });
    const personal = makeRule("personal", customSub, "个人解释");
    const added = makeRule("default", defaultSub, "默认解释");
    const before = createRuleFiles(dir, bundled, "hana", "1.6.0");
    await before.load();
    await writeFile(before.paths.custom, legacy([personal]));
    const command = customSub || defaultSub ? "mytool inspect" : "mytool";
    assert.deepEqual(explainCommand(command, "bash", (await before.load()).rules).ruleIds, [personal.id]);
    const after = createRuleFiles(dir, [...bundled, added]);
    const { rules } = await after.load();
    assert.deepEqual(rules.filter(r => r.command === "mytool").map(r => r.id).sort(), ["default", "personal"]);
    const result = explainCommand(command, "bash", rules);
    assert.deepEqual(result.ruleIds, [expected]);
    assert.equal(result.summary, expected === personal.id ? personal.summary : added.summary);
  });
}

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

test("Hana v2 concurrent migration, notes, deletion, only personal rules", async t => {
  const dir = await fixture(t);
  const path = join(dir, "rules.md");
  const previous = complete({ version: 2, builtinRules: [rule("base", "手改"), rule("mine"), rule("clash")],
    customRules: [rule("clash", "自定义优先")], processedBuiltinIds: ["base", "deleted", "retired"], acceptedDefaults: "0".repeat(64) }, "我的笔记。\r\n");
  await writeFile(path, previous);
  const open = () => createRuleFiles(dir, [rule("base"), rule("deleted"), rule("new")]);
  const pair = await Promise.all([open().load(), open().load()]);
  for (const loaded of pair) {
    assert.equal(loaded.ok, true, loaded.error);
    assert.deepEqual(loaded.rules.map(r => r.id), ["clash", "base", "deleted", "new"]);
    assert.equal(loaded.rules[0].summary, "自定义优先");
  }
  assert.match(await readFile(open().paths.custom, "utf8"), /我的笔记/);
  assert.equal(await readFile(path, "utf8"), previous);
});

test("Hana keeps rules.md authoritative after the old app imported user-rules.md", async t => {
  const dir = await fixture(t);
  const current = complete({ version: 2, builtinRules: [], customRules: [rule("mine", "当前解释")],
    processedBuiltinIds: [], acceptedDefaults: "0".repeat(64) }, "当前笔记");
  const older = legacy([rule("mine", "旧解释"), rule("removed")]);
  await writeFile(join(dir, "rules.md"), current);
  await writeFile(join(dir, "user-rules.md"), older);
  for (let startup = 0; startup < 2; startup++) {
    const files = createRuleFiles(dir, []);
    const loaded = await files.load();
    assert.equal(loaded.ok, true, loaded.error);
    assert.deepEqual(loaded.rules, [{ ...rule("mine", "当前解释"), source: "custom.md" }]);
    assert.match(await readFile(await files.openPath("custom"), "utf8"), /当前笔记/);
    assert.equal((await files.load()).ok, true);
  }
  assert.equal(await readFile(join(dir, "rules.md"), "utf8"), current);
  assert.equal(await readFile(join(dir, "user-rules.md"), "utf8"), older);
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

test("existing custom takes precedence over legacy sources", async t => {
  const dir = await fixture(t);
  const files = createRuleFiles(dir, bundled, "windows");
  await writeFile(join(dir, "rules.md"), "invalid");
  await writeFile(files.paths.custom, legacy([override]));
  assert.equal(git(await files.load()), override.summary);
  assert.equal(await readFile(files.paths.custom, "utf8"), legacy([override]));
});

test("PowerShell hand edits and deletions survive same-version reload", async t => {
  const dir = await fixture(t), files = createRuleFiles(dir, bundled);
  await files.load();
  const rules = bundled.filter(r => r.id !== "ps-measure-object").map(({ source, ...r }) => r);
  Object.assign(rules.find(r => r.id === "ps-select-object"), { summary: "手动编辑的选择", effects: ["手动添加的影响"] });
  await writeFile(files.paths.builtin, legacy(rules));
  const loaded = await createRuleFiles(dir, [...bundled, rule("new")]).load();
  assert.equal(loaded.rules.length, 222);
  const explain = command => explainCommand(command, "pwsh", loaded.rules);
  assert.equal(explain("Select-Object -First 5").summary, "手动编辑的选择，选取开头 5 个对象");
  assert.deepEqual(explain("Select-Object -First 5").details, ["手动添加的影响"]);
  assert.equal(explain("Measure-Object").summaryLines[0], "调用 Measure-Object，有 1 个步骤未能识别具体操作");
  assert.equal(explain("Get-Member").summaryLines[0], "查看输入数据的类型、包含的信息和可用操作");
});

test("only two backend paths can be opened and failures expose the exact editor path", async t => {
  const files = createRuleFiles(await fixture(t), bundled, "windows");
  await files.load();
  const expected = {
    builtin: await fs.realpath(files.paths.builtin),
    custom: await fs.realpath(files.paths.custom),
  };
  const calls = [];
  for (const kind of ["builtin", "custom"]) {
    const result = await ruleAction(files, kind, path => calls.push(path));
    assert.equal(result.path, expected[kind]);
  }
  assert.deepEqual(calls, [expected.builtin, expected.custom]);
  await assert.rejects(ruleAction(files, "other.md"), /未知/);
  const denied = await ruleAction(files, "custom", () => { throw new Error("宿主拒绝"); });
  assert.equal(denied.ok, false);
  assert.equal(denied.path, expected.custom);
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
    assert.equal((await files.load()).rules.length, 2);
    assert.doesNotMatch(await readFile(files.paths.builtin, "utf8"), /我的新笔记/);
    assert.equal(await readFile(files.paths.custom, "utf8"), legacy([override]));
  }
});
test("Windows recognizes an independent dual-section file and ignores the old default section", async t => {
  const dir = await fixture(t);
  const previous = complete({ version: 2, builtinRules: [], customRules: [override],
    processedBuiltinIds: ["git-status"], acceptedDefaults: "0".repeat(64) }, "保留的笔记");
  await writeFile(join(dir, "rules.md"), previous);
  const files = createRuleFiles(dir, bundled, "windows");
  assert.equal((await files.load()).rules.length, 223);
  assert.match(await readFile(files.paths.custom, "utf8"), /保留的笔记/);
  assert.equal(await readFile(join(dir, "rules.md"), "utf8"), previous);
});

test("concurrent delivery by version, no downgrade or rewrite, invalid custom retains snapshot", async t => {
  const dir = await fixture(t);
  const open = version => createRuleFiles(dir, bundled, "windows", version);
  const old = open("1.3.0"), { builtin, custom } = old.paths;
  await old.load();
  await writeFile(builtin, legacy([]));
  await writeFile(custom, legacy([override]));
  assert.equal(git(await old.load()), override.summary);
  await writeFile(custom, "");
  const before = await fs.stat(custom);
  const original = fs.writeFile;
  const writes = [];
  fs.writeFile = (file, ...args) => { writes.push(file); return original(file, ...args); };
  syncBuiltinESMExports();
  try {
    const results = await Promise.all(["1.4.0", "1.4.1", "1.4.0"].map(v => open(v).load()));
    for (const result of results) {
      assert.match(result.error, /custom.md/);
      assert.equal(git(result), override.summary);
    }
    assert.match(await readFile(builtin, "utf8"), /程序更新时会覆盖/);
    assert.equal((await fs.stat(custom)).mtimeMs, before.mtimeMs);
    assert.equal(await readFile(custom, "utf8"), "");
    assert.ok(!writes.some(file => file.startsWith(custom)));
    await original(custom, legacy([]));
    assert.equal((await open("1.4.1").load()).rules.length, 223);
    await original(builtin, legacy([]));
    await open("1.4.1").load();
    writes.length = 0;
    for (const v of ["1.4.1", "1.4.0", "1.3.0"]) assert.equal((await open(v).load()).rules.length, 0);
    assert.deepEqual(writes, []);
    assert.ok(!(await readdir(dir)).some(name => name.endsWith(".bak")));
    await assert.rejects(ruleAction(old, "replace"), /未知/);
  } finally { fs.writeFile = original; syncBuiltinESMExports(); }
});

test("Windows editor receives the resolved file even on launch failure", { skip: process.platform !== "win32" }, async t => {
  const files = createRuleFiles(await fixture(t), bundled);
  await files.load();
  const original = fs.realpath, access = fs.access;
  const real = join(await fixture(t), "中文 规则.md");
  await writeFile(real, legacy([]));
  fs.realpath = () => real;
  syncBuiltinESMExports();
  try {
    let opened;
    const result = await ruleAction(files, "custom", path => { opened = path; throw Error("denied"); });
    assert.equal(opened, real);
    assert.equal(result.path, real);
    assert.equal(result.ok, false);
    fs.access = async () => { throw Error("拒绝访问"); };
    syncBuiltinESMExports();
    opened = null;
    const denied = await ruleAction(files, "builtin", path => { opened = path; });
    assert.equal(denied.path, real);
    assert.match(denied.error, /拒绝访问/);
    assert.equal(opened, null);
    await unlink(real);
    const missing = await ruleAction(files, "builtin", path => { opened = path; });
    assert.equal(missing.ok, false);
    assert.equal(opened, null);
  } finally { fs.realpath = original; fs.access = access; syncBuiltinESMExports(); }
});

test("failed delivery retries, commits the marker last and resumes without rewriting", async t => {
  const dir = await fixture(t);
  const old = createRuleFiles(dir, [rule("base")], "windows", "1.3.0");
  await old.load();
  const marker = join(dir, "builtin.version");
  const { builtin, custom } = old.paths;
  const personal = await readFile(custom);
  const files = createRuleFiles(dir, [rule("base", "新版")]);
  const rename = fs.rename;
  let fail = builtin, attempts = 0;
  fs.rename = async (from, to) => {
    if (to === fail) {
      attempts++;
      throw Object.assign(Error("blocked"), { code: attempts === 1 ? "EBUSY" : "EIO" });
    }
    return rename(from, to);
  };
  syncBuiltinESMExports();
  try {
    assert.equal((await files.load()).rules[0].summary, "base");
    assert.equal(attempts, 2);
    assert.equal(await readFile(marker, "utf8"), "1.3.0");
    fail = marker;
    assert.match((await files.load()).error, /blocked/);
    assert.match(await readFile(builtin, "utf8"), /新版/);
    assert.equal(await readFile(marker, "utf8"), "1.3.0");
    fail = builtin;
    assert.equal((await files.load()).rules[0].summary, "新版");
    assert.equal(await readFile(marker, "utf8"), pkg.version);
    assert.deepEqual(await readFile(custom), personal);
    assert.ok(!(await readdir(dir)).some(file => /\.(bak|lock|tmp)$/.test(file)));
  } finally { fs.rename = rename; syncBuiltinESMExports(); }
});

test("missing custom does not block upgrading deleted or malformed defaults", async t => {
  for (const text of [null, "", "invalid"]) {
    const dir = await fixture(t);
    const old = createRuleFiles(dir, bundled, "windows", "1.3.0");
    await old.load();
    await unlink(old.paths.custom);
    if (text === null) await unlink(old.paths.builtin);
    else await writeFile(old.paths.builtin, text);
    const result = await createRuleFiles(dir, bundled).load();
    assert.match(result.error, /custom.md/);
    assert.match(await readFile(old.paths.builtin, "utf8"), /程序更新时会覆盖/);
    await assert.rejects(readFile(old.paths.custom), { code: "ENOENT" });
  }
});

test("U01 migration keeps compact legacy document across restarts",async t=>{
  const dir=await fixture(t);
  const text=legacy(Array.from({length:2400},(_,i)=>({id:"id"+i,command:"tool"+i,shell:"any",summary:"说明"})));
  await writeFile(join(dir,"rules.md"),text);
  for(let i=0;i<2;i++){
    const loaded=await createRuleFiles(dir,bundled,"dsh").load();
    assert.equal(loaded.customCount,2400);
    assert.equal(loaded.rules.length,2623);
    assert.equal(await readFile(loaded.paths.custom,"utf8"),text);
    assert.equal(await readFile(join(dir,"rules.md"),"utf8"),text);
  }
});
test("U06 A06 corrupt snapshot and byte limits",async t=>{
  const dir=await fixture(t);
  const open=()=>createRuleFiles(dir,bundled);
  const {paths}=await open().load();
  await writeFile(paths.custom,"invalid");
  await writeFile(join(dir,"rules-state.json"),'{"rules":{}}');
  assert.deepEqual((await open().load()).rules,[]);
  const good=legacy([override]);
  const full=good+" ".repeat(262144-Buffer.byteLength(good));
  await writeFile(paths.custom,full);
  assert.equal((await open().load()).customCount,1);
  await writeFile(paths.custom,full+"x");
  const result=await open().load();
  assert.equal(result.ok,false);
  assert.equal(result.customCount,1);
});

for (const [method,target] of [
  ["link","rules-state.json"], ["link","custom.md"], ["link","builtin.md"],
  ["link","builtin.version"], ["rename","rules-state.json"],
]) test("U08 restart after interrupted " + method + " " + target, async t => {
  const dir = await fixture(t);
  const source = legacy([override]);
  await writeFile(join(dir,"rules.md"),source);
  const original = fs[method];
  let blocked = 0;
  fs[method] = async (from,to) => {
    if (to !== join(dir,target)) return original(from,to);
    blocked++;
    throw new Error("interrupted");
  };
  syncBuiltinESMExports();
  try {
    assert.match((await createRuleFiles(dir,bundled).load()).error,/interrupted/);
    assert.ok(blocked);
  } finally {
    fs[method] = original;
    syncBuiltinESMExports();
  }
  const recovered = await createRuleFiles(dir,bundled).load();
  assert.equal(git(recovered),"我的改动");
  assert.equal(await readFile(join(dir,"rules.md"),"utf8"),source);
  assert.match(await readFile(join(dir,"custom.md"),"utf8"),/保留旧笔记/);
  assert.ok(!(await readdir(dir)).some(name=>name.endsWith(".tmp")));
});

test("U01 DSH retains bundled rules on repeated creation failure",async t=>{
  const dir = await fixture(t);
  await writeFile(join(dir,"rules.md"),legacy([override]));
  const original = fs.link;
  fs.link = async (from,to)=>{
    if (to === join(dir,"custom.md")) throw new Error(to + " interrupted");
    return original(from,to);
  };
  syncBuiltinESMExports();
  try {
    for (let i=0;i<2;i++) {
      const r = await createRuleFiles(dir,bundled,"dsh").load();
      assert.equal(r.rules.length,223);
      assert.equal(r.hasSnapshot,false);
      assert.match(r.error,/custom.md.*个人项未启用/);
    }
  } finally {
    fs.link = original;
    syncBuiltinESMExports();
  }
  assert.equal(git(await createRuleFiles(dir,bundled,"dsh").load()),"我的改动");
});

test("A06 rejects corrupt initializing payload before creating custom.md", async t=>{
  for (const custom of ["bad",{},legacy([])+"x".repeat(262145)]) {
    const dir = await fixture(t);
    await writeFile(join(dir,"rules-state.json"),JSON.stringify({initializing:true,custom}));
    const r = await createRuleFiles(dir,bundled,"dsh").load();
    await assert.rejects(readFile(r.paths.custom),{code:"ENOENT"});
    assert.equal(r.rules.length,223);
    assert.match(r.error,/个人项未启用/);
  }
});

test("A06 growth across UTF-8 byte limit retains valid cached pair", async t=>{
  const dir = await fixture(t);
  const loader = createRuleFiles(dir,bundled);
  const {paths} = await loader.load();
  const doc = legacy([override]);
  const full = doc+" ".repeat(262141-Buffer.byteLength(doc))+"字";
  await writeFile(paths.custom,full);
  assert.equal(git(await loader.load()),"我的改动");
  const original = fs.open;
  fs.open = async (...args)=>{
    const handle = await original(...args);
    if (args[0] === paths.custom) {
      const read = handle.read.bind(handle);
      handle.read = async (buffer,offset,length)=>{
        if (offset) return read(buffer,offset,length);
        const first = await read(buffer,offset,262143);
        await fs.appendFile(paths.custom,"x");
        return first;
      };
    }
    return handle;
  };
  syncBuiltinESMExports();
  try {
    const r = await loader.load();
    assert.match(r.error,/custom.md.*262,144/);
    assert.equal(git(r),"我的改动");
  } finally {
    fs.open = original;
    syncBuiltinESMExports();
  }
});
