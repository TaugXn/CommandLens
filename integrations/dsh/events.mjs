export function fromDsh(sessionId, entries) {
  const events = [];
  const calls = new Map();
  const exits = new Map();
  for (const { event } of entries) {
    if (event?.type === "plugin:command-lens/exit" && typeof event.data?.callId === "string"
      && Number.isInteger(event.data.exitCode)) exits.set(event.data.callId, event.data.exitCode);
  }
  for (const { event } of entries) {
    const { type, data, time } = event ?? {};
    const timestamp = typeof time === "number" ? time : Date.parse(time);
    if (type === "tool/call" && ["bash", "pwsh"].includes(data?.name) && data.callId != null) {
      let args;
      try { args = JSON.parse(data.arguments); } catch { continue; }
      if (typeof args?.command !== "string" || !args.command.trim()) continue;
      const commandId = String(data.callId);
      const start = {
        schemaVersion: 1, sessionId, rootSessionId: sessionId, commandId,
        rawCommand: args.command, shell: data.name, workdir: args.workdir, startedAt: timestamp,
      };
      calls.set(commandId, start);
      events.push({ ...start, type: "command.submitted" });
    } else if (type === "tool/result") {
      const start = calls.get(String(data?.message?.source?.callId));
      if (!start) continue;
      const exitCode = exits.get(start.commandId);
      const content = Array.isArray(data.message.content) ? data.message.content : [];
      let output = content.filter((block) => block?.type === "text" && typeof block.text === "string")
        .map(({ text }) => text).join("\n");
      if (/^\(no output\)(?:\r?\n\[exit code: -?\d+\])?$/.test(output.trim())) output = "";
      let outcome = "command.unknown";
      if (Number.isInteger(exitCode)) outcome = "command.exited";
      else if (data.message.isError === true && data.error?.name !== "ToolOutcomeUnknownError") outcome = "command.failed";
      events.push({ ...start, type: outcome, exitCode, output, endedAt: timestamp });
    }
  }
  return events;
}
