import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";
import test from "node:test";
import { commandRecords, panelRecord } from "../integrations/records.mjs";
import { fromDsh } from "../integrations/dsh/events.mjs";
import { renderCommandBox } from "../integrations/panel/command-box.mjs";

const pollingSource = (await readFile(new URL("../app/ui/assets/polling.mjs", import.meta.url), "utf8")).replace(/^export /gm, "");
const mockUpdates = "function mountProgramUpdates(){ return { stop() {} }; }\n";
const nativeSource = mockUpdates + pollingSource + "\n" + (await readFile(new URL("../integrations/panel/codex.js", import.meta.url), "utf8")).replace(/^import .*;\r?\n/gm, "");
const browserSource = mockUpdates + pollingSource + "\n" + (await readFile(new URL("../integrations/panel/panel.js", import.meta.url), "utf8")).replace(/^import .*;\r?\n/gm, "");
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

function nativePanel(hidden = false) {
  const timers = new Map(), elements = new Map(), handlers = new Map(), reads = [];
  let timerId = 0, renders = 0, defer = false;
  let sessions = [], records = new Map();
  const document = { hidden, getElementById: (id) => elements.get(id),
    addEventListener: (name, handler) => handlers.set(name, handler), removeEventListener: (name) => handlers.delete(name) };
  for (const id of ["session", "refresh", "status", "records", "check-update"]) elements.set(id, {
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
  new Script(nativeSource).runInNewContext({ mountRuleControls: () => () => {}, window, document,
    Option: function(text, value) { this.text = text; this.value = value; },
    setTimeout: (callback, delay) => { timers.set(++timerId, { callback, delay }); return timerId; }, clearTimeout: (id) => timers.delete(id),
    replaceRecordList: (list, rows) => { list.rows = rows; renders++; },
  });
  return {
    elements, reads, timers, get renders() { return renders; },
    setData(nextSessions, nextRecords) { sessions = nextSessions; records = nextRecords; },
    setDeferred(value) { defer = value; },
    async tick() {
      const next = [...timers].find(([, timer]) => timer.delay <= 10000);
      assert.ok(next, "the native panel must schedule its next automatic refresh");
      timers.delete(next[0]); next[1].callback(); await settle();
    },
    async select(value) { elements.get("session").value = value; elements.get("session").events.get("change")(); await settle(); },
    async hide(value) { document.hidden = value; handlers.get("visibilitychange")(); await settle(); },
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
  assert.equal([...panel.timers.values()].filter((timer) => timer.delay <= 10000).length, 1);
});

for (const close of ["beforeunload", "ui/resource-teardown"]) test(`Codex polling stops on ${close}`, async () => {
  const panel = nativePanel(); await settle(); panel.close(close); await settle();
  assert.equal(panel.timers.size, 0);
});

test("Codex request timeouts schedule a retry instead of accumulating concurrent polls", async () => {
  const panel = nativePanel(); await settle(); panel.setDeferred(true); await panel.tick();
  const timeout = [...panel.timers].find(([, timer]) => timer.delay === 30000);
  assert.ok(timeout); panel.timers.delete(timeout[0]); timeout[1].callback(); await settle();
  assert.equal([...panel.timers.values()].filter((timer) => timer.delay <= 10000).length, 1);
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
  new Script(browserSource).runInNewContext({ mountRuleControls: () => () => {},
    window: { location: { search: "?session=fixture" }, addEventListener() {} }, document: { addEventListener() {}, removeEventListener() {}, getElementById: (id) => id === "records" ? list : status },
    fetch: async () => ({ ok: true, text: async () => JSON.stringify(rows) }),
    setTimeout: (callback, delay) => { assert.ok(delay >= 1000 && delay <= 10000); next = async () => { callback(); await settle(); }; }, clearTimeout() {},
    replaceRecordList: (target, value) => { target.rows = value; renders++; },
  });
  await settle(); rows = [{ id: "command" }, { id: "file", kind: "file" }];
  await next(); assert.equal(list.rows.length, 2);
  const previous = renders; await next(); assert.equal(renders, previous);
});

test("idle native panels back off, pause while hidden and catch up immediately on return", async () => {
  const panel = nativePanel(); await settle();
  for (let i = 0; i < 6; i++) await panel.tick();
  assert.equal([...panel.timers.values()][0].delay, 10000);
  const count = panel.reads.length;
  await panel.hide(true);
  assert.equal(panel.timers.size, 0);
  panel.setData([{ id: "chat", updatedAt: 1 }], new Map([["chat", [{ id: "captured-while-hidden" }]]]));
  assert.equal(panel.reads.length, count);
  await panel.hide(false);
  assert.equal(panel.reads.length, count + 1);
  assert.equal([...panel.timers.values()][0].delay, 1000);
  await panel.select("chat");
  assert.equal(panel.elements.get("records").rows[0].id, "captured-while-hidden");
  for (let i = 0; i < 5; i++) await panel.tick();
  await panel.elements.get("refresh").onclick();
  assert.equal([...panel.timers.values()][0].delay, 1000);
  panel.close();
});

test("hiding during a slow native read discards it and resuming supersedes it", async () => {
  const panel = nativePanel(); await settle();
  panel.setDeferred(true); await panel.tick();
  const old = panel.reads.at(-1);
  await panel.hide(true);
  panel.setDeferred(false); await panel.hide(false);
  old.respond({ _meta: { sessions: [{id: "stale", updatedAt: 1}], records: [] } }); await settle();
  assert.equal(panel.elements.get("session").disabled, true);
  assert.equal([...panel.timers.values()].filter(timer => timer.delay <= 10000).length, 1);
  panel.close();
});

test("a native panel opened while hidden waits for visibility and leaves refresh usable", async () => {
  const panel = nativePanel(true); await settle();
  assert.equal(panel.reads.length, 0);
  assert.equal(panel.elements.get("refresh").disabled, false);
  await panel.hide(false);
  assert.equal(panel.reads.length, 1);
  assert.equal(panel.elements.get("refresh").disabled, false);
  panel.close();
});

test("a visible background refresh releases the button after superseding a hidden manual read", async () => {
  const panel = nativePanel(); await settle(); panel.setDeferred(true);
  const manual = panel.elements.get("refresh").onclick();
  const old = panel.reads.at(-1);
  assert.equal(panel.elements.get("refresh").disabled, true);
  await panel.hide(true);
  panel.setDeferred(false); await panel.hide(false);
  assert.equal(panel.elements.get("refresh").disabled, false);
  old.respond({ _meta: { sessions: [], records: [] } }); await manual;
  panel.close();
});

test("browser panels reduce idle reads and preserve rows while hidden, then catch up on visibility", async () => {
  let now = 0, nextId = 0, reads = 0, rows = [], renders = 0;
  const timers = new Map(), handlers = new Map();
  const list = { rows: [], get childElementCount() { return this.rows.length; } }, status = {};
  const document = { hidden: false, getElementById: id => id === "records" ? list : status,
    addEventListener: (name, handler) => handlers.set(name, handler), removeEventListener: name => handlers.delete(name) };
  new Script(browserSource).runInNewContext({ mountRuleControls: () => () => {}, document,
    window: { location: { search: "?session=fixture" }, addEventListener: (name, handler) => handlers.set(name, handler) },
    fetch: async url => { if (url === "./rules") return {ok:true, json:async()=>({})}; reads++; return {ok: true, text: async () => JSON.stringify(rows)}; },
    setTimeout: (callback, delay) => { timers.set(++nextId, { callback, at: now + delay }); return nextId; }, clearTimeout: id => timers.delete(id),
    replaceRecordList: (target, value) => { target.rows = value; renders++; },
  });
  await settle();
  const advance = async duration => {
    const end = now + duration;
    for (;;) {
      const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      now = next[1].at; timers.delete(next[0]); next[1].callback(); await settle();
    }
    now = end;
  };
  await advance(60_000);
  assert.ok(reads <= 12, `idle reads should drop from 61/minute: ${reads}`);
  assert.equal(renders, 1, "unchanged data preserves existing row state and scroll");
  const before = reads;
  document.hidden = true; handlers.get("visibilitychange")();
  rows = [{id: "background-capture"}];
  await advance(60_000);
  assert.equal(reads, before);
  assert.equal(timers.size, 0);
  document.hidden = false; handlers.get("visibilitychange")(); await settle();
  assert.equal(list.rows[0].id, "background-capture");
  assert.equal(reads, before + 1);
  assert.equal([...timers.values()][0].at - now, 1000);
  handlers.get("beforeunload")();
  assert.equal(timers.size, 0);
});

async function dshPanel() {
  let snapshot = { entries: [] }, listener, Panel, tree, props, cursor, scheduled = false, mounted = true;
  let response = { ok: true, path: "profile/command-lens/rules.md", rules: [], customCount: 0 }, transportError;
  const hooks = [], effects = [], calls = [];
  const timers = new Map();
  let timerId = 0;
  const schedule = () => {
    if (!scheduled && mounted) {
      scheduled = true;
      queueMicrotask(() => { scheduled = false; if (mounted) render(); });
    }
  };
  function render() {
    cursor = 0;
    tree = Panel(props);
    for (const effect of effects.splice(0)) effect();
  }
  const store = { getSnapshot: () => snapshot, subscribe: (callback) => { listener = callback; return () => {}; } };
  const React = { createElement: (tag, props, ...children) => ({ tag, props, children }), useMemo: (fn) => fn(), useLayoutEffect() {},
    useRef: (initial) => hooks[cursor++] ??= { current: initial },
    useState(initial) {
      const index = cursor++;
      if (!(index in hooks)) hooks[index] = initial;
      return [hooks[index], (value) => { hooks[index] = typeof value === "function" ? value(hooks[index]) : value; schedule(); }];
    },
    useEffect(effect, deps) {
      const index = cursor++, previous = hooks[index];
      if (!previous || deps.some((dep, i) => dep !== previous.deps[i])) {
        hooks[index] = { deps };
        effects.push(() => { previous?.cleanup?.(); hooks[index].cleanup = effect(); });
      }
    },
    useSyncExternalStore: (subscribe, getSnapshot) => { subscribe(schedule); return getSnapshot(); } };
  const source = await readFile(new URL("../integrations/dsh/client.mjs", import.meta.url), "utf8");
  const plugin = new Script(source + "\nsidebarPlugin(React, []);").runInNewContext({ React, commandRecords, fromDsh, panelRecord, renderCommandBox,
    updateController: () => ({ stop() {} }),
    setTimeout: (callback, delay) => { timers.set(++timerId, { callback, delay }); return timerId; }, clearTimeout: (id) => timers.delete(id) });
  plugin.apply({ sidebarRightTabs: { register() {} }, sessions: { binding: () => ({ eventSource: store }) },
    connection: { rpc: { async call(...args) { calls.push(args); if (transportError) throw transportError; return { ok: true, value: response }; } } },
    slots: { inject: (slot, callback) => callback(), register: (options, component) => { Panel = component; props = options.inject("chat"); } } });
  render(); await settle();
  return {
    calls, get timerDelays() { return [...timers.values()].map(timer => timer.delay); }, get tree() { return tree; }, get text() { return JSON.stringify(tree); },
    async entries(entries) { snapshot = { entries }; listener(); await settle(); },
    async reload(value, error) { response = value; transportError = error; tree.children[0].children[0].children[1].props.onClick(); await settle(); },
    async open(error, kind = 0) {
      transportError = error;
      tree.children[0].children[0].children[0].props.onClick(); await settle();
      assert.match(JSON.stringify(tree), /打开默认规则文件.*打开自定义规则文件/);
      await tree.children[0].children[2].children[kind].props.onClick(); await settle();
    },
    async expireNotices() { for (const [id, { callback }] of timers) { timers.delete(id); callback(); } await settle(); },
    close() { mounted = false; hooks.forEach((hook) => hook?.cleanup?.()); },
  };
}

test("DSH event subscription redraws new commands, file calls and completed statuses", async () => {
  const panel = await dshPanel();
  assert.match(panel.text, /当前会话暂无记录/);
  const time = Date.now();
  const command = { event: { type: "tool/call", time, data: { name: "bash", callId: "one", arguments: '{"command":"pwd"}' } } };
  const file = { event: { type: "tool/call", time: time + 1, data: { name: "write", callId: "two", arguments: '{"file_path":"new.txt","content":"new"}' } } };
  await panel.entries([command, file]);
  assert.equal(panel.tree.children[1].tag, "ol"); assert.match(panel.text, /已提交/); assert.match(panel.text, /new.txt/);
  const complete = { event: { type: "tool/result", time: time + 2, data: { message: { source: { callId: "two" }, content: [], isError: false }, meta: { operation: "create" } } } };
  await panel.entries([command, file, complete]);
  assert.match(panel.text, /成功/); assert.match(panel.text, /新建/);
  panel.close();
});

test("DSH rule reload reinterprets existing commands and retains explanations on load failures", async () => {
  const panel = await dshPanel();
  await panel.entries([{ event: { type: "tool/call", time: Date.now(), data: { name: "bash", callId: "one", arguments: '{"command":"git status"}' } } }]);
  const result = { ok: true, path: "profile/command-lens/rules.md", customCount: 1,
    rules: [{ id: "git-status", shell: "any", command: "git", subcommand: "status", summary: "重载后的新说明", source: "user" }] };
  await panel.reload(result);
  assert.match(panel.text, /重载后的新说明/);
  assert.match(panel.text, /规则已重新加载/);
  assert.doesNotMatch(panel.text, /用户规则 \d+ 条|profile\/command-lens\/rules.md/);
  assert.equal(panel.calls.length, 2);
  assert.equal(panel.calls[1][0], "/api");
  assert.equal(panel.calls[1][1], "commandLens/rules");
  await panel.expireNotices();
  assert.doesNotMatch(panel.text, /规则已重新加载/);
  assert.match(panel.text, /重载后的新说明/);
  await panel.reload({ ...result, ok: false, error: "rules.md:3: JSON 格式错误" });
  assert.match(panel.text, /重载后的新说明/);
  assert.match(panel.text, /JSON 格式错误/);
  await panel.reload(undefined, new Error("connection closed"));
  assert.match(panel.text, /重载后的新说明/);
  assert.match(panel.text, /connection closed/);
  await panel.reload(result);
  assert.doesNotMatch(panel.text, /加载失败/);
  panel.close();
});

test("DSH rule file button calls the native open action and reports opening failures", async () => {
  const panel = await dshPanel();
  assert.doesNotMatch(panel.text, /用户规则 \d+ 条|profile\/command-lens\/rules.md/);
  await panel.open();
  assert.equal(panel.calls.at(-1)[1], "commandLens/openBuiltin");
  await panel.open(null, 1);
  assert.equal(panel.calls.at(-1)[1], "commandLens/openCustom");
  assert.equal(Object.keys(panel.calls.at(-1)[2].args).length, 0, "the client does not choose a file path");
  await panel.open(new Error("editor unavailable"));
  assert.match(panel.text, /无法打开规则文件：editor unavailable/);
  await panel.open(new Error("editor unavailable"));
  assert.deepEqual(panel.timerDelays, [10_000]);
  await panel.expireNotices();
  assert.doesNotMatch(panel.text, /无法打开规则文件/);
  await panel.open(new Error("editor unavailable"), 1);
  assert.match(panel.text, /无法打开规则文件：editor unavailable/);
  await panel.open();
  assert.deepEqual(panel.timerDelays, []);
  assert.doesNotMatch(panel.text, /无法打开规则文件|已请求打开|已请求预览/);
  assert.equal(panel.tree.children[0].children.at(-1), null, "成功打开后不留提示行");
  panel.close();
});
