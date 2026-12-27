import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const now = Date.now();
const native = (sessionId, commandId, rawCommand, extra = {}) => ({
  timestamp: new Date(now).toISOString(), type: "event_msg", payload: {
    type: "item_completed", thread_id: sessionId, started_at_ms: now - 2000, completed_at_ms: now - 1000,
    item: { type: "CommandExecution", id: commandId, command: ["pwsh.exe", "-Command", rawCommand],
      cwd: "file:///E:/fixture", status: "completed", exit_code: 0, aggregated_output: "x".repeat(1496) + "tail", duration: { secs: 1, nanos: 500_000_000 }, ...extra },
  },
});

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "commandlens-discovery-"));
  assert.equal(path.dirname(root), path.resolve(tmpdir()));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sessions = path.join(root, "codex-home", "sessions", "2026", "01", "01");
  await mkdir(sessions, { recursive: true });
  const env = { ...process.env, CODEX_HOME: path.join(root, "codex-home"), COMMANDLENS_DATA_DIR: path.join(root, "data") };
  const transcript = async (id, entries) => {
    const file = path.join(sessions, `rollout-fixture-${id}.jsonl`);
    await writeFile(file, [JSON.stringify({ type: "session_meta", payload: { id, cwd: "E:\\fixture" } }), ...entries.map(JSON.stringify)].join("\n") + "\n{");
    return file;
  };
  const run = (code) => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", `const store=await import('./integrations/hooks/store.mjs'); ${code}`], { cwd: new URL("../", import.meta.url), env, encoding: "utf8" }));
  return { root, env, transcript, run };
}

test("Codex discovers a code-mode session and real commands without any Hook files", async (t) => {
  const { transcript, run } = await fixture(t);
  await transcript("current", [native("current", "exec-one", "Get-Location")]);
  const { sessions, records } = run("console.log(JSON.stringify({sessions:await store.recentCodexSessions(),records:await store.recentCommands('codex','current')}));");
  assert.deepEqual(sessions.map(({ id }) => id), ["current"]);
  assert.equal(sessions[0].workdir, "E:\\fixture");
  assert.equal(sessions[0].updatedAt, now - 1000);
  assert.equal(records.length, 1);
  assert.equal(records[0].fullCommand, "Get-Location");
  assert.equal(records[0].explanation.summary, "查看 当前所在文件夹");
  assert.equal(records[0].exitCode, 0);
  assert.equal(records[0].output.length, 500);
  assert.ok(records[0].output.endsWith("tail"));
  assert.ok(records[0].outputTruncated || records[0].hostOutputTruncated);
  assert.equal(records[0].startedAt, now - 2000);
  assert.equal(records[0].durationMs, 1500);
});

test("Codex discovery preserves earlier commands beyond a two-megabyte log tail and separates sessions", async (t) => {
  const { transcript, run } = await fixture(t);
  await transcript("current", [native("current", "first", "Get-Location"), { type: "response_item", payload: { type: "message", content: "x".repeat(2_100_000) } }, native("other", "foreign", "exit 99"), native("current", "last", "git status")]);
  await transcript("empty", [{ type: "response_item", payload: { type: "custom_tool_call", name: "exec", input: 'text("no shell command");' } }]);
  const { sessions, records } = run("console.log(JSON.stringify({sessions:await store.recentCodexSessions(),records:await store.recentCommands('codex','current')}));");
  assert.deepEqual(sessions.map(({ id }) => id), ["current"]);
  assert.deepEqual(records.map(({ commandId }) => commandId), ["first", "last"]);
});

test("Codex native discovery deduplicates Hook records and preserves Hook-only sessions", async (t) => {
  const { transcript, run } = await fixture(t);
  const file = await transcript("current", [native("current", "same", "Get-Location")]);
  const code = `await store.saveEvent('codex',{schemaVersion:1,type:'command.submitted',sessionId:'current',rootSessionId:'current',commandId:'same',rawCommand:'Get-Location',startedAt:${now - 3000},transcriptPath:${JSON.stringify(file)}});
    await store.saveEvent('codex',{schemaVersion:1,type:'command.exited',sessionId:'hook-only',rootSessionId:'hook-only',commandId:'same',rawCommand:'pwd',shell:'bash',exitCode:0});
    console.log(JSON.stringify({sessions:await store.recentCodexSessions(),records:await store.recentCommands('codex','current')}));`;
  const { sessions, records } = run(code);
  assert.deepEqual(sessions.map(({ id }) => id).sort(), ["current", "hook-only"]);
  assert.equal(records.length, 1);
  assert.equal(records[0].exitCode, 0);
});

test("clearing native-only Codex records survives refresh and restart without restoring host history", async (t) => {
  const { transcript, run } = await fixture(t);
  const first = native("current", "old", "Get-Location");
  const file = await transcript("current", [first]);
  await transcript("other", [native("other", "other", "git status")]);
  const source = await readFile(file, "utf8");
  run("await store.clearRecords('codex','current'); console.log(true);");
  const cleared = run("console.log(JSON.stringify({sessions:await store.recentCodexSessions(),records:await store.recentCommands('codex','current')}));");
  assert.deepEqual(cleared.sessions.map(({ id }) => id), ["other"]);
  assert.deepEqual(cleared.records, []);
  assert.equal(await readFile(file, "utf8"), source);
  await transcript("current", [first, native("current", "new", "Get-PSDrive")]);
  assert.deepEqual(run("console.log(JSON.stringify((await store.recentCommands('codex','current')).map(r=>r.commandId)));").sort(), ["new"]);
  run("await store.clearRecords('codex'); console.log(true);");
  assert.deepEqual(run("console.log(JSON.stringify(await store.recentCodexSessions()));"), []);
});

