import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { fromHook } from "../integrations/hooks/events.mjs";
import { enrichCodexEvents } from "../integrations/hooks/codex-transcript.mjs";
import { fromDsh } from "../integrations/dsh/events.mjs";
import { commandRecords, panelRecord } from "../integrations/records.mjs";
import { fit } from "../integrations/hooks/statusline.mjs";
import { commandTooltip, renderCommandBox } from "../integrations/panel/command-box.mjs";

const hook = {
  tool_name: "Bash", tool_use_id: "same", session_id: "first",
  tool_input: { command: "echo hello" },
};

test("Claude tool success keeps the exit code unknown and never crosses sessions", () => {
  const start = fromHook("claude", { ...hook, hook_event_name: "PreToolUse" });
  const end = fromHook("claude", {
    ...hook, hook_event_name: "PostToolUse", tool_response: { interrupted: false, stdout: "hello", stderr: "warning" },
  });
  const other = fromHook("claude", {
    ...hook, session_id: "second", hook_event_name: "PostToolUseFailure", error: "Exit code 42\nfailed",
  });
  const [first] = commandRecords("first", [start, end, other], []);
  const [second] = commandRecords("second", [start, end, other], []);
  assert.equal(first.status, "succeeded");
  assert.equal(first.exitCode, null);
  assert.equal(first.output, "hello\nwarning");
  assert.equal(second.status, "failed");
  assert.equal(second.exitCode, 42);
  assert.equal(first.explanation.summary, "echo 词典未定义");
});

test("Codex ignores exit codes printed by the command itself", () => {
  const result = { ...hook, hook_event_name: "PostToolUse" };
  const output = "Chunk ID: abc\nWall time: 1 second\nProcess exited with code 42\nOutput:\n";
  const unknown = fromHook("codex", { ...result, tool_response: output });
  const failed = fromHook("codex", { ...result, tool_response: { exit_code: 42 } });
  assert.equal(unknown.type, "command.unknown");
  assert.equal(failed.exitCode, 42);
});

test("Windows record cleanup deletes only the requested data and ignores late results", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "command-lens-clear-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const env = { ...process.env, COMMANDLENS_DATA_DIR: dir };
  const script = (name) => fileURLToPath(new URL(`../integrations/${name}`, import.meta.url));
  const capture = (host, session, command, phase) => execFileSync(process.execPath, [script("hooks/capture.mjs"), host], {
    env, input: JSON.stringify({ ...hook, session_id: session, tool_use_id: command, hook_event_name: phase,
      tool_input: { command }, tool_response: { exit_code: 0, output: `output for ${command}` } }),
  });
  const clear = (host, ...args) => execFileSync(process.execPath, [script("install.mjs"), "clear", host, ...args], { env });
  const records = async (host) => {
    const folder = path.join(dir, host);
    return Promise.all((await readdir(folder)).filter((name) => name.endsWith(".json"))
      .map(async (name) => JSON.parse(await readFile(path.join(folder, name), "utf8"))));
  };

  capture("codex", "first", "old command", "PreToolUse");
  capture("codex", "second", "other command", "PostToolUse");
  capture("claude", "first", "claude command", "PostToolUse");
  clear("codex", "--session", "first");
  capture("codex", "first", "old command", "PostToolUse");
  assert.deepEqual((await records("codex")).map(({ rawCommand }) => rawCommand), ["other command"]);

  capture("codex", "first", "new command", "PostToolUse");
  assert.equal((await records("codex")).length, 2);
  clear("codex", "--all");
  assert.deepEqual(await records("codex"), []);
  for (const name of await readdir(path.join(dir, "codex"))) {
    assert.match(name, /^[a-f0-9]{64}-[a-f0-9]{64}\.cleared$/);
    assert.equal((await readFile(path.join(dir, "codex", name))).length, 0);
  }
  assert.deepEqual((await records("claude")).map(({ rawCommand }) => rawCommand), ["claude command"]);
  clear("claude", "--all");
  assert.deepEqual(await records("claude"), []);
});

