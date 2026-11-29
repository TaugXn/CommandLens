import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";

const script = (name) => fileURLToPath(new URL(`../integrations/${name}`, import.meta.url));

test("native MCP panel has a read-only thread entry and keeps selected records out of tool content", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "command-lens-mcp-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const env = { ...process.env, COMMANDLENS_DATA_DIR: dir, CODEX_HOME: path.join(dir, "codex-home") };
  const run = (name, args, input) => execFileSync(process.execPath, [script(name), ...args], { env, input, encoding: "utf8" });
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
    assert.equal(tool.annotations.readOnlyHint, true);
  }
  const [open, page, unselected, first, second] = startMcp(
    ["tools/call", { name: entry.name, arguments: {} }], ["resources/read", { uri }],
    read(), read("fixture-first"), read("fixture-second"));
  const [html] = page.contents;
  assert.equal(html.mimeType, "text/html;profile=mcp-app");
  assert.match(html.text, /id="session"/);
  assert.deepEqual(catalog.tools.map((tool) => tool.name), ["open_panel", "read_panel"]);
  assert.doesNotMatch(html.text, /规则文件|保留自增规则|检查更新|manage_panel/);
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
          tool_name: "Bash", tool_input: { command }, tool_response: { exit_code: 0, output: cwd },
        }),
      });
    }

    for (let launch = 0; launch < 2; launch++) {
      service = spawn(process.execPath, [script("panel.mjs"), "codex", "--serve", config], { windowsHide: true });
      let ready;
      for (let attempt = 0; attempt < 40 && !ready; attempt++) {
        ready = await fetch(`${address}health`, { signal: AbortSignal.timeout(300) }).catch(() => null);
        if (!ready) await setTimeout(50);
      }
      assert.equal(ready?.status, 204);
      const home = await (await fetch(address)).text();
      assert.match(home, /\?session=test-first/);
      assert.match(home, /\?session=test-second/);
      assert.match(home, /&lt;first project&gt;/);
      assert.doesNotMatch(home, /git status|git diff/);
      const panel = await (await fetch(`${address}?session=test-first`)).text();
      assert.match(panel, /id="records"/);
      assert.doesNotMatch(panel, /规则文件|保留自增规则|检查更新|data-control/);
      assert.equal((await fetch(`${address}control/rules`, { method: "POST", headers: { Origin: `http://127.0.0.1:${port}` } })).status, 404);
      for (const [session, command] of [["test-first", "git status"], ["test-second", "git diff"]]) {
        const records = await (await fetch(`${address}records?session=${session}`)).json();
        assert.deepEqual(records.map((record) => record.command), [command]);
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
