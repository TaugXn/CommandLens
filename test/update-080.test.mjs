import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { explainCommand, parseRuleMarkdown } from "../app/src/core/explain.mjs";
import { createEmptyState, mergeCommandEvent, MAX_OUTPUT_LENGTH } from "../app/src/core/lifecycle.mjs";
import { compactHanaResult, createHanaAdapter } from "../app/src/adapters/hana.mjs";
import { commandRecords } from "../integrations/records.mjs";
import { enrichCodexEvents } from "../integrations/hooks/codex-transcript.mjs";
import { fromDsh } from "../integrations/dsh/events.mjs";
import { renderCommandBox } from "../integrations/panel/command-box.mjs";

const rules = parseRuleMarkdown(await readFile(new URL("../app/rules/builtin.md", import.meta.url), "utf8"), "built-in");
const event = (type, extra = {}) => ({ schemaVersion: 1, type, sessionId: "fixture", rootSessionId: "fixture", commandId: "one", startedAt: Date.now(), ...extra });

test("0.8.0 an unknown shell keeps the existing expanded translation placeholder", () => {
  const explanation = explainCommand("pwd", "unknown", rules);
  const el = (tag, props, ...children) => ({ tag, props, children });
  const box = renderCommandBox(el, { command: "pwd", ...explanation, status: "结果未知" });
  assert.match(JSON.stringify(box), /暂无翻译/);
  assert.equal(box.children[0].props.title, "暂时无法判断操作");
});

for (const length of [0, 499, 500, 501, 1500]) {
  test(`0.8.0 output snapshot retains a 500 character tail: ${length}`, () => {
    assert.equal(MAX_OUTPUT_LENGTH, 500);
    const output = "x".repeat(Math.max(0, length - 4)) + (length ? "tail" : "");
    const state = createEmptyState();
    mergeCommandEvent(state, event("command.running", { output }));
    assert.equal(state.records[0].output, output.slice(-500));
    assert.equal(state.records[0].outputTruncated, length > 500);
    mergeCommandEvent(state, event("command.output", { output: "end", outputMode: "append", outputEventId: "next", hostOutputTruncated: true }));
    mergeCommandEvent(state, event("command.output", { output: "end", outputMode: "append", outputEventId: "next" }));
    assert.equal(state.records[0].output, (output.slice(-500) + "end").slice(-500));
    assert.equal(state.records[0].hostOutputTruncated, true);
  });
}

for (const [command, shell, count] of [
  ["Get-ChildItem app | Select-Object -First 3; Get-Location", "pwsh", 2],
  ["git status && git diff || echo failed", "bash", 3],
  ["git status && git diff || Write-Output failed", "pwsh", 3],
  ["rg '甲；乙' 'a；b.txt'; Get-Location", "pwsh", 2],
  ["printf 'a;b；c'; pwd", "bash", 2],
  ["rg --files app scripts; rg -n 'details|effects|explanationVersion|EXPLANATION_VERSION|第.*步|可能导致' app integrations test; Get-Content scripts/build.mjs; Get-Content scripts/package.mjs", "pwsh", 4],
  ["$ErrorActionPreference='Stop'; Get-ChildItem app | Select-Object -First 3; Get-Location", "pwsh", 2],
]) {
  test(`0.8.0 expanded explanation uses structural command boundaries: ${command}`, () => {
    const explanation = explainCommand(command, shell, rules);
    assert.equal(explanation.summaryLines.length, count);
    assert.equal(explanation.summary, `${explanation.label} ${explanation.title}`);
    if (command.includes("&&")) {
      assert.match(explanation.summaryLines[1], /成功时/);
      assert.match(explanation.summaryLines[2], /失败时/);
    }
    if (command.includes("甲；乙")) assert.match(explanation.summaryLines[0], /a；b.txt.*甲；乙/);
  });
}

test("0.8.0 completion does not move a row and equal start times retain submission order", () => {
  const now = Date.now();
  const starts = ["one", "two", "three"].map((commandId, index) => event("command.submitted", { commandId, startedAt: now + (index === 2 ? 1 : 0), rawCommand: "pwd", shell: "bash" }));
  const ends = ["two", "three", "one"].map((commandId) => event("command.exited", { commandId, exitCode: 0, endedAt: now + 10 }));
  assert.deepEqual(commandRecords("fixture", [...starts, ...ends], rules).map(({ commandId }) => commandId), ["one", "two", "three"]);
});

