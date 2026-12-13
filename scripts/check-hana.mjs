import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import app from "../dist/command-lens/index.js";

await mkdir(path.resolve(".local"), {recursive:true});
const dataDir = await mkdtemp(path.resolve(".local/hana-100-"));
const paths = { a: "fixture/a.jsonl", b: "fixture/b.jsonl", child: "fixture/child.jsonl" };
const routes = new Map();
const storage = new Map();
const oldRule = { id: "ps-get-content", shell: "powershell", command: "Get-Content", summary: "测试规则替换" };
const legacyPath = join(dataDir, "rules", "user-rules.md");
await mkdir(join(dataDir, "rules"));
await writeFile(legacyPath, "invalid legacy JSON");
const oldRows = ["old-record", "old-clipped", "old-shell-unknown"].map((commandId, index) => ({
  id: "a\u0000" + commandId, commandId, rootSessionId: "a", sessionId: "a", sequence: index + 1,
  shell: index === 2 ? "auto" : "pwsh", commandTruncated: index === 1, command: "ping 127.0.0.1",
  startedAt: Date.now() - 5000, revision: index + 1, status: "succeeded", exitCode: 0,
  ruleVersion: 1, explanation: { summary: "旧摘要", details: [], ruleVersion: 1 },
}));
storage.set("commandlens.state.v1", { version: 1, customRules: [oldRule], records: oldRows });
let observe;
let permitted = true;
let tasks = [];
let networkCalls = 0;
const receipt = () => ({ ready: Promise.resolve(), disposeAsync: async () => {} });
await app.apply({
  dataDir,
  network: { fetch: async url => {
    assert.equal(url, "https://api.github.com/repos/TaugXn/CommandLens/releases/latest");
    networkCalls++;
    return new Response("", { status: 429 });
  } },
  models: {}, tools: {}, hooks: {}, media: {}, providers: {},
  storage: { global: {
    get: (key, fallback) => storage.has(key) ? structuredClone(storage.get(key)) : fallback,
    set: (key, value) => storage.set(key, structuredClone(value)),
  }},
  bus: {
    request: (verb, input) => {
      if (verb === "app:capabilities") return {capabilities: [{capability: "app/sessions.read", status: permitted ? "always" : "denied"}]};
      if (verb === "session:get" && permitted && paths[input.sessionId]) return {session: {sessionId: input.sessionId, path: paths[input.sessionId], title: input.sessionId}};
      throw new Error("Synthetic permission denied");
    },
    subscribe: callback => { observe = callback; return receipt(); },
  },
  routes: {register: register => { register({
    get: (path, handler) => routes.set("GET " + path, handler),
    post: (path, handler) => routes.set("POST " + path, handler),
  }); return receipt(); }},
  tasks: {list: () => tasks, get: (id) => tasks.find(task => task.taskId === id) ?? null},
  logger: {error: console.error, warn: console.warn, info: () => {}},
});
const route = (key, body) => routes.get(key)({
  req: { json: async () => body, query: () => undefined, header: () => undefined },
  json: (result, status = 200) => ({result, status}),
});
const bind = async id => assert.equal((await route("POST /bind", {sessionId: id, sessionPath: paths[id], title: id})).status, 200);
const snapshot = async () => (await route("GET /snapshot")).result;
const start = (where, id) => observe({type: "tool_execution_start", toolName: "exec_command", toolCallId: id, args: {cmd: "Get-Content fixture.txt", shell: "pwsh"}}, paths[where]);
const end = (where, id) => observe({type: "tool_execution_end", toolName: "exec_command", toolCallId: id, result: {content: [{type: "text", text: "fixture output"}], details: {execCommand: {exitCode: 0, shell: "pwsh"}}}}, paths[where]);
const settle = () => sleep(75);
await bind("a");
start("a", "closed-card");
end("a", "closed-card");
start("a", "finishes-after-switch");
start("a", "long-unpolled");
observe({type:"tool_execution_end", toolName:"exec_command", toolCallId:"long-unpolled", result:{details:{execCommand:{processId:"terminal-fixture",ok:true},backgroundTask:{taskId:"terminal-task"}}}}, paths.a);
start("child", "late-child");
end("child", "late-child");
await settle();
assert.equal((await snapshot()).records.length, 6);
tasks = [
  {type: "subagent", taskId: "fixture-child-task", parentSessionId: "a", parentSessionPath: paths.a, metadata: {sessionId: "child", sessionPath: paths.child}},
  {type:"terminal-command", taskId:"terminal-task", metadata:{terminalId:"terminal-fixture",sessionPath:paths.a}, result:{exitCode:3,outputTail:"fixture tail"}},
];
await sleep(5100);
const beforeSwitch = await snapshot();
assert.equal(beforeSwitch.records.find(record => record.commandId === "late-child")?.source, "child");
assert.equal(beforeSwitch.records.find(record => record.commandId === "long-unpolled")?.exitCode, 3);
await bind("b");
start("a", "should-not-record-inactive");
end("a", "should-not-record-inactive");
end("a", "finishes-after-switch");
start("b", "only-in-b");
end("b", "only-in-b");
await settle();
assert.deepEqual((await snapshot()).records.map(record => record.commandId), ["only-in-b"]);
await bind("a");
const afterSwitch = await snapshot();
assert.equal(afterSwitch.records.find(record => record.commandId === "finishes-after-switch")?.status, "succeeded");
assert.ok(!afterSwitch.records.some(record => record.commandId === "should-not-record-inactive"));
assert.equal((await route("POST /rules/open-custom")).status, 422);
assert.match((await snapshot()).ruleError, /user-rules.md/);
assert.equal((await snapshot()).records.find(record => record.commandId === "old-record").explanation.summary, "旧摘要");
const legacyText = "# 旧规则\n```json\n" + JSON.stringify({ version: 1, rules: [oldRule] }) + "\n```\n旧笔记";
await writeFile(legacyPath, legacyText);
assert.equal((await route("POST /rules/reload")).status, 200);
assert.equal(await readFile(legacyPath, "utf8"), legacyText);
const rulesPath = (await route("POST /rules/open-custom")).result.path;
assert.equal(rulesPath, join(dataDir, "rules", "custom.md"));
const defaultPath = (await route("POST /rules/open-builtin")).result.path;
assert.equal(defaultPath, join(dataDir, "rules", "builtin.md"));
assert.match(await readFile(rulesPath, "utf8"), /旧笔记/);
const {records: migratedRecords} = await snapshot();
const migrated = migratedRecords.find(record => record.commandId === "old-record");
assert.equal(migrated.explanation.summary, "检查 能否连接 127.0.0.1");
assert.equal(migrated.ruleVersion, 11);
assert.equal(migrated.status, "succeeded");
assert.equal(migrated.exitCode, 0);
assert.equal(migratedRecords.find(record => record.commandId === "old-clipped").explanation.summary, "旧摘要");
assert.equal(migratedRecords.find(record => record.commandId === "old-shell-unknown").explanation.summary, "旧摘要");
const defaultText = await readFile(defaultPath, "utf8");
await writeFile(defaultPath, defaultText.replace(/"rules": \[[\s\S]*\]/, '"rules": []'));
assert.equal((await route("POST /rules/reload")).result.count, 1);
assert.match((await snapshot()).records.find(record => record.commandId === "old-record").explanation.summaryLines[0], /词典未定义/);
await writeFile(defaultPath, defaultText);
assert.equal((await route("POST /rules/reload")).result.count, 223);
await writeFile(rulesPath, "broken");
assert.equal((await route("POST /rules/reload")).status, 422);
start("a", "custom-rule-retained");
await settle();
assert.equal((await snapshot()).records.find(record => record.commandId === "custom-rule-retained")?.explanation.summary, "测试规则替换，路径「fixture.txt」");
permitted = false;
assert.notEqual((await route("POST /bind", {sessionId: "b", sessionPath: paths.b})).status, 200);
const actualNow = Date.now;
Date.now = () => actualNow() + 20_000;
try { await sleep(5100); } finally { Date.now = actualNow; }
start("a", "should-not-record-revoked");
await settle();
const saved = storage.get("commandlens.state.v1");
assert.ok(!saved.records.some(record => record.commandId === "should-not-record-revoked"));
console.log("Backend QA passed: closed card capture, late child, unpolled exit, switch while running, custom rule rollback, denied and revoked grants.");

const stateBeforeClear = await readFile(rulesPath, "utf8");
assert.equal((await route("POST /clear")).status, 200);
assert.equal((await snapshot()).records.length, 0);
assert.equal(await readFile(rulesPath, "utf8"), stateBeforeClear);
console.log("V2 QA passed: legacy recovery, existing summaries migration, clipped/unknown records retained, rules survive clearing.");


assert.equal(networkCalls, 0);
assert.equal((await route("POST /updates", { action: "install", version: "1.3.1", path: "other" })).status, 400);
assert.equal((await route("POST /updates", { action: "auto" })).result.busy, true);
let result;
do {
  await sleep(20);
  result = (await route("POST /updates", { action: "status" })).result;
} while (result.busy);
assert.deepEqual(result, {});
assert.deepEqual((await route("POST /updates", { action: "auto" })).result, {});
assert.equal(networkCalls, 1);
