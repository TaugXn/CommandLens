import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";
import test from "node:test";
import { commandRecords, panelRecord } from "../integrations/records.mjs";
import { fromDsh } from "../integrations/dsh/events.mjs";
import { renderCommandBox } from "../integrations/panel/command-box.mjs";

const nativeSource = (await readFile(new URL("../integrations/panel/codex.js", import.meta.url), "utf8")).replace(/^import .*;\r?\n/gm, "");
const browserSource = (await readFile(new URL("../integrations/panel/panel.js", import.meta.url), "utf8")).replace(/^import .*;\r?\n/gm, "");
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

function nativePanel() {
  const timers = new Map(), elements = new Map(), handlers = new Map(), reads = [];
  let timerId = 0, renders = 0, defer = false;
  let sessions = [], records = new Map();
  for (const id of ["session", "refresh", "status", "records"]) elements.set(id, {
    value: "", disabled: true, textContent: "", rows: [], events: new Map(),
    replaceChildren(...children) { this.children = children; },
    addEventListener(name, handler) { this.events.set(name, handler); },
  });
  const window = {
    addEventListener(name, handler) { handlers.set(name, handler); },
    parent: { postMessage(request) {
      if (request.id === undefined || !request.method) return;
      const respond = (result, error) => handlers.get("message")({ source: window.parent, data: { jsonrpc: "2.0", id: request.id, result, error } });
      if (request.method === "ui/initialize") queueMicrotask(() => respond({}));
      else {
        const session = request.params.arguments.sessionId;
        reads.push({ session, respond });
        if (!defer) queueMicrotask(() => respond({ _meta: { sessions, records: records.get(session) ?? [] } }));
      }
    } },
  };
  new Script(nativeSource).runInNewContext({ window, document: { getElementById: (id) => elements.get(id) },
    Option: function(text, value) { this.text = text; this.value = value; },
    setTimeout: (callback, delay) => { timers.set(++timerId, { callback, delay }); return timerId; }, clearTimeout: (id) => timers.delete(id),
    replaceRecordList: (list, rows) => { list.rows = rows; renders++; },
  });
  return {
    elements, reads, timers, get renders() { return renders; },
    setData(nextSessions, nextRecords) { sessions = nextSessions; records = nextRecords; },
    setDeferred(value) { defer = value; },
    async tick() {
      const next = [...timers].find(([, timer]) => timer.delay === 1000);
      assert.ok(next, "the native panel must schedule its next automatic refresh");
      timers.delete(next[0]); next[1].callback(); await settle();
    },
    async select(value) { elements.get("session").value = value; elements.get("session").events.get("change")(); await settle(); },
    close(method = "beforeunload") {
      if (method === "beforeunload") handlers.get(method)?.();
      else handlers.get("message")({ source: window.parent, data: { jsonrpc: "2.0", id: 100, method } });
    },
  };
}

test("Codex native panel automatically discovers sessions and appends commands/files without clicking refresh", async () => {
  const panel = nativePanel(); await settle();
  panel.setData([{ id: "chat", updatedAt: 1 }], new Map([["chat", [{ id: "command", status: "已提交" }]]]));
  await panel.tick();
  assert.equal(panel.elements.get("session").disabled, false);
  await panel.select("chat");
  assert.equal(panel.elements.get("records").rows.length, 1);
  panel.setData([{ id: "chat", updatedAt: 2 }], new Map([["chat", [{ id: "command", status: "成功" }, { id: "file", kind: "file", status: "成功" }]]]));
  await panel.tick();
  assert.equal(panel.elements.get("records").rows.length, 2);
  assert.equal(panel.elements.get("records").rows[0].status, "成功");
  const renders = panel.renders;
  await panel.tick();
  assert.equal(panel.renders, renders, "unchanged polling must keep the existing DOM");
});

test("automatic refresh waits for a slow read, retries failure and preserves the current status while reading", async () => {
  const panel = nativePanel(); await settle();
  panel.setData([{ id: "chat", updatedAt: 1 }], new Map([["chat", [{ id: "one" }]]]));
  await panel.select("chat");
  panel.setDeferred(true);
  const previousStatus = panel.elements.get("status").textContent;
  await panel.tick();
  assert.equal(panel.elements.get("status").textContent, previousStatus);
  assert.equal([...panel.timers.values()].filter((timer) => timer.delay === 1000).length, 0);
  panel.reads.at(-1).respond(undefined, { message: "temporary error" }); await settle();
  panel.setDeferred(false);
  await panel.tick();
  assert.equal(panel.elements.get("records").rows.length, 1);
  assert.equal(panel.elements.get("status").textContent, "");
});

test("background polling leaves the refresh button stable and manual refresh shows busy state", async () => {
  const panel = nativePanel(); await settle();
  const button = panel.elements.get("refresh");
  let disabled = button.disabled;
  const changes = [];
  Object.defineProperty(button, "disabled", { get: () => disabled, set: (value) => { changes.push(value); disabled = value; } });
  panel.setDeferred(true);
  await panel.tick();
  assert.equal(button.disabled, false);
  assert.deepEqual(changes, [], "automatic reads must not toggle the button");
  panel.reads.at(-1).respond({ _meta: { sessions: [], records: [] } }); await settle();
  assert.deepEqual(changes, []);
  const manual = button.onclick();
  assert.equal(button.disabled, true);
  panel.reads.at(-1).respond({ _meta: { sessions: [], records: [] } });
  await manual;
  assert.deepEqual(changes, [true, false]);
});