test("Codex matches completed execution by session and call ID, including existing Hook records", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "command-lens-codex-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const transcript = path.join(dir, "rollout-test-first.jsonl");
  const execution = (thread_id, id, shell, exit_code) => ({
    type: "event_msg",
    payload: {
      type: "item_completed", thread_id, completed_at_ms: Date.now(),
      item: {
        type: "CommandExecution", id, command: [shell, "-Command", "Get-Location"],
        status: exit_code === 0 ? "completed" : "failed", exit_code,
        aggregated_output: exit_code === 0 ? "current path" : "",
      },
    },
  });
  await writeFile(transcript, [
    execution("first", "same", "C:\\Program Files\\PowerShell\\7\\pwsh.exe", 0),
    execution("first", "nonzero", "pwsh.exe", 42),
    execution("other", "same", "bash.exe", 9),
  ].map((entry) => JSON.stringify(entry)).join("\n") + "\n{");
  const end = fromHook("codex", {
    ...hook, tool_input: { command: "Get-Location" }, hook_event_name: "PostToolUse", tool_response: "current path",
  });
  const start = fromHook("codex", {
    ...hook, tool_use_id: "nonzero", tool_input: { command: "exit 42" },
    hook_event_name: "PreToolUse", transcript_path: transcript,
  });
  const events = await enrichCodexEvents([start, end], "first");
  const rules = [{ id: "loc", shell: "powershell", command: "Get-Location", summary: "查看当前工作目录" }];
  const records = commandRecords("first", events, rules);
  const success = records.find((record) => record.commandId === "same");
  const failure = records.find((record) => record.commandId === "nonzero");
  assert.equal(success.explanation.summary, "查看当前工作目录");
  assert.equal(success.exitCode, 0);
  assert.equal(success.output, "current path");
  assert.equal(failure.status, "failed");
  assert.equal(failure.exitCode, 42);
  assert.equal(failure.output, "");
});

test("missing and changed Codex transcripts keep the original Hook record", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "command-lens-transcript-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const transcript = path.join(dir, "rollout-fixture-first.jsonl");
  const event = fromHook("codex", {
    ...hook, hook_event_name: "PostToolUse", transcript_path: transcript,
    tool_response: { output: "Hook output", addedField: "ignored" },
  });
  for (const contents of [undefined, '{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"CommandExecution"}}}\n{']) {
    if (contents) await writeFile(transcript, contents);
    const [record] = commandRecords("first", await enrichCodexEvents([event], "first"), []);
    assert.equal(record.fullCommand, "echo hello");
    assert.equal(record.output, "Hook output");
    assert.equal(record.status, "unknown");
    assert.equal(record.exitCode, null);
  }
});

test("DSH pairs command and process result records by call ID", () => {
  const time = Date.now();
  const call = { type: "tool/call", time, data: {
    callId: "pwsh-call", name: "pwsh", arguments: '{"command":"exit 42"}',
  } };
  const result = { type: "tool/result", time, data: { message: {
    source: { callId: "pwsh-call" }, isError: false,
    content: [{ type: "text", text: "[exit code: 99]" }],
  } } };
  const exit = { type: "plugin:command-lens/exit", time, data: { callId: "pwsh-call", exitCode: 42 } };
  const project = (...events) => commandRecords("first", fromDsh("first", events.map((event) => ({ event }))), [])[0];
  assert.equal(project(call, result).status, "unknown");
  assert.equal(project(call, result, exit).exitCode, 42);
  assert.equal(project(call, result, exit).status, "failed");
  const empty = { ...result, data: { message: { ...result.data.message,
    content: [{ type: "text", text: "(no output)\n[exit code: 42]" }],
  } } };
  assert.equal(project(call, empty, exit).output, "");
});

