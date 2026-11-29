import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { recentCodexSessions, recentCommands } from "./hooks/store.mjs";
import { panelRecord } from "./records.mjs";

const version = "1.0.0";
const uri = "ui://command-lens/codex";
const mimeType = "text/html;profile=mcp-app";
const resource = { uri, name: "命令透镜", mimeType };
const ui = { resourceUri: uri, visibility: ["app"] };
const tools = [
  {
    name: "open_panel", title: "命令透镜", description: "打开本地命令透镜面板。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    _meta: { ui, "openai/ui": { entrypoints: [{ type: "thread" }] } },
  },
  {
    name: "read_panel", title: "刷新命令透镜", description: "为面板读取最近的会话及所选会话的本地记录。",
    inputSchema: { type: "object", properties: { sessionId: { type: "string", minLength: 1 } }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    _meta: { ui },
  },
];

async function panelHtml() {
  const [html, css, box, list, app] = await Promise.all(
    ["codex.html", "panel.css", "command-box.mjs", "record-list.mjs", "codex.js"]
      .map((file) => readFile(new URL(`./panel/${file}`, import.meta.url), "utf8")),
  );
  // MCP Apps receive a single HTML document; reuse the local browser panel's renderer.
  const js = [box, list, app].join("\n").replace(/^import .*;\r?\n|^export (?=function )/gm, "");
  return html.replace("<!-- styles -->", () => `<style>${css}</style>`)
    .replace("<!-- script -->", () => `<script>${js}</script>`);
}

function invalidParams() {
  return { code: -32602, message: "Invalid params" };
}

async function handle(method, params) {
  switch (method) {
    case "initialize":
      return {
        protocolVersion: ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"].includes(params.protocolVersion)
          ? params.protocolVersion : "2025-11-25",
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: "command-lens", version },
      };
    case "ping": return {};
    case "tools/list": return { tools };
    case "resources/list": return { resources: [resource] };
    case "resources/templates/list": return { resourceTemplates: [] };
    case "resources/read":
      if (params.uri !== uri) throw invalidParams();
      return { contents: [{ uri, mimeType, text: await panelHtml() }] };
    case "tools/call": {
      const args = params.arguments ?? {};
      if (!args || typeof args !== "object" || Array.isArray(args)) throw invalidParams();
      if (params.name === "open_panel" && !Object.keys(args).length) {
        return { content: [{ type: "text", text: "请在命令透镜面板中选择会话。" }] };
      }
      if (params.name !== "read_panel" || Object.keys(args).some((key) => key !== "sessionId")
        || (Object.hasOwn(args, "sessionId") && (typeof args.sessionId !== "string" || !args.sessionId.trim()))) {
        throw invalidParams();
      }
      const sessions = await recentCodexSessions();
      const records = sessions.some(({ id }) => id === args.sessionId)
        ? (await recentCommands("codex", args.sessionId)).map(panelRecord) : [];
      return { content: [], _meta: { sessions, records } };
    }
    default: throw { code: -32601, message: "Method not found" };
  }
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
const send = (response) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...response })}\n`);
for await (const line of input) {
  let request;
  try { request = JSON.parse(line); } catch {
    send({ id: null, error: { code: -32700, message: "Parse error" } });
    continue;
  }
  if (request?.jsonrpc !== "2.0" || typeof request.method !== "string") {
    send({ id: null, error: { code: -32600, message: "Invalid request" } });
    continue;
  }
  if (!Object.hasOwn(request, "id")) continue;
  try {
    send({ id: request.id, result: await handle(request.method, request.params ?? {}) });
  } catch (error) {
    send({ id: request.id, error: Number.isInteger(error.code) ? error : { code: -32603, message: "读取本地面板失败。" } });
  }
}
