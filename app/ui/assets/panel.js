import { titleParts, readableExplanation, fitCommandTitle, explanationContent } from "./explanation.mjs";
import { mountProgramUpdates } from "./updates.mjs";
import { createPanelPoller } from "./polling.mjs";
import { createHanaAppUiSdk } from "./sdk.js";

const hana = createHanaAppUiSdk({ followHostTheme: false });
const byId = (id) => document.getElementById(id);
const list = byId("record-list");
const scrollButton = byId("scroll-bottom");
const emptyState = byId("empty-state");
const notice = byId("notice");
const feedback = byId("feedback");
const records = new Map();
const expanded = new Set();
const outputExpanded = new Set();
const originalExpanded = new Set();
let activeSession = null;
let bindingRevision = 0;
let revision = 0;
let pinnedToBottom = true;
let activeListener = null;
let stopped = false;
const noticeTimers = new Map();
let previousNotice = "", snapshotError = "";
let chromeListener = null;

function followTheme() {
  const stylesheet = document.createElement("style");
  document.head.append(stylesheet);
  let loadedUrl;
  let pending;
  // The SDK emits its initial snapshot immediately, before any theme change.
  const unsubscribe = hana.theme.subscribe(({ cssUrl, appearance, palettes }) => {
    const url = cssUrl || palettes?.[appearance]?.cssUrl;
    if (!url || pending?.url === url) return;
    pending?.controller.abort();
    pending = null;
    if (loadedUrl === url) return;

    const controller = new AbortController();
    pending = { url, controller };
    void fetch(url, { credentials: "same-origin", signal: controller.signal }).then(async (response) => {
      if (!response.ok) return;
      const css = await response.text();
      if (controller.signal.aborted) return;
      stylesheet.textContent = css;
      loadedUrl = url;
    }).catch(() => {
      // Keep the last applied theme if the stylesheet cannot be loaded.
    }).finally(() => {
      if (pending?.controller === controller) pending = null;
    });
  });
  return () => {
    unsubscribe();
    pending?.controller.abort();
  };
}

async function api(path, init) {
  const response = await hana.api.fetch(path, init);
  let body = null;
  try { body = await response.json(); } catch { /* status handling below */ }
  if (!response.ok) throw new Error(body?.error || `请求失败（${response.status}）。`);
  return body;
}

function showNotice(message, error = false, target = feedback) {
  const follow = pinnedToBottom;
  target.textContent = message || "";
  target.hidden = !message;
  target.classList.toggle("error", error);
  if (follow) list.scrollTop = list.scrollHeight;
  clearTimeout(noticeTimers.get(target));
  if (message) noticeTimers.set(target, setTimeout(() => showNotice("", false, target), 3000));
}

function isAtBottom() {
  return list.scrollHeight - list.scrollTop - list.clientHeight <= 2;
}

function statusLabel(status, file = false) {
  if (status === "pending") return ["…", "处理中"];
  if (status === "running") return ["↻", "运行中"];
  if (status === "succeeded") return ["✓", file ? "工具调用成功" : "进程正常退出"];
  if (status === "rejected") return ["⊘", "工具调用被拒绝"];
  if (status === "failed") return ["×", "失败"];
  return ["?", file ? "宿主未提供确定的工具结果" : "宿主未提供确定的退出状态"];
}

function textElement(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = value ?? "";
  return node;
}

