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
let revision = 0;
let pinnedToBottom = true;
let pollTimer = null;
let activeListener = null;
let stopped = false;
let feedbackTimer = null;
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
  if (target === feedback) {
    clearTimeout(feedbackTimer);
    if (message && !error) feedbackTimer = setTimeout(() => showNotice(""), 3000);
  }
}

function isAtBottom() {
  return list.scrollHeight - list.scrollTop - list.clientHeight <= 2;
}

function statusLabel(status, exitCode, file = false) {
  if (status === "pending") return ["…", "处理中"];
  if (status === "running") return ["↻", "运行中"];
  if (status === "succeeded") return ["✓", file ? "工具调用成功" : "进程正常退出"];
  if (status === "rejected") return ["×", "工具调用被拒绝"];
  if (status === "failed") return ["×", Number.isInteger(exitCode) ? `失败，退出码 ${exitCode}` : "失败"];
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
  const type = textElement("span", "type-badge", isFile ? record.fileView.label : "终端");
  const command = textElement("span", "command-text", isFile ? record.fileView.title : record.command || "（命令原文不可用）");
  const [icon, label] = statusLabel(record.status, record.exitCode, isFile);
  const status = textElement("span", `status-badge ${record.status}`, icon);
  status.setAttribute("role", "img");
  status.setAttribute("aria-label", label);
  line.append(badge, type, command, status);
  const summaryText = isFile ? record.fileView.summary : record.explanation?.summary ?? "解释暂不可用。";
  const summary = textElement("span", "record-summary", !isFile && expanded.has(record.id)
    ? record.explanation?.summaryLines?.join("\n") || summaryText : summaryText);
  const characters = Array.from(command.textContent.replace(/\s+/gu, " ").trim());
  const preview = characters.length > 100 ? `${characters.slice(0, 99).join("")}…` : characters.join("");
  article.title = isFile ? record.fileView.items.map((item) => item.description).join("\n") : `${preview}\n${summaryText}`;
  if (isFile) summary.hidden = !summaryText;
  button.append(line, summary);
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
    const commandHeader = document.createElement("div");
    commandHeader.className = "detail-topline";
    commandHeader.append(textElement("p", "detail-heading", record.commandTruncated ? "已保存的命令片段" : "命令原文"));
    const copy = textElement("button", "copy-button", "复制");
    copy.type = "button";
    copy.addEventListener("click", async (event) => {
      event.stopPropagation();
      try {
        await hana.clipboard.writeText({ text: record.command ?? "" });
        showNotice("命令已复制到剪贴板。");
      } catch (error) { showNotice(error.message || "复制失败。", true); }
    });
    commandHeader.append(copy);
    detail.append(commandHeader, textElement("pre", "command-full", record.command ?? ""));

    const detailList = document.createElement("ul");
    detailList.className = "detail-list";
    const lines = record.explanation?.effects ?? [];
    for (const line of lines) detailList.append(textElement("li", "", line));
    if (lines.length) detail.append(textElement("p", "detail-heading", "可能导致："), detailList);
    if (record.commandTruncated) detail.append(textElement("p", "detail-list", "命令原文超过本地保存上限，已截断。可展开的内容不包含被丢弃部分。"));

    if (record.errorMessage) detail.append(textElement("p", "detail-list", record.errorMessage));
    if (record.output || record.outputTruncated || record.hostOutputTruncated) {
      const outputDetails = document.createElement("details");
      outputDetails.className = "output-details";
      outputDetails.open = outputExpanded.has(record.id);
      outputDetails.addEventListener("toggle", () => {
        if (outputDetails.open) outputExpanded.add(record.id);
        else outputExpanded.delete(record.id);
      });
      const outputLabel = `输出${record.outputTruncated || record.hostOutputTruncated ? "（不完整）" : ""}`;
      outputDetails.append(textElement("summary", "", outputLabel));
      const outputText = record.output || "宿主已标记输出不完整，但未提供可显示文本。";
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
  const focusTarget = [".record-main", ".copy-button", ".output-details summary"].find((selector) => document.activeElement.matches(selector));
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
  byId("rule-upgrade").hidden = !snapshot.defaultRulesUpdateAvailable;
  showNotice(notices.join(" · "), Boolean(snapshot.ruleError || snapshot.persistenceWarning), notice);
  if (changed) renderList();
}

async function loadSnapshot(full = false) {
  if (stopped) return;
  const session = activeSession;
  const requestedRevision = revision;
  const after = full ? "" : `?after=${requestedRevision}`;
  const snapshot = await api(`/snapshot${after}`);
  if (session === activeSession) applySnapshot(snapshot, full || requestedRevision === 0);
}

async function chooseSession(session) {
  const sessionId = session?.sessionId ?? null;
  if (sessionId === activeSession?.sessionId && (session?.sessionPath ?? null) === (activeSession?.sessionPath ?? null)) return;
  activeSession = session ? { ...session } : null;
  revision = 0;
  records.clear();
  expanded.clear();
  outputExpanded.clear();
  originalExpanded.clear();
  emptyState.textContent = session ? "当前聊天还没有可显示的记录" : "尚未选择聊天";
  showNotice("");
  renderList(false);
  try {
    await api("/bind", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, sessionPath: session?.sessionPath ?? null }),
    });
    await loadSnapshot(true);
  } catch (error) {
    showNotice(error.message || "无法绑定当前聊天。", true);
  }
}

