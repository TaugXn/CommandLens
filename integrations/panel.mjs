import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { recentCommands } from "./hooks/store.mjs";
import { statusLabels } from "./records.mjs";

const [host, sessionId] = process.argv.slice(2);
if (!["claude", "codex"].includes(host) || !sessionId) {
  console.error("用法：node integrations/panel.mjs claude|codex <会话 ID>");
  process.exit(1);
}

const prefix = `/${randomBytes(24).toString("hex")}/`;
const html = await readFile(new URL("./panel/panel.html", import.meta.url));
const js = await readFile(new URL("./panel/panel.js", import.meta.url));
const commandBox = await readFile(new URL("./panel/command-box.mjs", import.meta.url));
const css = await readFile(new URL("./panel/panel.css", import.meta.url));
const server = createServer(async (request, response) => {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'");
  if (request.method !== "GET" || request.headers.host !== `127.0.0.1:${server.address().port}`) {
    response.writeHead(404).end();
    return;
  }
  const send = (type, data) => response.writeHead(200, { "Content-Type": type }).end(data);
  if (request.url === prefix) send("text/html; charset=utf-8", html);
  else if (request.url === `${prefix}panel.js`) send("text/javascript; charset=utf-8", js);
  else if (request.url === `${prefix}command-box.mjs`) send("text/javascript; charset=utf-8", commandBox);
  else if (request.url === `${prefix}panel.css`) send("text/css; charset=utf-8", css);
  else if (request.url === `${prefix}records`) {
    try {
      const records = await recentCommands(host, sessionId);
      send("application/json; charset=utf-8", JSON.stringify(records.map((record) => ({
        id: record.id,
        command: record.fullCommand,
        summary: record.explanation.summary,
        status: statusLabels[record.status],
        exitCode: record.exitCode,
        output: record.output,
        outputTruncated: record.outputTruncated || record.hostOutputTruncated,
      }))));
    } catch {
      response.writeHead(500).end();
    }
  } else {
    response.writeHead(404).end();
  }
});
server.listen(0, "127.0.0.1", () => {
  console.log(`http://127.0.0.1:${server.address().port}${prefix}`);
});