function renderRecord(record) {
  const isFile = record.kind === "file";
  const article = document.createElement("article");
  article.className = `record-card${expanded.has(record.id) ? " expanded" : ""}`;
  article.setAttribute("role", "listitem");
  article.dataset.recordId = record.id;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "record-main";
  button.setAttribute("aria-expanded", String(expanded.has(record.id)));
  const line = document.createElement("span");
  line.className = "record-command-line";
  const badge = textElement("span", `source-badge${record.source === "child" ? " child" : ""}`, record.source === "child" ? "子" : "主");
  const view = isFile ? record.fileView : readableExplanation(record.explanation || {});
  const [verb,body] = titleParts(view);
  const command = textElement("span", "command-text", "");
  if (verb) command.append(textElement("strong","",verb));
  command.append(body);
  const [icon, label] = statusLabel(record.status, isFile);
  const status = textElement("span", `status-badge ${record.status}`, icon);
  status.setAttribute("role", "img");
  status.setAttribute("aria-label", label);
  line.append(badge, command, status);
  fitCommandTitle(view, expanded.has(record.id))(command);
  const summary = textElement("span", "record-summary", "");
  if (isFile) article.title = view.items.map(item=>item.description).join("\n");
  else if (!expanded.has(record.id)) button.title = [view.summaryLines?.join("\n") || view.summary, ...(view.effects ?? [])].join("\n");
  button.append(line);
  button.addEventListener("click", () => {
    if (expanded.has(record.id)) expanded.delete(record.id);
    else expanded.add(record.id);
    renderList(false);
  });
  article.append(button);

  if (expanded.has(record.id)) {
    const detail = document.createElement("div");
    detail.className = "record-details";
    if (isFile) {
      if (record.fileView.incomplete) detail.append(textElement("p", "detail-description", "宿主提供的文件明细不完整，仅列出已识别的文件。"));
      for (const item of record.fileView.items) {
        const row = document.createElement("div");
        row.className = "file-item";
        row.append(textElement("span", "detail-heading", item.label), textElement("p", "file-path",
          item.targetPath ? `原路径：${item.path}\n目标路径：${item.targetPath}` : item.path));
        if (item.note) row.append(textElement("p", "detail-description", item.note));
        detail.append(row);
      }
      for (const [key, state, title, text] of [
        ["original", originalExpanded, `工具原文${record.commandTruncated ? "（不完整）" : ""}`,
          `${record.commandTruncated ? "以下为已保存的原文片段。\n" : ""}${record.toolName}\n${record.command}`],
        ["result", outputExpanded, `执行结果${record.outputTruncated || record.hostOutputTruncated ? "（不完整）" : ""}`, record.output || "无输出"],
      ]) {
        const section = document.createElement("details");
        section.className = "output-details";
        section.dataset.section = key;
        section.open = state.has(record.id);
        section.addEventListener("toggle", () => {
          if (!section.isConnected) return;
          if (section.open) state.add(record.id);
          else state.delete(record.id);
        });
        section.append(textElement("summary", "", title), textElement("pre", "output-full", text));
        detail.append(section);
      }
      article.append(detail);
      return article;
    }
    summary.setAttribute("aria-label", "命令翻译");
    summary.append(...explanationContent((tag, props, ...children) => {
      const element = document.createElement(tag);
      for (const [key,value] of Object.entries(props)) {
        if (key === "style") Object.assign(element.style,value);
        else element.setAttribute(key,value);
      }
      element.append(...children);
      return element;
    }, view));
    detail.append(summary);
    const originalDetails = document.createElement("details");
    originalDetails.className = "output-details";
    originalDetails.dataset.section = "original";
    originalDetails.open = originalExpanded.has(record.id);
    originalDetails.addEventListener("toggle", () => {
      if (!originalDetails.isConnected) return;
      if (originalDetails.open) originalExpanded.add(record.id);
      else originalExpanded.delete(record.id);
    });
    originalDetails.append(textElement("summary", "", `命令原文${record.commandTruncated ? "（不完整）" : ""}`));
    if (record.commandTruncated) originalDetails.append(textElement("p", "detail-list", "命令原文超过本地保存上限，已截断。可展开的内容不包含被丢弃部分。"));
    originalDetails.append(textElement("pre", "command-full", record.command ?? ""));


    const detailList = document.createElement("ul");
    detailList.className = "detail-list";
    const lines = record.explanation?.effects ?? [];
    for (const line of lines) detailList.append(textElement("li", "", line));
    if (lines.length) detail.append(textElement("p", "detail-heading", "可能导致："), detailList);

    if (record.errorMessage) detail.append(textElement("p", "detail-list", record.errorMessage));
    detail.append(originalDetails);
    {
      const outputDetails = document.createElement("details");
      outputDetails.className = "output-details";
      outputDetails.dataset.section = "result";
      outputDetails.open = outputExpanded.has(record.id);
      outputDetails.addEventListener("toggle", () => {
        if (!outputDetails.isConnected) return;
        if (outputDetails.open) outputExpanded.add(record.id);
        else outputExpanded.delete(record.id);
      });
      const outputLabel = `执行输出${record.outputTruncated || record.hostOutputTruncated ? "（不完整）" : ""}`;
      outputDetails.append(textElement("summary", "", outputLabel));
      const outputText = record.output?.trim() ? record.output : record.outputTruncated || record.hostOutputTruncated ? "宿主已标记输出不完整，但未提供可显示文本。" : "无输出";
      outputDetails.append(textElement("pre", "output-full", outputText));
      detail.append(outputDetails);
    }
    article.append(detail);
  }
  return article;
}

