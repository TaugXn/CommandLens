import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fromHook } from "../integrations/hooks/events.mjs";

const now = Date.now();
const sessionId = "patch-fixture";
const patch = "*** Begin Patch\n*** Update File: fixture.txt\n@@\n-does not match\n+new\n*** End Patch";
const error = "apply_patch verification failed: Failed to find expected lines in E:\\fixture\\fixture.txt:\ndoes not match";
const call = (id, name = "exec", input = "arbitrary JavaScript; not parsed") => ({ timestamp: new Date(now - 2000).toISOString(), type: "response_item",
  payload: { type: "custom_tool_call", name, call_id: id, input, internal_chat_message_metadata_passthrough: { turn_id: "turn" } } });
const result = (id, output) => ({ timestamp: new Date(now - 1000).toISOString(), type: "response_item", payload: { type: "custom_tool_call_output", call_id: id, output } });
const failed = (id, message = error) => result(id, [{ type: "input_text", text: "Script failed\nWall time 0.4 seconds\nOutput:\n" }, { type: "input_text", text: "Script error:\n" + message }]);
const pre = () => fromHook("codex", { hook_event_name: "PreToolUse", session_id: sessionId, turn_id: "turn", tool_use_id: "exec-nested", tool_name: "apply_patch", cwd: "E:/fixture", tool_input: { command: patch } }, now - 1500);

async function fixture(t, entries) {
  const dir = await mkdtemp(path.join(tmpdir(), "commandlens-codex-failure-"));
  assert.equal(path.dirname(dir), path.resolve(tmpdir()));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const home = path.join(dir, "codex");
  await mkdir(path.join(home, "sessions"), { recursive: true });
  const transcript = path.join(home, "sessions", `rollout-fixture-${sessionId}.jsonl`);
  await writeFile(transcript, [{ type: "session_meta", payload: { id: sessionId, cwd: "E:/fixture" } }, ...entries].map(JSON.stringify).join("\n"));
  const env = { ...process.env, CODEX_HOME: home, COMMANDLENS_DATA_DIR: path.join(dir, "data") };
  const run = (code) => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", `import * as store from './integrations/hooks/store.mjs';${code}`], { env, encoding: "utf8" }));
  const rows = () => run(`console.log(JSON.stringify(await store.recentCommands('codex','${sessionId}')));`);
  return { run, rows, dir, transcript };
}

test("Codex apply_patch Hook reads the actual command field and preserves turn identity", () => {
  const event = pre();
  assert.ok(event);
  assert.equal(event.kind, "file");
  assert.equal(event.rawCommand, patch);
  assert.equal(event.turnId, "turn");
  assert.equal(event.fileActions[0].path, "fixture.txt");
});

test("Codex file Hooks do not label an error or an unrecognized result as success", () => {
  const base = { hook_event_name: "PostToolUse", session_id: sessionId, tool_use_id: "patch", tool_name: "apply_patch", tool_input: { command: patch } };
  assert.equal(fromHook("codex", { ...base, tool_response: error }).toolStatus, "failed");
  assert.equal(fromHook("codex", { ...base, tool_response: "Success. Updated the following files:\nM fixture.txt" }).toolStatus, "succeeded");
  assert.equal(fromHook("codex", { ...base, tool_response: "unrecognized response" }).toolStatus, "unknown");
});

test("code-mode verification failure without any Hook becomes one incomplete file record", async (t) => {
  const { rows } = await fixture(t, [call("outer"), failed("outer")]);
  const [row] = rows();
  assert.ok(row);
  assert.equal(row.kind, "file");
  assert.equal(row.status, "failed");
  assert.equal(row.fileView.count, 1);
  assert.equal(row.fileView.items[0].path, "E:\\fixture\\fixture.txt");
  assert.equal(row.fileView.incomplete, true);
  assert.match(row.command, /未提供原始补丁/);
  assert.match(row.output, /^apply_patch verification failed:/);
  assert.equal(rows().length, 1);
});

