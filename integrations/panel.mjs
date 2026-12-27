import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { installPanelService, panelAddress, readPanelConfig } from "./panel-service.mjs";
import { ruleAction, ruleActions, ruleInfo } from "./rule-actions.mjs";
import { windowsUpdater } from "./update.mjs";
import { codexTranscripts } from "./hooks/codex-transcript.mjs";
import { panelRecord } from "./records.mjs";

const [host, mode, serviceConfig] = process.argv.slice(2);
const shared = host === "codex" && mode === "--serve";
if (shared && serviceConfig) process.env.COMMANDLENS_DATA_DIR = path.dirname(path.resolve(serviceConfig));
const observer = host === "antigravity" ? (await import("./hooks/antigravity.mjs")).createObserver() : null;
const { dataRoot, antigravityView, recentCodexSessions, recentCommands, ruleFiles } = await import("./hooks/store.mjs");
const configFile = path.resolve(dataRoot, "codex-panel.json");

if (observer && !mode) {
  await servePanel(host,null,{port:0,token:randomBytes(24).toString("hex")});
} else if (host === "codex" && ["--install", "--link"].includes(mode)) {
  try {
    console.log(mode === "--install" ? await installPanelService(configFile) : panelAddress(await readPanelConfig(configFile)));
  } catch (error) {
    console.error(error.code === "ENOENT" ? "请先运行 node integrations/panel.mjs codex --install。" : error.message);
    process.exitCode = 1;
  }
} else if (["claude", "codex"].includes(host) && mode && (shared || !mode.startsWith("--"))) {
  await servePanel(host, shared ? null : mode, shared ? await readPanelConfig(configFile) : {
    port: 0, token: randomBytes(24).toString("hex"),
  });
} else {
  console.error("用法：node integrations/panel.mjs claude|codex <会话 ID>，或 codex --install / --link");
  process.exitCode = 1;
}

function logWarning(issues) {
  return [issues?.missing && "尚未找到会话日志", issues?.denied && "无权读取日志 " + issues.denied + " 项",
    issues?.unreadable && "日志读取异常 " + issues.unreadable + " 项"].filter(Boolean).join("，");
}

async function sessionList() {
  const escapeText = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const issues = {};
  const view = observer ? await antigravityView(observer) : null;
  const sessions = view?.sessions ?? await recentCodexSessions(() => codexTranscripts(undefined,issues));
  const warning = logWarning(view?.issues ?? issues);
  const links = sessions.map(({ id, workdir, updatedAt }) => {
    const project = typeof workdir === "string" && workdir ? `${escapeText(workdir)} · ` : "";
    return `<li><a href="?session=${encodeURIComponent(id)}">${project}${escapeText(id.slice(-8))} · ${new Date(updatedAt).toLocaleString("zh-CN")}</a></li>`;
  });
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>命令透镜</title>
    <link rel="stylesheet" href="./panel.css"><main><div id="rule-controls"></div><p>选择 ${observer ? "Antigravity" : "Codex"} 会话</p>${warning ? "<p>"+warning+"</p>" : ""}
    ${links.length ? `<ol aria-label="最近记录的会话">${links.join("")}</ol>` : "<p>暂无命令记录。执行命令后刷新此页。</p>"}
    </main><script type="module" src="./panel.js"></script></html>`;
}

async function servePanel(host, sessionId, { port, token }) {
  const prefix = `/${token}/`;
  const files = new Map(await Promise.all([
    ["rule-controls.mjs", "text/javascript"], ["panel.html", "text/html"], ["panel.js", "text/javascript"],
    ["command-box.mjs", "text/javascript"], ["record-list.mjs", "text/javascript"], ["panel.css", "text/css"],
  ].map(async ([name, type]) => [name, [type, await readFile(new URL(`./panel/${name}`, import.meta.url))]])));
  files.set("polling.mjs", ["text/javascript", await readFile(new URL("../app/ui/assets/polling.mjs", import.meta.url))]);
  const [type, box] = files.get("command-box.mjs");
  files.set("command-box.mjs", [type, box.toString().replace("../../app/ui/assets/explanation.mjs", "./explanation.mjs")]);
  files.set("explanation.mjs", ["text/javascript", await readFile(new URL("../app/ui/assets/explanation.mjs", import.meta.url))]);
  files.set("updates.mjs", ["text/javascript", await readFile(new URL("../app/ui/assets/updates.mjs", import.meta.url))]);
  if (host === "claude") {
    const [mime,html] = files.get("panel.html");
    files.set("panel.html",[mime,html.toString().replace("<html ", '<html data-host="claude" ')]);
  }
  const updates = windowsUpdater(host);
  const server = createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'");
    if (request.headers.host !== `127.0.0.1:${port || server.address().port}` || !request.url?.startsWith(prefix)) {
      response.writeHead(404).end();
      return;
    }
    if (!sessionId && request.method === "POST" && request.url === `${prefix}shutdown`
      && request.headers.authorization === `Bearer ${token}`) {
      response.writeHead(204, { Connection: "close" }).end();
      server.close();
      return;
    }
    const url = new URL(request.url, "http://127.0.0.1");
    const route = url.pathname.slice(prefix.length);
    const current = sessionId ?? url.searchParams.get("session");
    const send = (type, data) => response.writeHead(200, { "Content-Type": `${type}; charset=utf-8` }).end(data);
    try {
      const update = /^(auto|check|status|(?:later|install)\/(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8}))$/.exec(route.slice(8));
      if (request.method === "POST" && request.headers.origin === "http://" + request.headers.host &&
        request.headers["x-commandlens"] === "panel" && update && request.url === prefix + "updates/" + update[1]) {
        send("application/json", JSON.stringify(await updates(...update[1].split("/"))));
      } else if (request.method === "POST" && request.headers.origin === "http://" + request.headers.host
        && request.headers["x-commandlens"] === "panel" && ruleActions.some(action => request.url === prefix + "rules/" + action)) {
        const result = await ruleAction(await ruleFiles(), route.slice("rules/".length));
        send("application/json", JSON.stringify(result));
      } else if (request.method !== "GET" || !url.pathname.startsWith(prefix)) response.writeHead(404).end();
      else if (route === "rules") send("application/json", JSON.stringify(ruleInfo(await (await ruleFiles()).load())));
      else if (!route && !current) send("text/html", await sessionList());
      else if (!route) send(...files.get("panel.html"));
      else if (route !== "panel.html" && files.has(route)) send(...files.get(route));
      else if (route === "health" && !sessionId) response.writeHead(204).end();
      else if (route === "records" && current) {
        const issues = {};
        const view = observer ? await antigravityView(observer,current,(await (await ruleFiles()).load()).rules) : null;
        const records = view?.records ?? await recentCommands(host,current,undefined,() => codexTranscripts(current,issues));
        const warning = logWarning(view?.issues ?? issues);
        if (warning) response.setHeader("X-CommandLens-Warning",encodeURIComponent(warning));
        send("application/json", JSON.stringify(records.map(panelRecord)));
      } else response.writeHead(404).end();
    } catch (error) {
      console.error(error.message);
      response.writeHead(500).end();
    }
  });
  if (observer) {
    observer.start();
    server.once("close",()=>observer.close());
  }
  server.listen(port, "127.0.0.1", () => {
    if (sessionId || observer) console.log(panelAddress({ port: server.address().port, token }));
  });
}
