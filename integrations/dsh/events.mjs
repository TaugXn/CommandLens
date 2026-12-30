import { fileToolInput } from "../../app/src/core/file-ops.mjs";

export function fromDsh(sessionId, entries) {
  const events = [];
  const calls = new Map();
  const exits = new Map();
  const duplicates = new Set();
  for (const { event } of entries) {
    if (event?.type === "plugin:command-lens/exit" && typeof event.data?.callId === "string"
      && Number.isInteger(event.data.exitCode)) exits.set(event.data.callId, event.data.exitCode);
  }
  for (const { event } of entries) {
    const { type, data, time } = event ?? {};
    const timestamp = typeof time === "number" ? time : Date.parse(time);
    if (type === "tool/call" && data?.callId != null) {
      let args;
      try { args = JSON.parse(data.arguments); } catch { continue; }
      const file = fileToolInput("dsh", data.name, args);
      if (!file && (!["bash", "pwsh"].includes(data.name) || typeof args?.command !== "string" || !args.command.trim())) continue;
      const commandId = String(data.callId);
      const start = {
        schemaVersion: 1, sessionId, rootSessionId: sessionId, commandId,
        rawCommand: args.command, shell: data.name, workdir: args.workdir, startedAt: timestamp,
        ...file,
      };
      if (calls.has(commandId)) duplicates.add(commandId);
      calls.set(commandId, start);
      events.push({ ...start, type: "command.submitted" });
    }
  }
  for (const id of duplicates) events.push({ ...calls.get(id), type: "command.unknown" });
  for (const { event } of entries) {
    if (event?.type === "tool/result") {
      const { data, time } = event;
      if (data?.message?.source?.callId == null) continue;
      const timestamp = typeof time === "number" ? time : Date.parse(time);
      const start = calls.get(String(data?.message?.source?.callId));
      if (!start || duplicates.has(start.commandId)) continue;
      const exitCode = exits.get(start.commandId);
      const content = Array.isArray(data.message.content) ? data.message.content : [];
      let output = content.filter((block) => block?.type === "text" && typeof block.text === "string")
        .map(({ text }) => text).join("\n");
      if (/^\(no output\)(?:\r?\n\[exit code: -?\d+\])?$/.test(output.trim())) output = "";
      if (start.kind === "file") {
        const unknown = data.error?.name === "ToolOutcomeUnknownError";
        const rejected = /\[sandbox: file access denied under [\w-]+ mode\]|^Error: the user rejected escalating this operation/m.test(output);
        const fileActions = start.fileActions.map((item) => start.toolName === "write" && data.message.isError !== true
          ? { ...item, action: data.meta?.operation === "create" ? "create" : "write",
            ...(data.meta?.operation === "update" ? { note: "已有内容将被替换" } : {}) } : item);
        events.push({ ...start, fileActions, type: "command.exited", endedAt: timestamp, output: "",
          toolStatus: unknown ? "unknown" : rejected ? "rejected" : data.message.isError === true ? "failed" : "succeeded" });
        continue;
      }
      let outcome = "command.unknown";
      if (Number.isInteger(exitCode)) outcome = "command.exited";
      else if (data.message.isError === true && data.error?.name !== "ToolOutcomeUnknownError") outcome = "command.failed";
      events.push({ ...start, type: outcome, exitCode, output, endedAt: timestamp });
    }
  }
  return events;
}