function renderList(shouldFollow = pinnedToBottom) {
  const previousTop = list.scrollTop;
  const focusedRecord = document.activeElement.closest("[data-record-id]")?.dataset.recordId ?? null;
  const focusTarget = [".record-main", '[data-section="original"] summary', '[data-section="result"] summary'].find((selector) => document.activeElement.matches(selector));
  for (const section of list.querySelectorAll('details[data-section]')) {
    const id = section.closest("[data-record-id]")?.dataset.recordId;
    if (records.has(id)) {
      const state = section.dataset.section === 'result' ? outputExpanded : originalExpanded;
      if (section.open) state.add(id);
      else state.delete(id);
    }
  }
  list.replaceChildren();
  const values = [...records.values()].sort((a, b) => a.startedAt - b.startedAt || a.sequence - b.sequence);
  emptyState.hidden = values.length > 0;
  if (!values.length) list.append(emptyState);
  else for (const record of values) list.append(renderRecord(record));
  if (shouldFollow) list.scrollTop = list.scrollHeight;
  else list.scrollTop = previousTop;
  if (focusedRecord && focusTarget) {
    const row = [...list.querySelectorAll("[data-record-id]")].find((item) => item.dataset.recordId === focusedRecord);
    row?.querySelector(focusTarget)?.focus({ preventScroll: true });
  }
  updateScrollButton();
}

function updateScrollButton() {
  const atBottom = isAtBottom();
  pinnedToBottom = atBottom;
  scrollButton.hidden = atBottom;
}

function applySnapshot(snapshot, full) {
  if (snapshot.session?.sessionId !== activeSession?.sessionId) return;
  if (snapshot.revision < revision) return;
  let changed = false;
  if (full || snapshot.cleared) {
    const incoming = new Map(snapshot.records.map((record) => [record.id, record]));
    if (incoming.size !== records.size || [...incoming].some(([id, record]) => JSON.stringify(records.get(id)) !== JSON.stringify(record))) changed = true;
    records.clear();
    for (const [id, record] of incoming) records.set(id, record);
  }
  for (const [id, record] of records) {
    if (record.sequence < snapshot.recordFloorSequence || record.startedAt < Date.now() - snapshot.retentionDays * 24 * 60 * 60 * 1000) {
      records.delete(id);
      changed = true;
    }
  }
  if (!full && !snapshot.cleared) {
    for (const record of snapshot.records) {
      const existing = records.get(record.id);
      if (JSON.stringify(existing) !== JSON.stringify(record)) {
        records.set(record.id, record);
        changed = true;
      }
    }
  }
  revision = snapshot.revision;
  const notices = [snapshot.ruleError, snapshot.permissionNotice, snapshot.trackingNotice, snapshot.persistenceWarning].filter(Boolean);
  const message = notices.join(" · ");
  if (message !== previousNotice) {
    previousNotice = message;
    showNotice(message, Boolean(snapshot.ruleError || snapshot.persistenceWarning), notice);
  }
  if (changed) renderList();
  return changed;
}

async function loadSnapshot(full = false, isCurrent = () => true) {
  if (stopped) return;
  const session = activeSession;
  const requestedRevision = revision;
  const after = full ? "" : `?after=${requestedRevision}`;
  const snapshot = await api(`/snapshot${after}`);
  if (session === activeSession && isCurrent()) return applySnapshot(snapshot, full || requestedRevision === 0);
}

