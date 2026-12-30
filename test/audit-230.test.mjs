import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerHooks } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
import { explainCommand, parseRuleMarkdown } from "../app/src/core/explain.mjs";
import { fromDsh } from "../integrations/dsh/events.mjs";
import { commandRecords } from "../integrations/records.mjs";

const dir = mkdtempSync(join(tmpdir(), "lens-230-"));
test.after(() => rmSync(dir, { recursive: true, force: true }));
process.env.COMMANDLENS_DATA_DIR = dir;
const { saveEvent } = await import("../integrations/hooks/store.mjs");

test("branch writes, ambiguous options and fixed previews agree across title and effects", () => {
  const rules = parseRuleMarkdown(readFileSync(new URL("../app/rules/builtin.md", import.meta.url), "utf8"), "built-in");
  for (const [args, verb] of [["-f topic HEAD","强制更新"],["-D -q old","删除"],["--delete --force old","删除"],
    ["-C old copy","复制"],["--unrecognized x","无法判断"]]) {
    const result = explainCommand("git branch " + args, "bash", rules);
    assert.equal(result.label, verb);
    assert.match(result.summaryLines.join(""), new RegExp(verb));
    assert.match(result.effects.join(""), /更改/);
  }
  for (const [cmd, shell] of [["git push --dry-run --force origin main","bash"],["Move-Item a b -Force -WhatIf","pwsh"]]) {
    const result = explainCommand(cmd, shell, rules);
    assert.match(result.label, /模拟/);
    assert.doesNotMatch(result.title, /可能覆盖/);
  }
});

test("DSH pairs early results only with unique calls", () => {
  const call = { type: "tool/call", data: { name: "bash", arguments: '{"command":"git status"}', callId: "1" } };
  const result = { type: "tool/result", data: { message: { source: { callId: "1" }, content: [] } } };
  const exit = { type: "plugin:command-lens/exit", data: { callId: "1", exitCode: 0 } };
  const status = (...events) => commandRecords("s", fromDsh("s", events.map(event => ({ event: { ...event, time: Date.now() } }))), [])[0].status;
  assert.equal(status(result, call, exit), "succeeded");
  assert.equal(status(call, result, exit, call), "unknown");
});

for (const host of ["codex", "claude"]) test(host + " concurrent results preserve explicit outcomes and omit file contents", async () => {
  const base = { sessionId: "s", commandId: "cmd", rawCommand: "echo ok", endedAt: Date.now() };
  const save = event => saveEvent(host, { ...base, ...event });
  const weak = { type: "command.unknown", output: "tail" };
  await Promise.all([save(weak), save({ type: "command.exited", exitCode: 7 }), save(weak)]);
  const file = { type: "command.exited", commandId: "file", kind: "file", toolName: "write", rawCommand: "PRIVATE", output: "PRIVATE" };
  await save({ ...file, toolStatus: "rejected" });
  await save({ ...file, toolStatus: "unknown" });
  const folder = join(dir, host);
  const rows = readdirSync(folder).map(name => JSON.parse(readFileSync(join(folder, name), "utf8")));
  assert.equal(rows.length, 2);
  assert.doesNotMatch(JSON.stringify(rows), /PRIVATE/);
  assert.equal(rows.find(r => r.commandId === "file").toolStatus, "rejected");
  const cmd = rows.find(r => r.commandId === "cmd");
  assert.equal(cmd.exitCode, 7);
  assert.equal(cmd.output, "tail");
});

test("Hana coalesces output, commits clears only after saving and requires rebind", async t => {
  const hook = registerHooks({ resolve(s,c,next) {
    return s.includes("sdk/app-contract") ? { shortCircuit: true, url: "data:text/javascript,export const defineApp=x=>x" } : next(s,c);
  } });
  t.after(() => hook.deregister());
  const app = (await import("../app/index.js")).default;
  const routes = {}, logs = [], writes = [];
  const route = (key, fn) => routes[key] = fn;
  const req = (key, sessionId = "A") => routes["/" + key]({ req: { json: async () => ({ sessionId }), query: () => undefined }, json: (body, status) => ({ ...body, status }) });
  let emit, fail = false, grant = true;
  const saved = () => writes.at(-1);
  await app({
    dataDir: dir, routes: { register: f => f({ get: route, post: route }) },
    storage: { global: { get: () => null, set: async (k, v) => {
      await wait(4);
      if (fail) throw Error("PRIVATE");
      writes.push(v);
    } } },
    tasks: { list: async () => [] },
    capabilities: { get: async () => ({ capabilities: [{ capability: "app/sessions.read", status: grant ? "always" : "denied" }] }) },
    bus: { subscribe: f => { emit = f; }, request: async (k, {sessionId}) => ({ session: { sessionId, path: "/" + sessionId } }) },
    logger: { info() {}, error: (...args) => logs.push(args) },
  });
  const send = (phase, id, stdout) => emit({ type: "tool_execution_" + phase, toolName: "exec_command", toolCallId: id,
    args: { cmd: "echo demo" }, [phase === "update" ? "partialResult" : "result"]: { details: { execCommand: { stdout, exitCode: phase === "end" ? 0 : undefined } } } }, "/A");
  await req("bind");
  writes.length = 0;
  send("start", "x");
  for (let n = 0; n < 20; n++) send("update", "x", "chunk" + n);
  send("end", "x", "done");
  await req("bind");
  await req("rules/reload");
  assert.equal(writes.length, 2);
  assert.equal(saved().records[0].output, "done");
  fail = true;
  assert.equal((await req("clear")).status, 500);
  assert.equal((await req("snapshot")).records.length, 1);
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE/);
  fail = false;
  grant = false;
  assert.equal((await req("bind", "B")).status, 403);
  grant = true;
  send("start", "ignored");
  await req("bind");
  assert.deepEqual(saved().records.map(r => r.commandId), ["x"]);
  send("start", "y");
  send("update", "y", "partial");
  await req("clear");
  await wait(125);
  assert.deepEqual(saved().records, []);
});
