import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { filePresentation, fileToolInput } from "../app/src/core/file-ops.mjs";
import { createEmptyState, mergeCommandEvent, recordsForSession } from "../app/src/core/lifecycle.mjs";
import { compactHanaFileEvent, createHanaAdapter } from "../app/src/adapters/hana.mjs";
import { fromHook } from "../integrations/hooks/events.mjs";
import { fromDsh } from "../integrations/dsh/events.mjs";
import { enrichCodexEvents } from "../integrations/hooks/codex-transcript.mjs";
import { commandRecords, panelRecord } from "../integrations/records.mjs";
import { renderCommandBox } from "../integrations/panel/command-box.mjs";

const now = Date.now();
const base = { schemaVersion: 1, sessionId: "one", rootSessionId: "one", commandId: "file", startedAt: now - 1000 };
const patch = `*** Begin Patch\n*** Add File: a.txt\n+${"x".repeat(9000)}\n*** Update File: b.txt\n*** Move to: sub/c.txt\n@@\n-old\n+new\n*** Delete File: d.txt\n*** End Patch`;
const file = fileToolInput("codex", "apply_patch", patch);
const record = (extra = {}) => ({ ...base, ...file, type: "command.exited", toolStatus: "succeeded", ...extra });

test("0.9.0 extracts all actions before clipping original and output, and keeps one call", () => {
  const state = createEmptyState();
  mergeCommandEvent(state, record({ output: "o".repeat(1200) + "tail" }));
  mergeCommandEvent(state, record());
  assert.equal(state.records.length, 1);
  const row = state.records[0];
  assert.equal(row.kind, "file");
  assert.equal(row.fileView.count, 3);
  assert.equal(row.fileView.items[1].label, "移动并重命名");
  assert.equal(row.command.length, 8000);
  assert.equal(row.commandTruncated, true);
  assert.equal(row.output.length, 500);
  assert.equal(row.output.endsWith("tail"), true);
  assert.equal(row.status, "succeeded");
  assert.equal(row.exitCode, null);
});

test("0.9.0 counts distinct files and only infers moves from explicit paired paths", () => {
  const actions = [
    { action: "modify", path: "C:\\repo\\a.txt" },
    { action: "modify", path: "c:/repo/a.txt" },
    { action: "modify", path: "C:\\repo\\b.txt", targetPath: "C:\\repo\\B.txt" },
    { action: "create", path: "C:\\repo\\new.txt" },
    { action: "delete", path: "C:\\repo\\old.txt" },
  ];
  const view = filePresentation(actions);
  assert.equal(view.count, 4);
  assert.equal(view.items[1].label, "重命名");
  assert.equal(filePresentation([{ action: "modify", path: "/a/Foo" }, { action: "modify", path: "/a/foo" }]).count, 2);
  assert.equal(filePresentation([{ action: "modify", path: "/a/foo", targetPath: "/b/foo" }]).label, "移动");
  assert.equal(filePresentation([{ action: "modify", path: "/repo/a" }, { action: "modify", path: "a" }], false, "/repo").count, 1);
  const moved = filePresentation([{ action: "modify", path: "/a" }, { action: "modify", path: "/a", targetPath: "/b" }]);
  assert.equal(moved.count, 1);
  assert.equal(moved.items[0].targetPath, "/b");
});

test("0.9.0 incomplete source data labels its details independently from clipped tool original", () => {
  const partial = fileToolInput("codex", "apply_patch", "*** Begin Patch\n*** Add File: a\n+x");
  const [row] = commandRecords("one", [{ ...base, ...partial, type: "command.exited", toolStatus: "unknown" }], []);
  assert.equal(row.commandTruncated, false);
  assert.equal(row.fileView.incomplete, true);
  assert.match(row.fileView.summary, /明细不完整/);
});