test("expired native records and finished tools without an exit code keep their correct semantics", async (t) => {
  const { transcript, run } = await fixture(t);
  const expired = native("old", "old", "pwd");
  expired.payload.started_at_ms = now - 8 * 24 * 60 * 60 * 1000;
  expired.payload.completed_at_ms = expired.payload.started_at_ms + 1000;
  await transcript("old", [expired]);
  await transcript("current", [native("current", "unknown", "pwd", { exit_code: null, status: "completed" })]);
  const result = run("console.log(JSON.stringify({sessions:await store.recentCodexSessions(),records:await store.recentCommands('codex','current')}));");
  assert.deepEqual(result.sessions.map(({ id }) => id), ["current"]);
  assert.equal(result.records[0].status, "unknown");
  assert.equal(result.records[0].exitCode, null);
});

test("a Hook start resolves to unknown when its native completion has no exit evidence", async (t) => {
  const { transcript, run } = await fixture(t);
  await transcript("current", [native("current", "same", "pwd", { exit_code: null })]);
  const [record] = run(`await store.saveEvent('codex',{schemaVersion:1,type:'command.submitted',sessionId:'current',rootSessionId:'current',commandId:'same',rawCommand:'pwd',startedAt:${now - 2000}}); console.log(JSON.stringify(await store.recentCommands('codex','current')));`);
  assert.equal(record.status, "unknown");
  assert.equal(record.exitCode, null);
});

test("native running records update in place when the transcript grows", async (t) => {
  const { transcript, run } = await fixture(t);
  const started = native("current", "same", "Get-Location", { status: "in_progress", exit_code: null, process_id: "process" });
  started.payload.type = "item_started";
  const file = await transcript("current", [started]);
  const complete = native("current", "same", "Get-Location", { status: "failed", exit_code: 7 });
  const contents = JSON.stringify({ type: "session_meta", payload: { id: "current", cwd: "E:\\fixture" } }) + "\n" + JSON.stringify(complete) + "\n";
  const result = run(`const before=await store.recentCommands('codex','current'); await (await import('node:fs/promises')).writeFile(${JSON.stringify(file)},${JSON.stringify(contents)}); console.log(JSON.stringify({before,after:await store.recentCommands('codex','current')}));`);
  assert.equal(result.before[0].status, "running");
  assert.equal(result.after[0].status, "failed");
  assert.equal(result.after[0].exitCode, 7);
  assert.equal(result.after[0].id, result.before[0].id);
  assert.equal(result.after[0].startedAt, result.before[0].startedAt);
});

test("the actual MCP panel lists and reads a native-only session", async (t) => {
  const { transcript, env } = await fixture(t);
  await transcript("current", [native("current", "one", "Get-Location")]);
  const request = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "read_panel", arguments: { sessionId: "current" } } }) + "\n";
  const response = JSON.parse(execFileSync(process.execPath, ["integrations/codex-mcp.mjs"], { cwd: new URL("../", import.meta.url), env, input: request, encoding: "utf8" }));
  assert.deepEqual(response.result._meta.sessions.map(({ id }) => id), ["current"]);
  assert.equal(response.result._meta.records.length, 1);
  assert.equal(response.result._meta.records[0].command, "Get-Location");
  assert.equal(response.result._meta.records[0].status, "成功");
  assert.equal(response.result._meta.records[0].output.length, 500);
  assert.deepEqual(response.result.content, []);
});

test("P01 request snapshot isolates append, observes clear and retries failed discovery",async t=>{
  const { transcript,run } = await fixture(t);
  const file = await transcript("current",[native("current","one","echo old")]);
  const next = JSON.stringify(native("current","two","echo new"));
  const result = run(`
    const {codexTranscripts} = await import("./integrations/hooks/codex-transcript.mjs");
    const {appendFile} = await import("node:fs/promises");
    let scans = 0, scan;
    const discover = () => scan ??= (++scans,codexTranscripts("current"));
    const detail = () => store.recentCommands("codex","current",[],discover);
    const list = await store.recentCodexSessions(discover);
    await appendFile(${JSON.stringify(file)},${JSON.stringify(next.slice(1)+"\n")});
    const before = await detail();
    scan = null;
    const after = await detail();
    await store.clearRecords("codex","current");
    const cleared = await detail();
    const failed = await store.recentCodexSessions(async()=>{throw Error("fixture")}).catch(e=>e.message);
    console.log(JSON.stringify([list.length,before.length,after.length,cleared.length,scans,failed,(await store.recentCodexSessions()).length]));
  `);
  assert.deepEqual(result,[1,1,2,0,2,"fixture",0]);
});