const poller = createPanelPoller(async (background, isCurrent) => {
  try {
    const changed = await loadSnapshot(!background, isCurrent);
    if (isCurrent()) snapshotError = "";
    return changed;
  } catch (error) {
    if (isCurrent() && snapshotError !== error.message) {
      snapshotError = error.message;
      showNotice(error.message, true);
    }
  }
}, 1800);

async function chooseSession(session) {
  const sessionId = session?.sessionId ?? null;
  if (sessionId === activeSession?.sessionId && (session?.sessionPath ?? null) === (activeSession?.sessionPath ?? null)) return;
  const binding = ++bindingRevision;
  activeSession = session ? { ...session } : null;
  revision = 0;
  records.clear();
  expanded.clear();
  outputExpanded.clear();
  originalExpanded.clear();
  emptyState.textContent = session ? "当前聊天还没有可显示的记录" : "尚未选择聊天";
  previousNotice = snapshotError = "";
  showNotice("", false, notice);
  showNotice("");
  renderList(false);
  try {
    await api("/bind", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, sessionPath: session?.sessionPath ?? null }),
    });
    if (binding === bindingRevision) await poller.refresh();
  } catch (error) {
    if (binding !== bindingRevision) return;
    showNotice(error.message || "无法绑定当前聊天。", true);
  }
}

async function startSessionTracking() {
  let changed = false;
  activeListener = hana.sessions.onActiveChanged(
    ({ current }) => { changed = true; void chooseSession(current).catch((error) => showNotice(error.message, true)); },
    (error) => showNotice(error?.message || "当前聊天订阅已停止。请重新打开卡片。", true),
  );
  try {
    const initial = await hana.sessions.getActive();
    if (!changed) await chooseSession(initial);
  } catch (error) {
    if (changed) return;
    emptyState.textContent = "无法读取当前聊天";
    showNotice(error.message || "请授予会话读取权限后重试。", true);
  }
}

let openingRules = false;
async function openRules(kind) {
  if (openingRules) return false;
  openingRules = true;
  let path;
  try {
    ({ path } = await api("/rules/open-" + kind, { method: "POST" }));
    const result = await hana.resources.open({ resource: { kind: "local-file", path }, mode: "preview" });
    if (!result.opened) throw new Error("宿主未打开规则文件。");
    showNotice("");
    return true;
  } catch (error) {
    showNotice((error.message || "打开规则文件失败。") + (path ? " " + path : ""), true);
  } finally { openingRules = false; }
}

async function reloadRules() {
  if (byId("reload-rules").disabled) return false;
  byId("reload-rules").disabled = true;
  try {
    const result = await api("/rules/reload", { method: "POST" });
    showNotice(`规则已重新加载（${result.count} 条）。`);
    await poller.refresh();
    return true;
  } catch (error) {
    showNotice(error.message || "规则文件无效；上一份有效规则仍在使用。", true);
    await poller.refresh().catch(() => {});
  } finally { byId("reload-rules").disabled = false; }
}

function confirmAction(message, label, run) {
  const dialog = byId("confirm-action");
  if (dialog.open) return false;
  dialog.returnValue = "";
  byId("confirm-message").textContent = message;
  byId("confirm-submit").textContent = label;
  dialog.showModal();
  dialog.addEventListener("close", () => {
    if (dialog.returnValue === "confirm") void run();
  }, { once: true });
  return true;
}

