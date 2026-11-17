import { replaceRecordList } from "./record-list.mjs";

const picker = document.getElementById("session");
const refresh = document.getElementById("refresh");
const status = document.getElementById("status");
const list = document.getElementById("records");
const requests = new Map();
let nextId = 0;
let updateId = 0;

function post(message) {
  window.parent.postMessage({ jsonrpc: "2.0", ...message }, "*");
}

function call(method, params) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      requests.delete(id);
      reject(new Error("面板请求超时"));
    }, 10_000);
    requests.set(id, { resolve, reject, timer });
    post({ id, method, params });
  });
}

window.addEventListener("message", ({ source, data }) => {
  if (source !== window.parent || data?.jsonrpc !== "2.0") return;
  if (data.method) {
    if (data.id === undefined) return;
    if (data.method === "ping" || data.method === "ui/resource-teardown") post({ id: data.id, result: {} });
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

async function update() {
  const requestId = ++updateId;
  const sessionId = picker.value;
  refresh.disabled = true;
  status.textContent = "正在读取所选会话";
  try {
    const result = await call("tools/call", {
      name: "read_panel", arguments: sessionId ? { sessionId } : {},
    });
    if (requestId !== updateId) return;
    const { sessions, records } = result._meta;
    picker.replaceChildren(new Option("请选择会话", ""), ...sessions.map(({ id, workdir, updatedAt }) =>
      new Option(`${workdir ? `${workdir} · ` : ""}${id.slice(-8)} · ${new Date(updatedAt).toLocaleString("zh-CN")}`, id)));
    const current = sessions.some(({ id }) => id === sessionId) ? sessionId : "";
    picker.value = current;
    picker.disabled = !sessions.length;
    replaceRecordList(list, current ? records : []);
    status.textContent = current ? (records.length ? "" : "当前会话暂无命令记录")
      : sessions.length ? "请选择要查看的会话" : "暂无命令记录。执行命令后点击刷新。";
  } catch {
    if (requestId === updateId) status.textContent = "无法读取会话，请重试刷新。";
  } finally {
    if (requestId === updateId) refresh.disabled = false;
  }
}

async function connect() {
  refresh.disabled = true;
  try {
    await call("ui/initialize", {
      protocolVersion: "2026-01-26",
      appInfo: { name: "CommandLens", version: "0.5.0" },
      appCapabilities: {},
    });
    post({ method: "ui/notifications/initialized" });
    refresh.onclick = update;
    await update();
  } catch {
    refresh.disabled = false;
    status.textContent = "无法连接命令透镜，请重试刷新。";
  }
}

picker.addEventListener("change", () => {
  list.replaceChildren();
  update();
});
refresh.onclick = connect;
connect();
