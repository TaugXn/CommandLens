import { mountProgramUpdates } from "../../app/ui/assets/updates.mjs";
import { mountRuleControls } from "./rule-controls.mjs";
import { replaceRecordList } from "./record-list.mjs";
import { createPanelPoller } from "../../app/ui/assets/polling.mjs";

const picker = document.getElementById("session");
const refresh = document.getElementById("refresh");
const status = document.getElementById("status");
const list = document.getElementById("records");
const requests = new Map();
let nextId = 0;
let updateId = 0;
let poller;
let stopped = false;
let program;
let previousRecords;
let previousSessions;
const syncRules = mountRuleControls(async action => {
  const result = await call("tools/call", { name: "panel_rules", arguments: { action } });
  return result._meta;
}, () => poller?.refresh());

function stop() {
  stopped = true;
  updateId += 1;
  poller?.stop();
  program?.stop();
  for (const request of requests.values()) {
    clearTimeout(request.timer);
    request.reject(new Error("面板已关闭"));
  }
  requests.clear();
}

function post(message) {
  window.parent.postMessage({ jsonrpc: "2.0", ...message }, "*");
}

function call(method, params) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      requests.delete(id);
      reject(new Error("面板请求超时"));
    }, 30_000);
    requests.set(id, { resolve, reject, timer });
    post({ id, method, params });
  });
}

window.addEventListener("message", ({ source, data }) => {
  if (source !== window.parent || data?.jsonrpc !== "2.0") return;
  if (data.method) {
    if (data.id === undefined) return;
    if (data.method === "ui/resource-teardown") { stop(); post({ id: data.id, result: {} }); }
    else if (data.method === "ping") post({ id: data.id, result: {} });
    else post({ id: data.id, error: { code: -32601, message: "Method not found" } });
    return;
  }
  const request = requests.get(data.id);
  if (!request) return;
  requests.delete(data.id);
  clearTimeout(request.timer);
  if (data.error) request.reject(new Error(data.error.message));
  else request.resolve(data.result);
});

async function update(background, isCurrent) {
  if (stopped) return;
  const requestId = ++updateId;
  const sessionId = picker.value;
  if (!background) {
    refresh.disabled = true;
    status.textContent = "正在读取所选会话";
  }
  try {
    const result = await call("tools/call", {
      name: "read_panel", arguments: sessionId ? { sessionId } : {},
    });
    if (requestId !== updateId || !isCurrent()) return;
    const { sessions, records } = result._meta;
    syncRules(result._meta.rules);
    const sessionData = JSON.stringify(sessions);
    let changed = sessionData !== previousSessions;
    if (sessionData !== previousSessions) {
      picker.replaceChildren(new Option("请选择会话", ""), ...sessions.map(({ id, workdir, updatedAt }) =>
        new Option(`${workdir ? `${workdir} · ` : ""}${id.slice(-8)} · ${new Date(updatedAt).toLocaleString("zh-CN")}`, id)));
      previousSessions = sessionData;
    }
    const current = sessions.some(({ id }) => id === sessionId) ? sessionId : "";
    picker.value = current;
    picker.disabled = !sessions.length;
    const recordData = JSON.stringify(current ? records : []);
    changed ||= recordData !== previousRecords;
    if (recordData !== previousRecords) {
      replaceRecordList(list, current ? records : []);
      previousRecords = recordData;
    }
    status.textContent = current ? (records.length ? "" : "当前会话暂无记录")
      : sessions.length ? "请选择要查看的会话" : "暂无记录。等待命令或文件操作。";
    return changed;
  } catch {
    if (requestId === updateId && isCurrent()) status.textContent = "读取会话失败，将自动重试。";
  } finally {
    if (requestId === updateId) {
      if (!background || refresh.disabled) refresh.disabled = false;
    }
  }
}

async function connect() {
  refresh.disabled = true;
  try {
    await call("ui/initialize", {
      protocolVersion: "2026-01-26",
      appInfo: { name: "CommandLens", version: "1.3.0" },
      appCapabilities: {},
    });
    post({ method: "ui/notifications/initialized" });
    program ??= mountProgramUpdates(document.getElementById("program-update"), async input => {
      const name = input.action === "install" ? "install_update" : "check_update";
      const result = await call("tools/call", { name, arguments: input });
      if (!result._meta || result.isError) throw new Error("宿主未批准或未完成操作。");
      return result._meta;
    });
    document.getElementById("check-update").onclick = () => program.run("check");
    poller ??= createPanelPoller(update);
    refresh.onclick = () => poller.refresh();
    await poller.refresh();
    if (!stopped) refresh.disabled = false;
  } catch {
    refresh.disabled = false;
    status.textContent = "无法连接命令透镜，请重试刷新。";
  }
}

picker.addEventListener("change", () => {
  list.replaceChildren();
  previousRecords = undefined;
  void poller?.refresh();
});
refresh.onclick = connect;
window.addEventListener("beforeunload", stop);
connect();
