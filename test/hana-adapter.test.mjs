import assert from "node:assert/strict";
import test from "node:test";
import { createHanaAdapter } from "../app/src/adapters/hana.mjs";
import { explainCommand, EXPLANATION_VERSION } from "../app/src/core/explain.mjs";
import { createEmptyState, mergeCommandEvent } from "../app/src/core/lifecycle.mjs";

const identity = { rootSessionId: "root", sessionId: "root", source: "main" };
const rules = [{ id: "content", shell: "powershell", command: "Get-Content", summary: "读取文件", parameters: { "-Tail": "读取末尾行" } }];
const explain = (command, shell) => explainCommand(command, shell, rules);

test("exec end without args reuses original command and takes shell/output from host details", () => {
  const adapter = createHanaAdapter();
  const state = createEmptyState();
  const start = adapter({
    type: "tool_execution_start",
    toolName: "exec_command",
    toolCallId: "exec-1",
    args: { cmd: "Get-Content notes.txt -Tail 2", shell: "auto", workdir: "C:\\work" },
  }, "session-path", identity, state.records, explain);
  mergeCommandEvent(state, start, 1000);
  const finish = adapter({
    type: "tool_execution_end",
    toolName: "exec_command",
    toolCallId: "exec-1",
    result: {
      content: [{ type: "text", text: "two lines" }],
      details: { execCommand: { ok: true, exitCode: 0, shellFamily: "pwsh", workdir: "D:\\actual" } },
    },
  }, "session-path", identity, state.records, explain);
  mergeCommandEvent(state, finish, 2000);
  const record = state.records[0];
  assert.equal(record.command, "Get-Content notes.txt -Tail 2");
  assert.equal(record.shell, "pwsh");
  assert.equal(record.workdir, "D:\\actual");
  assert.equal(record.output, "two lines");
  assert.equal(record.status, "succeeded");
});

test("write_stdin captures only a tracked process and uses append mode", () => {
  const adapter = createHanaAdapter();
  const record = {
    sessionId: "root", rootSessionId: "root", source: "main", commandId: "exec-2",
    processId: "terminal-2", terminalId: "terminal-2", shell: "pwsh", workdir: null,
    startedAt: 1000, command: "Get-Content notes.txt", status: "running",
  };
  assert.equal(adapter({
    type: "tool_execution_start", toolName: "write_stdin", toolCallId: "poll-1", args: { process_id: "terminal-2" },
  }, "session-path", identity, [record], explain), null);
  const poll = adapter({
    type: "tool_execution_end", toolName: "write_stdin", toolCallId: "poll-1",
    result: { details: { output: "new output", execCommand: { ok: true } } },
  }, "session-path", identity, [record], explain);
  assert.equal(poll.type, "command.output");
  assert.equal(poll.output, "new output");
  assert.equal(poll.outputMode, "append");
  assert.equal(poll.outputEventId, "poll-1");
  assert.equal(adapter({ type: "tool_execution_end", toolName: "write_stdin", toolCallId: "unknown-poll", isError: true }, "session-path", identity, [record], explain), null);
});

test("execution updates preserve prior explanations and never reparse clipped text", () => {
  const adapter = createHanaAdapter();
  const old = { summary: "旧解释", ruleVersion: 1 };
  const record = { sessionId: "root", commandId: "exec", command: "Get-Content notes.txt", shell: "powershell", explanation: old };
  const finish = (shell, existing) => adapter({
    type: "tool_execution_end", toolName: "exec_command", toolCallId: "exec",
    result: { details: { execCommand: { exitCode: 0, shell } } },
  }, "session-path", identity, [existing], explain);
  assert.equal(finish("powershell", record).explanation, old);
  assert.equal(finish("pwsh", record).explanation.ruleVersion, EXPLANATION_VERSION);
  assert.equal(finish("pwsh", { ...record, shell: "auto", commandTruncated: true }).explanation, old);
  assert.equal(finish("pwsh", { ...record, shell: "auto" }).explanation.ruleVersion, EXPLANATION_VERSION);
});
