import { replaceRecordList } from "./record-list.mjs";
import { bindControls } from "./controls.mjs";

const picker = document.getElementById("session");
const refresh = document.getElementById("refresh");
const status = document.getElementById("status");
const list = document.getElementById("records");
const requests = new Map();
let nextId = 0;
let updateId = 0;
let pollTimer;
let stopped = false;
let previousRecords;
let previousSessions;

function stop() {
  stopped = true;
  updateId += 1;
  clearTimeout(pollTimer);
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
    }, params?.name === "manage_panel" && params.arguments?.action === "update" ? 180_000 : 30_000);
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

async function update(background = false) {
  if (stopped) return;
  clearTimeout(pollTimer);
  const requestId = ++updateId;
  const sessionId = picker.value;
  refresh.disabled = true;
  if (!background) status.textContent = "正在读取所选会话";
  try {
    const result = await call("tools/call", {
      name: "read_panel", arguments: sessionId ? { sessionId } : {},
    });
    if (requestId !== updateId) return;
    const { sessions, records } = result._meta;
    const sessionData = JSON.stringify(sessions);
    if (sessionData !== previousSessions) {
      picker.replaceChildren(new Option("请选择会话", ""), ...sessions.map(({ id, workdir, updatedAt }) =>
        new Option(`${workdir ? `${workdir} · ` : ""}${id.slice(-8)} · ${new Date(updatedAt).toLocaleString("zh-CN")}`, id)));
      previousSessions = sessionData;
    }
    const current = sessions.some(({ id }) => id === sessionId) ? sessionId : "";
    picker.value = current;
    picker.disabled = !sessions.length;
    const recordData = JSON.stringify(current ? records : []);
    if (recordData !== previousRecords) {
      replaceRecordList(list, current ? records : [], "codex");
      previousRecords = recordData;
    }
    status.textContent = current ? (records.length ? "" : "当前会话暂无记录")
      : sessions.length ? "请选择要查看的会话" : "暂无记录。等待命令或文件操作。";
  } catch {
    if (requestId === updateId) status.textContent = "读取会话失败，将自动重试。";
  } finally {
    if (requestId === updateId) {
      refresh.disabled = false;
      if (!stopped) pollTimer = setTimeout(() => update(true), 1_000);
    }
  }
}

async function connect() {
  refresh.disabled = true;
  try {
    await call("ui/initialize", {
      protocolVersion: "2026-01-26",
      appInfo: { name: "CommandLens", version: "1.0.0" },
      appCapabilities: {},
    });
    post({ method: "ui/notifications/initialized" });
    refresh.onclick = () => update();
    await update();
  } catch {
    refresh.disabled = false;
    status.textContent = "无法连接命令透镜，请重试刷新。";
  }
}

picker.addEventListener("change", () => {
  list.replaceChildren();
  previousRecords = undefined;
  update();
});
refresh.onclick = connect;
window.addEventListener("beforeunload", stop);
connect();
bindControls(async (action) => {
  const result = await call("tools/call", { name: "manage_panel", arguments: { action } });
  if (result.isError) throw new Error(result.content?.[0]?.text ?? "操作失败");
  return result._meta;
}, () => update());