for (const status of ["succeeded", "failed", "rejected", "unknown"]) {
  test(`0.9.0 file result without process exit code: ${status}`, () => {
    const [row] = commandRecords("one", [record({ toolStatus: status })], []);
    assert.equal(row.status, status);
    const rendered = JSON.stringify(renderCommandBox((tag, props, ...children) => ({ tag, props, children }), panelRecord(row)));
    assert.doesNotMatch(rendered, /进程正常退出|\(0\)|复制路径|>_/);
    assert.match(rendered, /工具原文（不完整）/);
    assert.match(rendered, /无输出/);
    assert.equal(row.fileView.items.every((item) => item.status === undefined), true);
  });
}

test("0.9.0 mixed records keep submission order, old records stay terminal, and shell files stay terminal", () => {
  const events = [record({ type: "command.submitted", startedAt: now - 2000 }),
    { ...base, commandId: "shell", rawCommand: "Set-Content a.txt hello", shell: "pwsh", type: "command.exited", exitCode: 0 },
    record({ endedAt: now })];
  const rows = commandRecords("one", events, []);
  assert.deepEqual(rows.map((row) => row.kind), ["file", "terminal"]);
  assert.equal(rows[0].startedAt, now - 2000);
  assert.equal(rows[0].fileView.count, 3);
  const state = createEmptyState();
  for (let i = 0; i < 401; i++) mergeCommandEvent(state, record({ commandId: String(i), startedAt: now + i }));
  assert.equal(recordsForSession(state, "one").length, 400);
});

test("0.9.0 Codex completion without a start timestamp preserves a known Hook start and its list position", async () => {
  const start = record({ type: "command.submitted", startedAt: now - 1000 });
  const complete = record({ startedAt: now, startedAtFromCompletion: true });
  const shell = { ...base, commandId: "shell", startedAt: now - 500, rawCommand: "pwd", shell: "bash", type: "command.submitted" };
  const rows = commandRecords("one", await enrichCodexEvents([start, shell], "one", [complete]), []);
  assert.deepEqual(rows.map((row) => row.commandId), ["file", "shell"]);
  assert.equal(rows[0].startedAt, start.startedAt);
  assert.equal(rows[0].status, "succeeded");
});

test("0.9.0 Claude Write/Edit hooks preserve intent, refine creation, failures and interrupted results", () => {
  const input = { session_id: "one", tool_use_id: "write", tool_name: "Write", tool_input: { file_path: "a.txt", content: "new" } };
  const events = [fromHook("claude", { ...input, hook_event_name: "PreToolUse" }, now - 100),
    fromHook("claude", { ...input, hook_event_name: "PostToolUse", tool_response: { type: "create", filePath: "a.txt" } }, now)];
  const [row] = commandRecords("one", events, []);
  assert.equal(row.fileView.label, "新建");
  assert.equal(row.status, "succeeded");
  assert.equal(row.startedAt, now - 100);
  const fail = fromHook("claude", { ...input, hook_event_name: "PostToolUseFailure", error: "EACCES: permission denied" });
  assert.equal(fail.toolStatus, "failed");
  const edit = fromHook("claude", { ...input, tool_name: "Edit", hook_event_name: "PostToolUse", tool_input: { file_path: "a.txt", old_string: "old", new_string: "" } });
  assert.equal(edit.fileActions[0].action, "modify");
  assert.equal(fromHook("claude", { ...input, hook_event_name: "PostToolUseFailure", is_interrupt: true }).toolStatus, "unknown");
  assert.equal(fromHook("claude", { ...input, tool_name: "read", hook_event_name: "PostToolUse" }), null);
});

