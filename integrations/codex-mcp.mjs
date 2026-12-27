import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { ruleAction, ruleActions, ruleInfo } from "./rule-actions.mjs";
import { codexTranscripts } from "./hooks/codex-transcript.mjs";
import { antigravityView, recentCodexSessions, recentCommands, ruleFiles } from "./hooks/store.mjs";
import { panelRecord } from "./records.mjs";

import { windowsUpdater } from "./update.mjs";
import { validAction } from "../app/src/core/updates.mjs";

const antigravity = process.argv[2] === "--antigravity";
const observer = antigravity ? (await import("./hooks/antigravity.mjs")).createObserver() : null;
observer?.start();
const updates = windowsUpdater(antigravity ? "antigravity" : "codex");
const version = "2.2.0";
const uri = antigravity ? "ui://command-lens/antigravity" : "ui://command-lens/codex";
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
  ...[false, true].map(install => ({
    name: install ? "install_update" : "check_update",
    title: install ? "安装命令透镜更新" : "检查命令透镜更新",
    description: install ? "仅由面板确认下载并安装提示中的正式版。" : "检查正式版、读取进度或稍后提醒。",
    inputSchema: { type: "object", properties: {
      action: { type: "string", enum: install ? ["install"] : ["auto", "check", "status", "later"] },
      version: { type: "string" },
    }, required: install ? ["action", "version"] : ["action"], additionalProperties: false },
    annotations: { readOnlyHint: !install, openWorldHint: true },
    _meta: { ui },
  })),
  {
    name: "panel_rules", title: "操作命令透镜词典", description: "按面板选择打开本地规则文件或重新加载。",
    inputSchema: { type: "object", properties: { action: { type: "string", enum: ruleActions } }, required: ["action"], additionalProperties: false },
    annotations: { readOnlyHint: false },
    _meta: { ui },
  },
];

async function panelHtml() {
  const [html, css, box, list, controls, app] = await Promise.all(
    ["codex.html", "panel.css", "command-box.mjs", "record-list.mjs", "rule-controls.mjs", "codex.js"]
      .map((file) => readFile(new URL(`./panel/${file}`, import.meta.url), "utf8")),
  );
  // MCP Apps receive a single HTML document; reuse the local browser panel's renderer.
  const polling = await readFile(new URL("../app/ui/assets/polling.mjs", import.meta.url), "utf8");
  const updatesUi = await readFile(new URL("../app/ui/assets/updates.mjs", import.meta.url), "utf8");
  const explanation = await readFile(new URL("../app/ui/assets/explanation.mjs", import.meta.url), "utf8");
  const js = [explanation, box, list, polling, updatesUi, controls, app].join("\n").replace(/^import .*;\r?\n|^export (?=function )/gm, "");
  return html.replace("Codex 会话",antigravity ? "Antigravity 会话" : "Codex 会话").replace("<!-- styles -->", () => `<style>${css}</style>`)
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
      if (["install_update", "check_update"].includes(params.name)) {
        if (!validAction(args) || (params.name === "install_update") !== (args.action === "install")) throw invalidParams();
        return { content: [], _meta: await updates(args.action, args.version) };
      }
      if (params.name === "panel_rules") {
        if (Object.keys(args).length !== 1 || !ruleActions.includes(args.action)) throw invalidParams();
        return { content: [], _meta: await ruleAction(await ruleFiles(), args.action) };
      }
      if (params.name !== "read_panel" || Object.keys(args).some((key) => key !== "sessionId")
        || (Object.hasOwn(args, "sessionId") && (typeof args.sessionId !== "string" || !args.sessionId.trim()))) {
        throw invalidParams();
      }
      if (observer) {
        const loaded = await (await ruleFiles()).load();
        const {sessions,records,issues} = await antigravityView(observer,args.sessionId,loaded.rules);
        return {content:[],_meta:{sessions,records:records.map(panelRecord),issues,rules:ruleInfo(loaded)}};
      }
      let scan;
      const issues = {};
      const discover = () => scan ??= codexTranscripts(args.sessionId,issues);
      const sessions = await recentCodexSessions(discover);
      const loaded = await (await ruleFiles()).load();
      const records = sessions.some(({ id }) => id === args.sessionId)
        ? (await recentCommands("codex", args.sessionId, loaded.rules, discover)).map(panelRecord) : [];
      return { content: [], _meta: { sessions, records, rules: ruleInfo(loaded), ...(Object.keys(issues).length ? {issues} : {}) } };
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
observer?.close();
