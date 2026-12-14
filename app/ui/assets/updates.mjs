export function updateController(request, render, persistent = false) {
  let busy = null, queued = false, stopped = false, timer, day;
  let hideTimer, deadlineTimer, lastProgress;
  let offer, choice, dismissed;
  function dismiss() {
    dismissed = offer && day + "/" + offer.version;
    offer = choice = undefined;
    clearTimeout(hideTimer);
    render({});
  }
  function show(result) {
    if (offer && (!result.version || result.version === offer.version)) return;
    if (persistent && result.version) offer = result;
    if (result.busy && result.message === lastProgress) return;
    lastProgress = result.busy ? result.message : undefined;
    clearTimeout(hideTimer);
    render(result);
    if (result.message && !offer) hideTimer = setTimeout(() => render({}), 3000);
  }

  async function run(action, version) {
    if (stopped) return;
    if (busy) {
      if (offer && version && ["auto","check"].includes(busy)) choice ??= [action,version];
      if (busy === "auto" && action === "check" && !queued) {
        queued = true;
        show({ busy: true, message: "正在检查更新…" });
      }
      return;
    }
    const automatic = action === "auto";
    if (action === "install") offer = undefined;
    if (action === "check" && !offer) dismissed = undefined;
    busy = action;
    day = new Date().toDateString();
    if (!automatic) show({ busy: true, message: action === "install" ? "正在准备更新…" : action === "later" ? "正在保存…" : "正在检查更新…" });
    try {
      const deadline = new Promise((_, reject) => {
        deadlineTimer = setTimeout(() => reject(new Error(action === "install"
          ? "等待安装结果超时，请核对宿主版本。" : "检查更新超时，请稍后重试。")), action === "install" ? 180_000 : 15_000);
      });
      const send = input => Promise.race([request(input), deadline]);
      let result = await send(version ? { action, version } : { action });
      let retried = false;
      while (!stopped && result.busy) {
        if (!automatic && result.message) show(result);
        await Promise.race([new Promise(resolve => { timer = setTimeout(resolve, 350); }), deadline]);
        if (stopped) return;
        result = await send(action === "later" ? {action,version} : { action: automatic ? "auto" : "status" });
        if (action === "check" && !result.busy && !result.version && !result.message && !result.type) {
          if (retried) throw new Error("未收到检查结果，请稍后重试。");
          retried = true;
          result = await send({ action: "check" });
        }
      }
      if (stopped) return;
      if (action === "check" && !result.message && !result.version && !result.type)
        throw new Error("未收到检查结果，请稍后重试。");
      if (offer && action === "later") {
        if (result.message || result.version) throw new Error(result.message || "稍后提醒未保存，请重试。");
        dismiss();
        return;
      }
      if (choice || (result.version && day + "/" + result.version === dismissed)) return;
      if (result.version) result.message = "发现新版本 v" + result.version + "，当前版本 v" + result.current +
        "。\n\n" + (result.notes || "发布者未提供更新说明。");
      if (queued && !result.message) return;
      queued = false;
      show(result);
    } catch (error) {
      if ((!automatic || queued) && !stopped) {
        queued = false;
        const message = error.message || "无法确认更新结果，请稍后重试。";
        if (offer && action === "later") render({ ...offer, error:message });
        else show({ message });
      }
    } finally {
      clearTimeout(timer);
      clearTimeout(deadlineTimer);
      busy = null;
      if (choice) {
        const next = choice;
        choice = undefined;
        queued = false;
        await run(...next);
      } else if (queued) {
        queued = false;
        await run("check");
      }
    }
  }
  function checkDay() {
    if (!document.hidden && day !== new Date().toDateString()) void run("auto");
  }
  document.addEventListener("visibilitychange", checkDay);
  void run("auto");
  return { run, show, dismiss, stop() {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(hideTimer);
    clearTimeout(deadlineTimer);
    document.removeEventListener("visibilitychange", checkDay);
  } };
}

export function mountProgramUpdates(container, request, openPackage, showNotice, persistent = true) {
  const controller = updateController(request, result => {
    container.replaceChildren();
    if (showNotice && result.type === "latest") {
      container.hidden = true;
      showNotice(result.message);
      return;
    }
    container.hidden = !result.message;
    if (!result.message) return;
    const text = document.createElement("div");
    text.className = "update-notes";
    for (const row of result.message.split(/\r?\n/)) {
      const block = document.createElement("div");
      if (row.startsWith("• ")) block.className = "update-item";
      block.textContent = row || "\u00a0";
      text.append(block);
    }
    if (result.error) {
      const error = document.createElement("div");
      error.textContent = result.error;
      container.append(error);
    }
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
      catch { if (text.isConnected) controller.show({ message: "宿主未打开安装包。" + result.message }); }
    });
    if (!result.busy) button("收起", controller.dismiss);
  }, persistent);
  window.addEventListener("beforeunload", controller.stop);
  return controller;
}
