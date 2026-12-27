export function mountRuleControls(request, refresh) {
  const container = document.getElementById("rule-controls");
  container.innerHTML = `
    <div class="rule-row">
      <button type="button" aria-expanded="false">打开规则文件</button>
      <button type="button" data-action="reload">重新加载</button>
      <button type="button" id="check-update">检查更新</button>
    </div>
    <div class="rule-menu" hidden>
      <button type="button" data-action="builtin">打开默认规则文件</button>
      <button type="button" data-action="custom">打开自定义规则文件</button>
    </div>
    <div role="status"></div>
    <div role="status" id="program-update" hidden></div>`;
  const toggle = container.querySelector("button");
  const menu = container.querySelector(".rule-menu");
  const feedback = container.querySelector('[role="status"]');
  let paths, feedbackTimer, lastError, busy = false;
  function showFeedback(message, openError = false) {
    feedback.classList.toggle("open-error",openError);
    clearTimeout(feedbackTimer);
    feedback.textContent = message;
    if (message) feedbackTimer = setTimeout(() => { feedback.textContent = ""; }, 3000);
  }
  function showMenu(visible) {
    menu.hidden = !visible;
    toggle.setAttribute("aria-expanded", String(visible));
  }
  toggle.onclick = () => showMenu(menu.hidden);

  function sync(info) {
    if (!info) return;
    paths = info.paths ?? paths;
    if (info.error && info.error !== lastError) showFeedback(info.error);
    lastError = info.error;
  }

  for (const button of container.querySelectorAll("[data-action]")) {
    button.onclick = async () => {
      if (busy) return;
      busy = true;
      showMenu(false);
      const action = button.dataset.action;
      for (const item of container.querySelectorAll("button")) item.disabled = true;
      let result;
      try {
        result = await request(action);
        if (!result?.ok) throw new Error(result?.error || "宿主未批准或未完成操作。");
        if (result.path) showFeedback("");
        else {
          sync(result);
          showFeedback("规则已重新加载（" + result.count + " 条）。");
          await refresh();
        }
      } catch (error) {
        const file = result?.path ?? paths?.[action];
        showFeedback(error.message + (file && !error.message.includes(file) ? " " + file : ""),action !== "reload");
      } finally {
        busy = false;
        for (const item of container.querySelectorAll("button")) item.disabled = false;
      }
    };
  }
  window.addEventListener("beforeunload", () => clearTimeout(feedbackTimer));
  return sync;
}