test("0.9.0 Hana file calls keep child identity and compact delayed events keep failure evidence", () => {
  const adapter = createHanaAdapter();
  const state = createEmptyState();
  const identity = { sessionId: "child", rootSessionId: "main", source: "child" };
  const start = { type: "tool_execution_start", toolName: "write", toolCallId: "file", args: { path: "a.txt", content: "x".repeat(9000) } };
  mergeCommandEvent(state, adapter(compactHanaFileEvent(start, 8000), "child.jsonl", identity, state.records));
  const end = { type: "tool_execution_end", toolName: "write", toolCallId: "file", result: { content: [{ type: "text", text: "ENOENT: " + "x".repeat(600) }] } };
  mergeCommandEvent(state, adapter(compactHanaFileEvent(end, 8000), "child.jsonl", identity, state.records));
  const [row] = state.records;
  assert.equal(row.source, "child");
  assert.equal(row.rootSessionId, "main");
  assert.equal(row.status, "failed");
  assert.equal(row.output.length, 500);
  assert.equal(row.command.length, 8000);
  assert.equal(row.commandTruncated, true);
  const success = adapter({ ...end, result: { content: [{ type: "text", text: "Successfully wrote 3 bytes to a.txt" }], details: { sessionFile: { operation: "created" } } } }, "child.jsonl", identity, [row]);
  assert.equal(success.toolStatus, "succeeded");
  assert.equal(success.fileActions[0].action, "create");
  const refused = adapter({ ...end, result: { details: { staleWriteRefused: true } } }, "child.jsonl", identity, [row]);
  assert.equal(refused.toolStatus, "rejected");
  assert.equal(adapter({ ...end, result: {} }, "child.jsonl", identity, [row]).toolStatus, "unknown");
});

test("0.9.0 DSH supports both file tool presets, metadata and unknown outcomes, excluding view", () => {
  const entries = [];
  const calls = [["write", { file_path: "a", content: "new" }], ["edit", { file_path: "b", old_string: "old", new_string: "" }],
    ["str_replace_editor", { command: "create", path: "c", file_text: "new" }],
    ["str_replace_editor", { command: "insert", path: "d", insert_line: 0, new_str: "new" }],
    ["str_replace_editor", { command: "view", path: "e" }]];
  calls.forEach(([name, args], index) => {
    entries.push({ event: { type: "tool/call", time: now - 1000 + index, data: { name, callId: index, arguments: JSON.stringify(args) } } });
    entries.push({ event: { type: "tool/result", time: now + index, data: { message: { source: { callId: index }, content: [], isError: index === 3 },
      meta: { operation: "create" }, ...(index === 3 ? { error: { name: "ToolOutcomeUnknownError" } } : {}) } } });
  });
  const rows = commandRecords("one", fromDsh("one", entries), []);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map((row) => row.status), ["succeeded", "succeeded", "succeeded", "unknown"]);
  assert.deepEqual(rows.map((row) => row.fileView.label), ["新建", "修改", "新建", "修改"]);
});

async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "commandlens-090-"));
  assert.equal(path.dirname(dir), path.resolve(tmpdir()));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const env = { ...process.env, COMMANDLENS_DATA_DIR: path.join(dir, "data"), CODEX_HOME: path.join(dir, "codex") };
  const run = (code) => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", `import * as store from './integrations/hooks/store.mjs';${code}`], { env, encoding: "utf8" }));
  return { dir, env, run };
}

