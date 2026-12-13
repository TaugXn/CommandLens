export function mountRuleControls(request, refresh) {
  const container = document.getElementById("rule-controls");
  container.innerHTML = `
    <div class="rule-row">
      <button type="button" aria-expanded="false">规则文件</button>
      <button type="button" data-action="reload">重新加载</button>
      <button type="button" id="check-update">检查更新</button>
    </div>
    <div class="rule-menu" hidden>
      <button type="button" data-action="builtin">打开默认规则文件</button>
      <button type="button" data-action="custom">打开自定义规则文件</button>
    </div>
    <button type="button" id="update-defaults" hidden>更新默认词典</button>
    <div class="rule-confirm" hidden>
      更新将重置默认规则的改写、删除和清空。会先备份现有默认文件，保留自定义规则。
      <button type="button" data-action="replace">确认更新</button>
      <button type="button" id="cancel-update">取消</button>
    </div>
    <div role="status"></div>
    <div role="status" id="program-update" hidden></div>`;
  const toggle = container.querySelector("button");
  const menu = container.querySelector(".rule-menu");
  const update = container.querySelector("#update-defaults");
  const confirm = container.querySelector(".rule-confirm");
  const feedback = container.querySelector('[role="status"]');
  let paths, openErrorTimer, busy = false;
  function showFeedback(message, temporary = false) {
    clearTimeout(openErrorTimer);
    feedback.textContent = message;
    if (temporary) openErrorTimer = setTimeout(() => { feedback.textContent = ""; }, 10_000);
  }
  function showMenu(visible) {
    menu.hidden = !visible;
    toggle.setAttribute("aria-expanded", String(visible));
  }
  toggle.onclick = () => showMenu(menu.hidden);
  update.onclick = () => { confirm.hidden = false; };
  container.querySelector("#cancel-update").onclick = () => { confirm.hidden = true; };

  function sync(info) {
    if (!info) return;
    paths = info.paths ?? paths;
    update.hidden = !info.updateAvailable;
    if (update.hidden) confirm.hidden = true;
    if (info.error) showFeedback(info.error);
  }

  for (const button of container.querySelectorAll("[data-action]")) {
    button.onclick = async () => {
      if (busy) return;
      busy = true;
      showMenu(false);
      confirm.hidden = true;
      const action = button.dataset.action;
      for (const item of container.querySelectorAll("button")) item.disabled = true;
      try {
        const result = await request(action);
        if (!result?.ok) throw new Error(result?.error || "宿主未批准或未完成操作。");
        if (result.path) showFeedback("");
        else {
          sync(result);
          showFeedback(action === "reload" ? "规则已重新加载（" + result.count + " 条）。"
            : "默认词典已更新。" + (result.backup ? "备份：" + result.backup : "原默认文件已删除。")
              + (result.conflicts.length ? " 自定义优先：" + result.conflicts.join("、") : ""));
          await refresh();
        }
      } catch (error) {
        const file = paths?.[action];
        showFeedback(error.message + (file && !error.message.includes(file) ? " " + file : ""),
          action === "builtin" || action === "custom");
      } finally {
        busy = false;
        for (const item of container.querySelectorAll("button")) item.disabled = false;
      }
    };
  }
  return sync;
}
