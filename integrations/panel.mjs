import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { installPanelService, panelAddress, readPanelConfig } from "./panel-service.mjs";
import { panelRecord } from "./records.mjs";
import { control } from "./control.mjs";

const [host, mode, serviceConfig] = process.argv.slice(2);
const shared = host === "codex" && mode === "--serve";
if (shared && serviceConfig) process.env.COMMANDLENS_DATA_DIR = path.dirname(path.resolve(serviceConfig));
const { dataRoot, recentCodexSessions, recentCommands } = await import("./hooks/store.mjs");
const configFile = path.resolve(dataRoot, "codex-panel.json");

if (host === "codex" && ["--install", "--link"].includes(mode)) {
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

async function sessionList() {
  const escapeText = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const sessions = await recentCodexSessions();
  const links = sessions.map(({ id, workdir, updatedAt }) => {
    const project = typeof workdir === "string" && workdir ? `${escapeText(workdir)} · ` : "";
    return `<li><a href="?session=${encodeURIComponent(id)}">${project}${escapeText(id.slice(-8))} · ${new Date(updatedAt).toLocaleString("zh-CN")}</a></li>`;
  });
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>命令透镜</title>
    <link rel="stylesheet" href="./panel.css"><main><p>选择 Codex 会话</p>
    ${links.length ? `<ol aria-label="最近记录的会话">${links.join("")}</ol>` : "<p>暂无命令记录。执行命令后刷新此页。</p>"}
    </main></html>`;
}

async function servePanel(host, sessionId, { port, token }) {
  const prefix = `/${token}/`;
  const files = new Map(await Promise.all([
    ["panel.html", "text/html"], ["panel.js", "text/javascript"],
    ["command-box.mjs", "text/javascript"], ["record-list.mjs", "text/javascript"], ["controls.mjs", "text/javascript"], ["panel.css", "text/css"],
  ].map(async ([name, type]) => [name, [type, await readFile(new URL(`./panel/${name}`, import.meta.url))]])));
  const server = createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'");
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
    if (request.method === "POST" && request.url?.startsWith(`${prefix}control/`)
      && request.headers.origin === `http://127.0.0.1:${server.address().port}`) {
      try {
        const result = await control(host, request.url.slice(`${prefix}control/`.length));
        response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(result));
      } catch (error) { response.writeHead(422, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify({ error: error.message })); }
      return;
    }
    if (request.method !== "GET") {
      response.writeHead(404).end();
      return;
    }
    const url = new URL(request.url, "http://127.0.0.1");
    const route = url.pathname.slice(prefix.length);
    const current = sessionId ?? url.searchParams.get("session");
    const send = (type, data) => response.writeHead(200, { "Content-Type": `${type}; charset=utf-8` }).end(data);
    try {
      if (!url.pathname.startsWith(prefix)) response.writeHead(404).end();
      else if (!route && !current) send("text/html", await sessionList());
      else if (!route) send("text/html", files.get("panel.html")[1].toString().replace("<main>", `<main data-host="${host}">`));
      else if (route !== "panel.html" && files.has(route)) send(...files.get(route));
      else if (route === "health" && !sessionId) response.writeHead(204).end();
      else if (route === "records" && current) {
        const records = await recentCommands(host, current);
        send("application/json", JSON.stringify(records.map(panelRecord)));
      } else response.writeHead(404).end();
    } catch (error) {
      console.error(error.message);
      response.writeHead(500).end();
    }
  });
  server.listen(port, "127.0.0.1", () => {
    if (sessionId) console.log(panelAddress({ port: server.address().port, token }));
  });
}
