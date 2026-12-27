import { mountProgramUpdates } from "./updates.mjs";
import { mountRuleControls } from "./rule-controls.mjs";
import { replaceRecordList } from "./record-list.mjs";
import { createPanelPoller, panelStatus } from "./polling.mjs";

const list = document.getElementById("records");
const setStatus = panelStatus(document.getElementById("status"));
let previous;
const recordsUrl = `./records${window.location.search}`;

async function update(background, isCurrent) {
  try {
    const response = await fetch(recordsUrl);
    if (!response.ok) throw new Error();
    const json = await response.text();
    if (!isCurrent()) return;
    const changed = json !== previous;
    if (json !== previous) {
      replaceRecordList(list, JSON.parse(json));
      previous = json;
    }
    const warning = decodeURIComponent(response.headers.get("X-CommandLens-Warning") || "");
    setStatus(warning || (list.childElementCount ? "" : "当前会话暂无记录"));
    return changed;
  } catch {
    if (isCurrent()) setStatus("无法读取当前会话", true);
  }
}

const poller = list ? createPanelPoller(update) : null;
window.addEventListener("beforeunload", () => { poller?.stop(); if (list) setStatus(""); });
if (list) setStatus("正在读取当前会话", true);
void poller?.refresh();

async function ruleRequest(action) {
  const response = await fetch(action ? "./rules/" + action : "./rules",
    action ? { method: "POST", headers: { "X-CommandLens": "panel" } } : {});
  if (!response.ok) throw new Error("无法访问本地词典服务（" + response.status + "）。");
  return response.json();
}
const syncRules = mountRuleControls(ruleRequest, () => poller?.refresh());
ruleRequest().then(syncRules, error => syncRules({ error: error.message }));

const program = mountProgramUpdates(document.getElementById("program-update"), async ({ action, version }) => {
  const response = await fetch("./updates/" + action + (version ? "/" + version : ""), {
    method: "POST", headers: { "X-CommandLens": "panel" },
  });
  if (!response.ok) throw new Error("无法访问本地更新服务。");
  return response.json();
}, undefined, undefined, document.documentElement.dataset.host !== "claude");
document.getElementById("check-update").onclick = () => program.run("check");