async function clearRecords(sessionId = null) {
  const session = activeSession;
  if (sessionId !== null && sessionId !== session?.sessionId) {
    showNotice("当前聊天已切换，请重新发起清理。", true);
    return false;
  }
  try {
    const { revision: clearedAt } = sessionId === null
      ? await api("/clear", { method: "POST" })
      : await api("/clear-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
    if (sessionId !== null && session !== activeSession) return true;
    expanded.clear();
    outputExpanded.clear();
    originalExpanded.clear();
    if (clearedAt > revision) {
      revision = clearedAt;
      records.clear();
      renderList(false);
    }
    await poller.refresh();
    if (sessionId === null || session === activeSession) {
      showNotice(sessionId === null ? "全部记录已清空。" : "当前聊天的记录已清空。");
    }
    return true;
  } catch (error) { showNotice(error.message || "清空记录失败。", true); }
}

const program = mountProgramUpdates(byId("program-update"), input => api("/updates", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
}), async path => {
  const result = await hana.resources.open({ resource: { kind: "local-file", path }, mode: "preview" });
  if (!result.opened) throw new Error("无法打开 ZIP。");
}, showNotice);
const actions = new Map([
  ["open-builtin", () => openRules("builtin")],
  ["open-custom", () => openRules("custom")],
  ["reload-rules", reloadRules],
  ["check-update", () => { void program.run("check"); return true; }],
  ["clear-records", () => {
    const sessionId = activeSession?.sessionId;
    if (!sessionId) {
      showNotice("尚未选择聊天。", true);
      return false;
    }
    return confirmAction("清空当前聊天的全部记录？规则文件会保留。", "清空记录", () => clearRecords(sessionId));
  }],
  ["clear-all-records", () => confirmAction("清空所有聊天的记录？规则文件会保留。", "清空所有记录", () => clearRecords())],
]);
for (const [id, run] of actions) byId(id).addEventListener("click", run);

async function registerChrome() {
  if (!hana.chrome?.set || !hana.chrome?.onAction) return;
  try {
    chromeListener = hana.chrome.onAction(async (event) => {
      const run = event.kind === "action" && actions.get(event.actionId);
      return { status: run && await run() ? "handled" : "rejected" };
    });
    await hana.chrome.set({
      revision: 1,
      actions: [...actions.keys()].map((id) => ({ id, label: byId(id).textContent, kind: "callback" })),
    });
    byId("fallback-actions").hidden = true;
    if (pinnedToBottom) list.scrollTop = list.scrollHeight;
  } catch {
    chromeListener?.();
    chromeListener = null;
  }
}

let drag = null;
let dragged = false;
scrollButton.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || drag) return;
  dragged = false;
  const inset = parseFloat(getComputedStyle(scrollButton).getPropertyValue("--scroll-inset"));
  drag = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    left: scrollButton.offsetLeft - inset,
    top: scrollButton.offsetTop - inset,
    inset,
  };
  scrollButton.setPointerCapture(event.pointerId);
});
scrollButton.addEventListener("pointermove", (event) => {
  if (drag?.id !== event.pointerId) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!dragged && Math.hypot(dx, dy) < 5) return;
  dragged = true;
  scrollButton.classList.add("dragging");
  const { clientWidth, clientHeight } = scrollButton.parentElement;
  const width = clientWidth - scrollButton.offsetWidth - 2 * drag.inset;
  const height = clientHeight - scrollButton.offsetHeight - 2 * drag.inset;
  const fraction = (offset, space) => space > 0 ? Math.min(1, Math.max(0, offset / space)) : 0;
  scrollButton.style.setProperty("--scroll-x", fraction(drag.left + dx, width));
  scrollButton.style.setProperty("--scroll-y", fraction(drag.top + dy, height));
});
scrollButton.addEventListener("lostpointercapture", () => {
  drag = null;
  scrollButton.classList.remove("dragging");
});
scrollButton.addEventListener("click", (event) => {
  if (event.detail > 0 && dragged) return;
  list.scrollTop = list.scrollHeight;
  updateScrollButton();
  list.focus({ preventScroll: true });
});
list.addEventListener("scroll", updateScrollButton, { passive: true });
const stopTheme = followTheme();
window.addEventListener("beforeunload", () => {
  stopped = true;
  poller.stop();
  for (const timer of noticeTimers.values()) clearTimeout(timer);
  activeListener?.();
  chromeListener?.();
  stopTheme();
});

hana.ready();
void registerChrome();
void startSessionTracking().then(() => { if (!activeSession) return poller.refresh(); });