test("Windows history uses the current rules only for complete commands with a known shell", () => {
  const event = (commandId, shell, commandTruncated = false) => ({
    schemaVersion: 1, sessionId: "first", rootSessionId: "first", commandId,
    rawCommand: "git status", shell, commandTruncated, type: "command.exited", exitCode: 0,
    output: "original output", explanation: { summary: "旧摘要", details: [], ruleVersion: 2 },
  });
  const events = [event("complete", "bash"), event("clipped", "pwsh", true), event("unknown", null)];
  const rule = { id: "git-status", shell: "any", command: "git", subcommand: "status", summary: "查询状态" };
  const records = new Map(commandRecords("first", events, [rule]).map((record) => [record.commandId, record]));
  assert.equal(records.get("complete").explanation.summary, "查询状态");
  assert.equal(records.get("clipped").explanation.summary, "旧摘要");
  assert.equal(records.get("clipped").commandTruncated, true);
  assert.equal(records.get("unknown").explanation.summary, "旧摘要");
  for (const record of records.values()) {
    assert.equal(record.output, "original output");
    assert.equal(record.exitCode, 0);
  }
  const [updated] = commandRecords("first", [events[0]], [{ ...rule, summary: "新摘要" }]);
  assert.equal(updated.explanation.summary, "新摘要");
});

test("terminal display truncates by column and removes control characters", () => {
  assert.equal(fit("失败 abcdef", 7), "失败 a…");
  assert.equal(fit("x\x1b[31m\ny", 20), "x [31m y");
});

test("the whole command summary has one tooltip and expands to command, translation, then output", () => {
  const summary = "为 PowerShell 变量赋值，再启动 Node.js 解释器。".repeat(50);
  const command = `Write-Output "${"𠮷".repeat(4_200)}"\r\nDoNotShowThisTail`;
  const title = commandTooltip(command, summary);
  const [excerpt, translation] = title.split("\n");
  assert.equal(translation, summary);
  assert.equal(Array.from(excerpt).length, 100);
  assert.ok(excerpt.endsWith("…"));
  assert.doesNotMatch(excerpt, /DoNotShowThisTail|\uFFFD/);
  assert.equal(commandTooltip("Get-Location\r\n  Get-ChildItem", ""), "Get-Location Get-ChildItem\n暂无翻译");

  const [record] = commandRecords("first", [fromHook("codex", {
    ...hook, hook_event_name: "PostToolUse", tool_input: { command }, tool_response: { exit_code: 0 },
  })], []);
  const element = (tag, props, ...children) => ({ tag, props, children });
  const box = renderCommandBox(element, { command: record.fullCommand, summary, status: "成功", exitCode: 0, output: "" });
  assert.equal(box.tag, "details");
  assert.equal(box.children[0].tag, "summary");
  assert.equal(box.props.title, title);
  assert.equal(box.children[0].props.title, undefined);
  const [raw, explanation, emptyOutput] = box.children[1].children;
  assert.deepEqual([raw, explanation, emptyOutput].map(({ children }) => children[0]),
    [`命令：\n${command}`, `说明：\n${summary}`, "无输出"]);
  assert.ok(explanation.props.style.borderTop);
  assert.equal(explanation.props.style.borderTop, emptyOutput.props.style.borderTop);

  const withOutput = renderCommandBox(element, { command, summary, status: "成功", exitCode: 0,
    output: "输出末尾", outputTruncated: true });
  assert.equal(withOutput.children[1].children[2].children[0], "输出：\n[输出已截断]\n输出末尾");
});

test("Windows expanded explanations show rule details only when present", async () => {
  const { parseRuleMarkdown } = await import("../app/src/core/explain.mjs");
  const rules = parseRuleMarkdown(await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8"));
  const element = (tag, props, ...children) => ({ tag, props, children });
  const detail = (command) => {
    const [record] = commandRecords("first", [fromHook("claude", {
      ...hook, tool_name: "PowerShell", hook_event_name: "PostToolUse", tool_input: { command },
    })], rules);
    return renderCommandBox(element, panelRecord(record)).children[1].children[1];
  };
  const [summary, notes] = detail("Copy-Item source.txt target.txt").children;
  assert.match(summary, /^说明：\n复制文件或目录/);
  assert.equal(notes.props["aria-label"], "补充说明");
  assert.deepEqual(notes.children.map(({ children }) => children[0]), ["创建目标副本，同名项可能被覆盖"]);
  assert.deepEqual(detail("Get-Location").children, ["说明：\n查看当前工作目录"]);
});
