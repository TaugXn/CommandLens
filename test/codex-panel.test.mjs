import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";

// Intercept only the editor launch, leaving the server and filesystem paths intact.
const editorProbe = "data:text/javascript," + encodeURIComponent(`
  import child from "node:child_process";
  import { EventEmitter } from "node:events";
  import { syncBuiltinESMExports } from "node:module";
  import { appendFileSync } from "node:fs";
  import { join } from "node:path";
  child.spawn = (program, args) => {
    appendFileSync(join(process.env.COMMANDLENS_DATA_DIR, "editor.log"), JSON.stringify([program, args]) + "\\n");
    const proc = new EventEmitter();
    proc.unref = () => {};
    queueMicrotask(() => proc.emit("spawn"));
    return proc;
  };
  syncBuiltinESMExports();
`);
const probe = process.platform === "win32" ? ["--import", editorProbe] : [];
const script = (name) => fileURLToPath(new URL(`../integrations/${name}`, import.meta.url));

test("native MCP panel has a read-only thread entry and keeps selected records out of tool content", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "command-lens-mcp-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const env = { ...process.env, COMMANDLENS_DATA_DIR: dir, CODEX_HOME: path.join(dir, "codex-home") };
  const run = (name, args, input) => execFileSync(process.execPath, [...probe, script(name), ...args], { env, input, encoding: "utf8" });
  const capture = (session, command, phase, response) => run("hooks/capture.mjs", ["codex"], JSON.stringify({
    session_id: session, cwd: "fixture project", tool_use_id: "same", hook_event_name: phase,
    tool_name: "exec_command", tool_input: { command, shell: "pwsh" }, tool_response: response,
  }));
  const read = (sessionId) => ["tools/call", { name: "read_panel", arguments: sessionId ? { sessionId } : {} }];
  const startMcp = (...requests) => run("codex-mcp.mjs", [], requests.map(([method, params], id) =>
    JSON.stringify({ jsonrpc: "2.0", id, method, params })).join("\n") + "\n")
    .trim().split("\n").map((line) => JSON.parse(line).result);

  capture("fixture-first", "Copy-Item source.txt target.txt", "PreToolUse");
  capture("fixture-second", "Get-Location", "PostToolUse", { exit_code: 0, output: "second output" });
  const [initialized, catalog, resources] = startMcp(["initialize", { protocolVersion: "2025-06-18" }],
    ["tools/list"], ["resources/list"]);
  assert.equal(initialized.protocolVersion, "2025-06-18");
  const entry = catalog.tools.find((tool) => tool._meta["openai/ui"]?.entrypoints?.some(({ type }) => type === "thread"));
  const uri = entry._meta.ui.resourceUri;
  assert.equal(resources.resources[0].uri, uri);
  for (const tool of catalog.tools) {
    assert.deepEqual(tool._meta.ui.visibility, ["app"]);
    assert.equal(tool.annotations.readOnlyHint, !["panel_rules", "install_update"].includes(tool.name));
  }
  const [open, page, unselected, first, second] = startMcp(
    ["tools/call", { name: entry.name, arguments: {} }], ["resources/read", { uri }],
    read(), read("fixture-first"), read("fixture-second"));
  const [html] = page.contents;
  assert.equal(html.mimeType, "text/html;profile=mcp-app");
  assert.match(html.text, /id="session"/);
  for (const name of ["titleParts", "explanationContent", "fitCommandTitle"]) {
    assert.ok(html.text.includes("function " + name + "("), name);
  }
  assert.deepEqual(catalog.tools.map((tool) => tool.name), ["open_panel", "read_panel", "check_update", "install_update", "panel_rules"]);
  assert.match(html.text, /打开默认规则文件.*\r?\n.*打开自定义规则文件/);
  assert.doesNotMatch(html.text, /fixture project|second output|<script[^>]+src=/);
  new Script(html.text.match(/<script>([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(open._meta, undefined);
  assert.deepEqual(unselected._meta.sessions.map(({ id }) => id).sort(), ["fixture-first", "fixture-second"]);
  assert.deepEqual(unselected._meta.records, []);
  assert.deepEqual(first.content, []);
  assert.deepEqual(second.content, []);
  assert.deepEqual(first._meta.records.map(({ command, status, details }) => ({ command, status, details })), [{
    command: "Copy-Item source.txt target.txt", status: "已提交", details: ["创建目标副本到「target.txt」，同名项可能被覆盖"],
  }]);
  assert.deepEqual(second._meta.records.map(({ command, output, details }) => ({ command, output, details })), [{
    command: "Get-Location", output: "second output", details: [],
  }]);

  const action = args => ["tools/call", { name: "panel_rules", arguments: args }];
  assert.equal(startMcp(action({ action: "replace" }))[0], undefined);
  assert.equal(startMcp(action({ action: "custom", path: "other.md" }))[0], undefined);
  for (const [name, args] of [["check_update", { action: "install", version: "1.4.0" }],
    ["install_update", { action: "check" }], ["install_update", { action: "install", version: "1.4.0", url: "x" }]]) {
    assert.equal(startMcp(["tools/call", { name, arguments: args }])[0], undefined);
  }
  if (probe.length) {
    for (const kind of ["builtin", "custom"]) {
      const expected = await realpath(unselected._meta.rules.paths[kind]);
      assert.deepEqual(startMcp(action({ action: kind }))[0]._meta, { ok: true, path: expected });
      const last = (await readFile(path.join(dir, "editor.log"), "utf8")).trim().split("\n").at(-1);
      assert.deepEqual(JSON.parse(last), [path.join(process.env.SystemRoot, "System32", "notepad.exe"), [expected]]);
    }
  }
  const custom = unselected._meta.rules.paths.custom;
  assert.equal(custom, path.join(dir, "rules", "custom.md"));
  await writeFile(custom, markdown([{ id: "ps-get-location", shell: "powershell", command: "Get-Location", summary: "所在位置" }]));
  const [loaded, changed] = startMcp(action({ action: "reload" }), read("fixture-second"));
  assert.equal(loaded._meta.ok, true);
  assert.equal(changed._meta.records[0].summary, "所在位置");
  assert.equal(changed._meta.records[0].output, "second output");
  await writeFile(custom, "broken");
  const [invalid, retained] = startMcp(action({ action: "reload" }), read("fixture-second"));
  assert.match(invalid._meta.error, /custom.md/);
  assert.equal(retained._meta.records[0].summary, "所在位置");
  await writeFile(path.join(dir,"rules","rules-state.json"),'{"rules":{},"customCount":0}');
  const [degraded] = startMcp(read("fixture-second"));
  assert.match(degraded._meta.rules.error,/暂无有效规则/);
  const original = degraded._meta.records[0];
  assert.deepEqual([original.command,original.output,original.status],["Get-Location","second output",second._meta.records[0].status]);
  await writeFile(custom,markdown([]));
  const [repaired] = startMcp(action({action:"reload"}));
  assert.equal(repaired._meta.ok,true);

  run("install.mjs", ["clear", "codex", "--session", "fixture-first"]);
  run("install.mjs", ["clear", "codex", "--session", "fixture-first"]);
  capture("fixture-first", "Copy-Item source.txt target.txt", "PostToolUse", { exit_code: 0, output: "late output" });
  const [cleared, remaining] = startMcp(read("fixture-first"), read("fixture-second"));
  assert.deepEqual(cleared._meta.sessions.map(({ id }) => id), ["fixture-second"]);
  assert.deepEqual(cleared._meta.records, []);
  assert.equal(remaining._meta.records[0].output, "second output");
});

test("the shared Codex link survives a restart and keeps chats separate", { timeout: 15_000 }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "command-lens-panel-"));
  const env = { ...process.env, COMMANDLENS_DATA_DIR: dir, CODEX_HOME: path.join(dir, "codex-home") };
  const config = path.join(dir, "codex-panel.json");
  const reservation = createServer();
  let service;
  async function stop() {
    if (service && service.exitCode === null && service.signalCode === null) {
      const exited = once(service, "exit");
      service.kill();
      await exited;
    }
  }
  try {
    reservation.listen(0, "127.0.0.1");
    await once(reservation, "listening");
    const { port } = reservation.address();
    reservation.close();
    await once(reservation, "close");
    const token = randomBytes(24).toString("hex");
    const address = `http://127.0.0.1:${port}/${token}/`;
    await writeFile(config, JSON.stringify({ port, token }));
    for (const [session, command, cwd] of [
      ["test-first", "git status", "<first project>"],
      ["test-second", "git diff", "other project"],
    ]) {
      execFileSync(process.execPath, [script("hooks/capture.mjs"), "codex"], {
        env, input: JSON.stringify({
          session_id: session, cwd, tool_use_id: "same", hook_event_name: "PostToolUse",
          tool_name: "Bash", tool_input: { command, shell: "bash" }, tool_response: { exit_code: 0, output: cwd },
        }),
      });
    }

    for (let launch = 0; launch < 2; launch++) {
      service = spawn(process.execPath, [...probe, script("panel.mjs"), "codex", "--serve", config], { windowsHide: true, env });
      let ready;
      for (let attempt = 0; attempt < 40 && !ready; attempt++) {
        ready = await fetch(`${address}health`, { signal: AbortSignal.timeout(300) }).catch(() => null);
        if (!ready) await setTimeout(50);
      }
      assert.equal(ready?.status, 204);
      const home = await (await fetch(address)).text();
      assert.match(home, /\?session=test-first/);
      assert.match(home, /\?session=test-second/);
      const logs = path.join(env.CODEX_HOME,"sessions");
      await mkdir(logs,{recursive:true});
      const broken = path.join(logs,"rollout-private.jsonl");
      await writeFile(broken,'{"private-data":oops}\n');
      const partial = await (await fetch(address)).text();
      assert.match(partial,/日志读取异常 1 项/);
      assert.match(partial,/session=test-second/);
      assert.doesNotMatch(partial,/private-data|rollout-private/);
      const detail = await fetch(address+"records?session=test-first");
      assert.equal(decodeURIComponent(detail.headers.get("X-CommandLens-Warning")),"日志读取异常 1 项");
      assert.equal((await detail.json()).length,1);
      await writeFile(broken,"{}\n");
      assert.doesNotMatch(await (await fetch(address)).text(),/日志读取异常/);
      assert.equal((await fetch(address+"records?session=test-first")).headers.get("X-CommandLens-Warning"),null);
      assert.match(home, /&lt;first project&gt;/);
      assert.doesNotMatch(home, /git status|git diff/);
      const panel = await (await fetch(`${address}?session=test-first`)).text();
      assert.match(panel, /id="records"/);
      assert.match(panel, /rule-controls/);
      assert.match(home, /rule-controls/);
      assert.equal((await fetch(`${address}control/rules`, { method: "POST", headers: { Origin: `http://127.0.0.1:${port}` } })).status, 404);
      const headers = { Origin: new URL(address).origin, "X-CommandLens": "panel" };
      const install = address + "updates/install/1.4.0";
      assert.equal((await fetch(install)).status, 404);
      assert.equal((await fetch(install, { method: "POST" })).status, 404);
      assert.equal((await fetch(install, { method: "POST", headers: { ...headers, Origin: "https://example.org" } })).status, 404);
      assert.equal((await fetch(install + "?url=bad", { method: "POST", headers })).status, 404);
      assert.equal((await fetch(address + "updates/status", { method: "POST", headers })).status, 200);
      const reload = address + "rules/reload";
      assert.equal((await fetch(reload)).status, 404);
      assert.equal((await fetch(reload, { method: "POST" })).status, 404);
      assert.equal((await fetch(reload, { method: "POST", headers: { ...headers, Origin: "https://example.org" } })).status, 404);
      assert.equal((await fetch(address + "rules/custom?path=other.md", { method: "POST", headers })).status, 404);
      const info = await (await fetch(address + "rules")).json();
      if (probe.length) for (const kind of ["builtin", "custom"]) {
        const response = await fetch(address + "rules/" + kind, { method: "POST", headers });
        assert.deepEqual(await response.json(), { ok: true, path: await realpath(info.paths[kind]) });
      }
      await writeFile(info.paths.custom, markdown([gitOverride]));
      assert.equal((await (await fetch(reload, { method: "POST", headers })).json()).count, 223);
      for (const [session, command] of [["test-first", "git status"], ["test-second", "git diff"]]) {
        const records = await (await fetch(`${address}records?session=${session}`)).json();
        assert.deepEqual(records.map((record) => record.command), [command]);
        if (session === "test-first") assert.equal(records[0].summary, gitOverride.summary);
      }
      assert.equal((await fetch(`http://127.0.0.1:${port}/records?session=test-first`)).status, 404);
      assert.equal(execFileSync(process.execPath, [script("panel.mjs"), "codex", "--link"], { env, encoding: "utf8" }).trim(), address);
      assert.equal((await fetch(`${address}shutdown`, { method: "POST" })).status, 404);
      const exited = once(service, "exit");
      const stopped = await fetch(`${address}shutdown`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      assert.equal(stopped.status, 204);
      assert.deepEqual(await exited, [0, null]);
    }
  } finally {
    if (reservation.listening) reservation.close();
    await stop();
    await rm(dir, { recursive: true, force: true });
  }
});

const markdown = rules => '```json\n' + JSON.stringify({ version: 1, rules }) + '\n```\n';
const gitOverride = { id: "git-status", shell: "any", command: "git", subcommand: "status", summary: "查看项目当前改动" };

test("Claude browser and each new status process share Codex rules after migration, reload and recovery", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "command-lens-claude-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const env = { ...process.env, COMMANDLENS_DATA_DIR: dir, COLUMNS: "160", LINES: "40" };
  const run = (name, args, input) => execFileSync(process.execPath, [script(name), ...args], { env, input, encoding: "utf8" });
  const original = markdown([{ ...gitOverride, summary: "旧版自用说明" }]) + "安装目录笔记";
  const service = spawn(process.execPath, [...probe, script("panel.mjs"), "claude", "fixture"], { env, windowsHide: true });
  t.after(async () => {
    if (service.exitCode === null) {
      const done = once(service, "close");
      service.kill();
      await done;
    }
  });
  const url = (await once(service.stdout, "data"))[0].toString().trim();
  const request = async (endpoint, post = false) => (await fetch(url + endpoint, post
    ? { method: "POST", headers: { Origin: new URL(url).origin, "X-CommandLens": "panel" } } : {})).json();
  const { paths, count } = await request("rules");
  if (probe.length) for (const kind of ["builtin", "custom"])
    assert.deepEqual(await request("rules/" + kind, true), { ok: true, path: await realpath(paths[kind]) });
  assert.equal(count, 223);
  await writeFile(paths.builtin, original);
  assert.deepEqual(await request("records"), []);
  const status = () => run("hooks/statusline.mjs", [], '{"session_id":"fixture"}');
  const record = code => run("hooks/capture.mjs", ["claude"], JSON.stringify({
    session_id: "fixture", tool_use_id: String(code), tool_name: "Bash", tool_input: { command: "git status" },
    hook_event_name: code ? "PostToolUseFailure" : "PostToolUse", tool_response: { interrupted: false },
    error: code ? "Exit code " + code + "\noriginal output" : undefined,
  }));
  record(1);
  assert.match(status(), /失败  git status · 旧版自用说明/);
  await writeFile(paths.custom, markdown([gitOverride]));
  assert.equal((await request("rules/reload", true)).ok, true);
  record(42);
  record(0);
  const rows = await request("records");
  assert.equal(rows.length, 3);
  assert.ok(rows.every(row => row.summary === gitOverride.summary));
  assert.ok(rows.some(row => row.exitCode === 42 && row.output === "original output"));
  const lines = status();
  assert.match(lines, /成功  git status · 查看项目当前改动/);
  assert.match(lines, /失败  git status · 查看项目当前改动/);
  assert.doesNotMatch(lines, /失败 \(|成功 \(/);
  await writeFile(paths.builtin, "");
  assert.equal((await request("rules/reload", true)).ok, false);
  assert.match(status(), /builtin.md[\s\S]*查看项目当前改动/);
  const timestamps = path.join(dir, "claude-notices.json");
  const seen = JSON.parse(await readFile(timestamps, "utf8"));
  for (const key of Object.keys(seen)) seen[key] -= 3000;
  await writeFile(timestamps, JSON.stringify(seen));
  assert.doesNotMatch(status(), /词典错误/);
  await writeFile(paths.builtin, original);
  await writeFile(paths.custom, markdown([]));
  assert.equal((await request("rules/reload", true)).ok, true);
  assert.match(status(), /旧版自用说明/);
  const rejected = await fetch(url + "rules/replace", { method: "POST", headers: { Origin: new URL(url).origin, "X-CommandLens": "panel" } });
  assert.equal(rejected.status, 404);
  assert.equal(await readFile(paths.builtin, "utf8"), original);
  assert.equal((await request("rules/reload", true)).count, 1);
  assert.match(status(), /旧版自用说明/);
});