async function startSessionTracking() {
  activeListener = hana.sessions.onActiveChanged(
    ({ current }) => { void chooseSession(current).catch((error) => showNotice(error.message, true)); },
    (error) => showNotice(error?.message || "当前聊天订阅已停止。请重新打开卡片。", true),
  );
  try {
    await chooseSession(await hana.sessions.getActive());
  } catch (error) {
    emptyState.textContent = "无法读取当前聊天";
    showNotice(error.message || "请授予会话读取权限后重试。", true);
  }
}

async function openRules() {
  try {
    const { path } = await api("/rules-file");
    const result = await hana.resources.open({ resource: { kind: "local-file", path }, mode: "preview" });
    if (!result.opened) throw new Error("宿主未打开规则文件。");
    showNotice("已请求打开规则文件。");
    return true;
  } catch (error) { showNotice(error.message || "打开规则文件失败。", true); }
}

async function reloadRules() {
  if (byId("reload-rules").disabled) return false;
  byId("reload-rules").disabled = true;
  try {
    const result = await api("/rules/reload", { method: "POST" });
    showNotice(`规则已重新加载（${result.count} 条）。`);
    await loadSnapshot(true);
    return true;
  } catch (error) {
    showNotice(error.message || "规则文件无效；上一份有效规则仍在使用。", true);
    await loadSnapshot(true).catch(() => {});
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
    await loadSnapshot(true);
    if (sessionId === null || session === activeSession) {
      showNotice(sessionId === null ? "全部记录已清空。" : "当前聊天的记录已清空。");
    }
    return true;
  } catch (error) { showNotice(error.message || "清空记录失败。", true); }
}

async function replaceDefaults() {
  const button = byId("replace-defaults");
  button.disabled = true;
  try {
    const { backup, migrated, preservedCustom, conflicts } = await api("/rules/replace-defaults", { method: "POST" });
    await loadSnapshot(true);
    showNotice(`默认规则已更新，保留自定义规则 ${preservedCustom} 条，其中从默认区迁入 ${migrated} 条。${conflicts?.length ? `同 ID 冲突保留自定义区优先：${conflicts.join("、")}。` : ""}备份文件：${backup}`);
  } catch (error) {
    showNotice(error.message || "替换默认规则失败。", true);
    await loadSnapshot(true).catch(() => {});
  } finally { button.disabled = false; }
}

byId("replace-defaults").addEventListener("click", () => confirmAction(
  "更新随包默认规则？默认区已有内置规则的改写和删除会重置。自行新增的规则、自定义区及笔记会保留，同 ID 的自定义规则仍优先。",
  "保留自增规则并更新",
  replaceDefaults,
));

const actions = new Map([
  ["check-update", async () => {
    showNotice("检查中… 当前版本 1.0.0");
    try {
      const result = await api("/updates/check", { method: "POST" });
      showNotice(result.available ? `可更新到 ${result.version}。${result.notes}\n请让 Agent 运行 update.mjs download hana，校验后通过 extension_manager 提交安装审阅，并在确认后查询结果。`
        : `已是最新版（当前 ${result.current}，最新正式版 ${result.version}）。`);
      return true;
    } catch (error) { showNotice(`检查失败：${error.message}，可重试。`, true); return false; }
  }],
  ["open-rules", openRules],
  ["reload-rules", reloadRules],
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
  if (pollTimer) clearInterval(pollTimer);
  clearTimeout(feedbackTimer);
  activeListener?.();
  chromeListener?.();
  stopTheme();
});

hana.ready();
void registerChrome();
void startSessionTracking().then(() => {
  pollTimer = setInterval(() => { void loadSnapshot(false).catch((error) => showNotice(error.message, true)); }, 1800);
});