test("a session switch discards an old automatic response and leaves only one refresh timer", async () => {
  const panel = nativePanel(); await settle();
  const sessions = [{ id: "first", updatedAt: 1 }, { id: "second", updatedAt: 1 }];
  panel.setData(sessions, new Map([["first", [{ id: "old" }]], ["second", [{ id: "new" }]]]));
  await panel.select("first"); panel.setDeferred(true); await panel.tick();
  const old = panel.reads.at(-1);
  panel.setDeferred(false); await panel.select("second");
  old.respond({ _meta: { sessions, records: [{ id: "stale" }] } }); await settle();
  assert.equal(panel.elements.get("records").rows[0].id, "new");
  assert.equal([...panel.timers.values()].filter((timer) => timer.delay === 1000).length, 1);
});

for (const close of ["beforeunload", "ui/resource-teardown"]) test(`Codex polling stops on ${close}`, async () => {
  const panel = nativePanel(); await settle(); panel.close(close); await settle();
  assert.equal(panel.timers.size, 0);
});

test("Codex request timeouts schedule a retry instead of accumulating concurrent polls", async () => {
  const panel = nativePanel(); await settle(); panel.setDeferred(true); await panel.tick();
  const timeout = [...panel.timers].find(([, timer]) => timer.delay === 30000);
  assert.ok(timeout); panel.timers.delete(timeout[0]); timeout[1].callback(); await settle();
  assert.equal([...panel.timers.values()].filter((timer) => timer.delay === 1000).length, 1);
  panel.setDeferred(false); await panel.tick();
  assert.equal(panel.elements.get("refresh").disabled, false);
});

test("closing Codex while a refresh is pending cancels its timer and ignores late data", async () => {
  const panel = nativePanel(); await settle(); panel.setDeferred(true); await panel.tick();
  const pending = panel.reads.at(-1); panel.close(); await settle();
  pending.respond({ _meta: { sessions: [], records: [{ id: "late" }] } }); await settle();
  assert.equal(panel.timers.size, 0);
  assert.equal(panel.elements.get("records").rows.length, 0);
});

test("Claude/Codex browser panel already polls and updates appended records", async () => {
  const list = { rows: [], get childElementCount() { return this.rows.length; } }, status = { textContent: "" };
  let rows = [], next, renders = 0;
  new Script(browserSource).runInNewContext({
    window: { location: { search: "?session=fixture" } }, document: { querySelector: () => ({dataset:{host:"codex"}}), getElementById: (id) => id === "records" ? list : status },
    fetch: async () => ({ ok: true, text: async () => JSON.stringify(rows) }),
    setTimeout: (callback, delay) => { assert.equal(delay, 1000); next = callback; },
    replaceRecordList: (target, value) => { target.rows = value; renders++; },
  });
  await settle(); rows = [{ id: "command" }, { id: "file", kind: "file" }];
  await next(); assert.equal(list.rows.length, 2);
  const previous = renders; await next(); assert.equal(renders, previous);
});

test("DSH event subscription redraws new commands, file calls and completed statuses", async () => {
  let snapshot = { entries: [] }, listener, Panel, tree;
  const store = { getSnapshot: () => snapshot, subscribe: (callback) => { listener = callback; return () => {}; } };
  const React = { createElement: (tag, props, ...children) => ({ tag, props, children }), useMemo: (fn) => fn(), useRef: () => ({ current: null }), useLayoutEffect() {},
    useSyncExternalStore: (subscribe, getSnapshot) => { subscribe(() => { tree = Panel({ sessionId: "chat", eventSource: store }); }); return getSnapshot(); } };
  const source = await readFile(new URL("../integrations/dsh/client.mjs", import.meta.url), "utf8");
  const plugin = new Script(source + "\nsidebarPlugin(React, []);").runInNewContext({ React, commandRecords, fromDsh, panelRecord, renderCommandBox });
  plugin.apply({ sidebarRightTabs: { register() {} }, slots: { inject: (slot, callback) => callback(), register: (options, component) => { Panel = component; } } });
  tree = Panel({ sessionId: "chat", eventSource: store });
  assert.match(JSON.stringify(tree), /当前会话暂无记录/);
  const time = Date.now();
  const command = { event: { type: "tool/call", time, data: { name: "bash", callId: "one", arguments: '{"command":"pwd"}' } } };
  const file = { event: { type: "tool/call", time: time + 1, data: { name: "write", callId: "two", arguments: '{"file_path":"new.txt","content":"new"}' } } };
  snapshot = { entries: [command, file] }; listener();
  assert.equal(tree.tag, "ol"); assert.match(JSON.stringify(tree), /已提交/); assert.match(JSON.stringify(tree), /new.txt/);
  const complete = { event: { type: "tool/result", time: time + 2, data: { message: { source: { callId: "two" }, content: [], isError: false }, meta: { operation: "create" } } } };
  snapshot = { entries: [command, file, complete] }; listener();
  assert.match(JSON.stringify(tree), /成功/); assert.match(JSON.stringify(tree), /新建/);
});