test("0.8.0 deferred Hana results keep the same metadata and output tail as immediate results", () => {
  const result = { details: { execCommand: { stdout: "a".repeat(900), stderr: "tail", shell: "pwsh", exitCode: 7, processId: "p", terminalId: 42, durationMs: 3 }, backgroundTask: { taskId: "task" } } };
  const normalize = createHanaAdapter();
  const base = { type: "tool_execution_end", toolName: "exec_command", toolCallId: "one", args: { cmd: "pwd" } };
  const identity = { sessionId: "fixture", rootSessionId: "fixture", source: "main" };
  const direct = normalize({ ...base, result }, "fixture.jsonl", identity, [], () => ({ summary: "fixture" }));
  const deferred = normalize({ ...base, result: compactHanaResult(result) }, "fixture.jsonl", identity, [], () => ({ summary: "fixture" }));
  assert.equal(deferred.output, direct.output.slice(-500));
  assert.equal(deferred.hostOutputTruncated, true);
  for (const key of ["shell", "exitCode", "processId", "terminalId", "taskId", "durationMs"]) assert.equal(deferred[key], direct[key], key);
});

test("0.8.0 old Hook files are shortened on disk without changing their retention time", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "commandlens-080-"));
  assert.equal(path.dirname(root), path.resolve(tmpdir()));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = path.join(root, "claude");
  await mkdir(folder);
  const digest = (value) => createHash("sha256").update(value).digest("hex");
  const file = path.join(folder, `${digest("fixture")}-${digest("one")}.end.json`);
  await writeFile(file, JSON.stringify(event("command.exited", { output: "x".repeat(1496) + "tail", rawCommand: "pwd", shell: "bash", exitCode: 0, hostOutputTruncated: true })));
  const before = await stat(file);
  const script = 'const {recentCommands} = await import("./integrations/hooks/store.mjs"); console.log(JSON.stringify(await recentCommands("claude", "fixture")));';
  const records = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", script], { cwd: new URL("../", import.meta.url), env: { ...process.env, COMMANDLENS_DATA_DIR: root }, encoding: "utf8" }));
  assert.equal(records[0].output.length, 500);
  const saved = JSON.parse(await readFile(file, "utf8"));
  assert.equal(saved.output, "x".repeat(496) + "tail");
  assert.equal(saved.hostOutputTruncated, true);
  assert.ok(Math.abs((await stat(file)).mtimeMs - before.mtimeMs) < 1);
});

test("0.8.0 new Hook output files preserve host truncation and the terminal shows recent rows oldest first", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "commandlens-hook-080-"));
  assert.equal(path.dirname(root), path.resolve(tmpdir()));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = `const {saveEvent,recentCommands} = await import('./integrations/hooks/store.mjs');
    for (let i=0;i<5;i++) await saveEvent('claude', {schemaVersion:1,type:'command.exited',sessionId:'fixture',rootSessionId:'fixture',commandId:String(i),rawCommand:'echo row'+i,shell:'bash',startedAt:Date.now()-1000+i,exitCode:0,output:'x'.repeat(i===4?501:499),hostOutputTruncated:i===3});
    console.log(JSON.stringify(await recentCommands('claude','fixture')));`;
  const env = { ...process.env, COMMANDLENS_DATA_DIR: root, COLUMNS: "100", LINES: "15" };
  const records = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", script], { cwd: new URL("../", import.meta.url), env, encoding: "utf8" }));
  assert.equal(records.at(-1).output.length, 500);
  assert.equal(records.at(-2).hostOutputTruncated, true);
  const lines = execFileSync(process.execPath, [new URL("../integrations/hooks/statusline.mjs", import.meta.url).pathname.replace(/^\/(\w:)/, "$1")], { env, input: '{"session_id":"fixture"}', encoding: "utf8" }).trim().split("\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0], /row2/);
  assert.match(lines[1], /row3/);
  assert.match(lines[2], /row4/);
});

test("0.8.0 Codex transcript completion and DSH output obey the same tail limit", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "commandlens-transcript-080-"));
  assert.equal(path.dirname(root), path.resolve(tmpdir()));
  t.after(() => rm(root, { recursive: true, force: true }));
  const transcript = path.join(root, "rollout-test-fixture.jsonl");
  const output = "x".repeat(1496) + "tail";
  await writeFile(transcript, JSON.stringify({ type: "event_msg", payload: { type: "item_completed", thread_id: "fixture", completed_at_ms: Date.now(), item: { type: "CommandExecution", id: "one", command: ["pwsh", "-Command", "pwd"], status: "completed", exit_code: 0, aggregated_output: output } } }) + "\n");
  const events = await enrichCodexEvents([event("command.submitted", { transcriptPath: transcript, rawCommand: "pwd" })], "fixture");
  const [codex] = commandRecords("fixture", events, rules);
  const entries = [
    { event: { type: "tool/call", time: Date.now(), data: { name: "pwsh", callId: "one", arguments: '{"command":"pwd"}' } } },
    { event: { type: "tool/result", time: Date.now(), data: { message: { source: { callId: "one" }, content: [{ type: "text", text: output }] } } } },
  ];
  const [dsh] = commandRecords("fixture", fromDsh("fixture", entries), rules);
  for (const record of [codex, dsh]) {
    assert.equal(record.output, output.slice(-500));
    assert.ok(record.outputTruncated || record.hostOutputTruncated);
  }
  assert.equal(codex.exitCode, 0);
  assert.equal(dsh.status, "unknown");
});