test("0.9.0 completion-only Codex file logs merge with hooks, clip after extracting and stay cleared after restart", async (t) => {
  const { dir, env, run } = await fixture(t);
  const sessions = path.join(env.CODEX_HOME, "sessions");
  await mkdir(sessions, { recursive: true });
  const log = path.join(sessions, "rollout-fixture-one.jsonl");
  const source = [{ type: "session_meta", payload: { id: "one", cwd: "C:/repo" } }, {
    type: "event_msg", timestamp: new Date(now).toISOString(), payload: { type: "item_completed", thread_id: "one", started_at_ms: now - 100,
      item: { type: "FileChange", id: "file", status: "completed", changes: { "a.txt": { type: "add", content: "x".repeat(9000) },
        "b.txt": { type: "update", move_path: "sub/b.txt", unified_diff: "diff" }, "c.txt": { type: "delete", content: "old" } }, stdout: "Success", stderr: "" } },
  }].map((entry) => JSON.stringify(entry)).join("\n");
  await writeFile(log, source);
  run(`await store.saveEvent('codex',${JSON.stringify({ ...record(), type: "command.submitted", startedAt: now - 200 })});console.log(true);`);
  const rows = run("console.log(JSON.stringify(await store.recentCommands('codex','one')));");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "succeeded");
  assert.equal(rows[0].fileView.count, 3);
  assert.equal(rows[0].fileView.items[1].label, "移动");
  assert.equal(rows[0].command.length, 8000);
  assert.equal(rows[0].commandTruncated, true);
  assert.equal(rows[0].startedAt, now - 100);
  run("await store.clearRecords('codex','one');console.log(true);");
  run(`await store.saveEvent('codex',${JSON.stringify(record())});console.log(true);`);
  assert.deepEqual(run("console.log(JSON.stringify(await store.recentCommands('codex','one')));"), []);
  assert.equal(await readFile(log, "utf8"), source);
  assert.equal(dir.startsWith(tmpdir()), true);
});

test("0.9.0 same-path Hook upgrade isolates managed handlers, installs idempotently and uninstalls cleanly", async (t) => {
  const { dir } = await fixture(t);
  for (const host of ["claude", "codex"]) {
    const config = path.join(dir, host + ".json");
    const install = (action) => execFileSync(process.execPath, ["integrations/install.mjs", action, host, config], { encoding: "utf8" });
    await writeFile(config, JSON.stringify({ statusLine: { type: "command", command: "echo original" }, hooks: { PreToolUse: [{ matcher: "other", hooks: [{ type: "command", command: "echo user" }] }] } }));
    install("install");
    const settings = JSON.parse(await readFile(config, "utf8"));
    const managed = settings.hooks.PreToolUse.find((group) => group.matcher.includes("Write") || group.matcher.includes("apply_patch"));
    managed.matcher = host === "claude" ? "^(Bash|PowerShell)$" : "^(Bash|exec_command)$";
    managed.hooks.push({ type: "command", command: "echo mixed" });
    await writeFile(config, JSON.stringify(settings));
    install("install");
    const once = await readFile(config, "utf8");
    install("install");
    assert.equal(await readFile(config, "utf8"), once);
    const upgraded = JSON.parse(once);
    assert.equal(upgraded.hooks.PreToolUse.filter((group) => group.hooks.some((hook) => hook.command.includes("capture.mjs"))).length, 1);
    assert.equal(upgraded.hooks.PreToolUse.find((group) => group.hooks.some((hook) => hook.command === "echo mixed")).matcher, managed.matcher);
    install("uninstall");
    const uninstalled = JSON.parse(await readFile(config, "utf8"));
    assert.equal(JSON.stringify(uninstalled).includes("capture.mjs"), false);
    assert.equal(JSON.stringify(uninstalled).includes("echo user"), true);
    assert.equal(uninstalled.statusLine.command, "echo original");
  }
});

test("0.9.0 disk retention counts completion-only file calls once and keeps at most 400 calls", async (t) => {
  const { dir, run } = await fixture(t);
  const directory = path.join(dir, "data", "claude");
  await mkdir(directory, { recursive: true });
  const digest = (value) => createHash("sha256").update(value).digest("hex");
  await Promise.all(Array.from({ length: 401 }, (_, index) => writeFile(path.join(directory, `${digest("one")}-${digest(String(index))}.end.json`),
    JSON.stringify(record({ commandId: String(index) })))));
  run(`await store.saveEvent('claude',${JSON.stringify(record({ commandId: "new" }))});console.log(true);`);
  const names = await readdir(directory);
  assert.equal(new Set(names.map((name) => name.split(".")[0])).size, 400);
  assert.equal(run("console.log(JSON.stringify((await store.recentCommands('claude','one')).length));"), 400);
});
