import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fromHook } from "../integrations/hooks/events.mjs";
import { enrichCodexEvents } from "../integrations/hooks/codex-transcript.mjs";
import { fromDsh } from "../integrations/dsh/events.mjs";
import { commandRecords } from "../integrations/records.mjs";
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
  assert.equal(first.explanation.summary, "");
});

test("Codex ignores exit codes printed by the command itself", () => {
  const result = { ...hook, hook_event_name: "PostToolUse" };
  const output = "Chunk ID: abc\nWall time: 1 second\nProcess exited with code 42\nOutput:\n";
  const unknown = fromHook("codex", { ...result, tool_response: output });
  const failed = fromHook("codex", { ...result, tool_response: { exit_code: 42 } });
  assert.equal(unknown.type, "command.unknown");
  assert.equal(failed.exitCode, 42);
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
