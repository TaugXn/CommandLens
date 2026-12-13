export function updateController(request, render) {
  let busy = false, stopped = false, timer, day;
  async function run(action, version) {
    if (busy || stopped) return;
    const automatic = action === "auto";
    busy = true;
    day = new Date().toDateString();
    if (!automatic) render({ busy: true, message: action === "install" ? "正在准备更新…" : action === "later" ? "正在保存…" : "正在检查更新…" });
    try {
      let result = await request(version ? { action, version } : { action });
      while (!stopped && result.busy) {
        if (!automatic && result.message) render(result);
        await new Promise(resolve => { timer = setTimeout(resolve, 350); });
        if (!stopped) result = await request({ action: automatic ? "auto" : "status" });
      }
      if (stopped) return;
      if (result.version) result.message = "发现新版本 v" + result.version + "，当前版本 v" + result.current +
        "。" + (result.notes || "发布者未提供更新说明。");
      render(result);
    } catch (error) {
      if (!automatic && !stopped) render({ message: "无法确认更新结果。原会话可继续使用，请重开面板检查版本。" + error.message });
    } finally { busy = false; }
  }
  function checkDay() {
    if (!document.hidden && day !== new Date().toDateString()) void run("auto");
  }
  document.addEventListener("visibilitychange", checkDay);
  void run("auto");
  return { run, stop() {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", checkDay);
  } };
}

export function mountProgramUpdates(container, request, openPackage) {
  const controller = updateController(request, result => {
    container.replaceChildren();
    container.hidden = !result.message;
    if (!result.message) return;
    const text = document.createElement("div");
    text.textContent = result.message;
    container.append(text);
    function button(label, onClick) {
      const element = document.createElement("button");
      element.type = "button";
      element.className = "quiet-button";
      element.textContent = label;
      element.onclick = onClick;
      container.append(element);
    }
    if (result.version) {
      button(openPackage ? "下载并校验" : "立即更新", () => controller.run("install", result.version));
      button("稍后提醒", () => controller.run("later", result.version));
    }
    if (result.path && openPackage) button("打开安装包", async () => {
      try { await openPackage(result.path); }
      catch { text.textContent = "宿主未打开安装包。" + result.message; }
    });
    if (!result.busy) button("收起", () => { container.hidden = true; });
  });
  window.addEventListener("beforeunload", controller.stop);
  return controller;
}
