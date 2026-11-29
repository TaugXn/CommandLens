export function bindControls(invoke, refreshed = async () => {}) {
  const message = document.getElementById("management-status");
  if (!message) return;
  const buttons = Array.from(document.querySelectorAll("[data-control]"));
  for (const button of buttons) button.addEventListener("click", async () => {
    buttons.forEach((node) => { node.disabled = true; });
    const action = button.dataset.control;
    message.textContent = action === "update" ? "下载／安装中…" : action === "check" ? "检查中…" : "正在加载…";
    try {
      const result = await invoke(action);
      if (result.error || result.ok === false) throw new Error(`${result.path ?? ""} ${result.error}`);
      if (action === "check") {
        message.textContent = `当前 ${result.current} · ${result.available ? "可更新到" : "最新正式版"} ${result.version}\n${result.notes}`;
        document.querySelector('[data-control="update"]').hidden = !result.available;
      } else if (action === "update") message.textContent = result.message ?? (result.status === "up_to_date" ? "已是最新版" : `更新状态：${result.status}`);
      else { message.textContent = `${result.path} · 已加载 ${result.count} 条规则${action === "update-defaults" ? ` · 保留自定义 ${result.preservedCustom} 条，从默认区迁入 ${result.migrated} 条` : ""}${result.conflicts?.length ? ` · 同 ID 保留自定义优先：${result.conflicts.join("、")}` : ""}${result.backup ? ` · 备份：${result.backup}` : ""}`; await refreshed(); }
    } catch (error) { message.textContent = `失败：${error.message}，可点击重试。`; }
    finally { buttons.forEach((node) => { node.disabled = false; }); }
  });
}