test("the real Hook start and code-mode error merge without duplicating the call or losing original", async (t) => {
  const { run, rows } = await fixture(t, [call("outer"), failed("outer")]);
  run(`await store.saveEvent('codex',${JSON.stringify(pre())});console.log(true);`);
  const records = rows();
  assert.equal(records.length, 1);
  assert.equal(records[0].commandId, "exec-nested");
  assert.equal(records[0].status, "failed");
  assert.equal(records[0].command, patch);
  assert.equal(records[0].fileView.incomplete, false);
  assert.equal(records[0].startedAt, now - 1500);
});

test("direct apply_patch failure recovers full multi-file intent from its own structured call input", async (t) => {
  const full = patch.replace("*** End Patch", "*** Add File: second.txt\n+new\n*** End Patch");
  const { rows } = await fixture(t, [call("direct", "apply_patch", full), result("direct", error)]);
  const [row] = rows();
  assert.equal(row.status, "failed");
  assert.equal(row.fileView.count, 2);
  assert.equal(row.fileView.incomplete, false);
  assert.equal(row.command, full);
});

test("direct long patches keep all file intents before clipping and mark original as incomplete", async (t) => {
  const long = "*** Begin Patch\n*** Add File: first.txt\n+" + "x".repeat(9000) + "\n*** Update File: fixture.txt\n@@\n-old\n+new\n*** End Patch";
  const { rows } = await fixture(t, [call("direct", "apply_patch", long), result("direct", error)]);
  const [row] = rows();
  assert.equal(row.fileView.count, 2);
  assert.equal(row.command.length, 8000);
  assert.equal(row.commandTruncated, true);
});

test("a delayed async Hook can correlate by turn and path without moving start past the result", async (t) => {
  const { run, rows } = await fixture(t, [call("outer"), failed("outer")]);
  run(`await store.saveEvent('codex',${JSON.stringify({ ...pre(), startedAt: now + 100 })});console.log(true);`);
  const records = rows();
  assert.equal(records.length, 1);
  assert.equal(records[0].commandId, "exec-nested");
  assert.ok(records[0].startedAt <= records[0].endedAt);
});

test("a same-path Hook from another turn cannot acquire the failed result", async (t) => {
  const { run, rows } = await fixture(t, [call("outer"), failed("outer")]);
  run(`await store.saveEvent('codex',${JSON.stringify({ ...pre(), turnId: "other-turn" })});console.log(true);`);
  const records = rows();
  assert.equal(records.find((row) => row.commandId === "exec-nested").status, "pending");
  assert.equal(records.filter((row) => row.status === "failed").length, 1);
});

test("code-mode failures without a trustworthy file path still show failure without inventing files", async (t) => {
  const { rows } = await fixture(t, [call("outer"), failed("outer", "apply_patch verification failed: invalid patch")]);
  const [row] = rows();
  assert.equal(row.status, "failed");
  assert.equal(row.fileView.count, 0);
  assert.equal(row.fileView.incomplete, true);
});

test("printed error text, unrelated script errors, orphan outputs and other tool calls do not create patch records", async (t) => {
  const { rows } = await fixture(t, [
    call("printed"), result("printed", [{ type: "input_text", text: "Script completed\nOutput:\n" + error }]),
    call("other-error"), failed("other-error", "TypeError: example"),
    failed("orphan"),
    call("different-tool", "example"), result("different-tool", error),
  ]);
  assert.deepEqual(rows(), []);
});

test("a failed batch stays one record, keeps long output tail, and clears across restart and late Hook arrival", async (t) => {
  const fullError = error + "\n" + "x".repeat(700) + "tail";
  const { run, rows } = await fixture(t, [call("outer"), failed("outer", fullError)]);
  assert.equal(rows().length, 1);
  assert.equal(rows()[0].output.length, 500);
  assert.equal(rows()[0].hostOutputTruncated, true);
  assert.equal(rows()[0].output.endsWith("tail"), true);
  run(`await store.clearRecords('codex','${sessionId}');console.log(true);`);
  assert.deepEqual(rows(), []);
  run(`await store.saveEvent('codex',${JSON.stringify(pre())});console.log(true);`);
  assert.deepEqual(rows(), []);
});
