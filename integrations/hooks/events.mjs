const phases = new Set(["PreToolUse", "PostToolUse", "PostToolUseFailure"]);

function outputText(response) {
  if (typeof response === "string") return response;
  if (typeof response?.output === "string") return response.output;
  return [response?.stdout, response?.stderr].filter((value) => typeof value === "string" && value.length).join("\n");
}

export function fromHook(host, input, now = Date.now()) {
  const { session_id: sessionId, tool_use_id: commandId, hook_event_name: phase,
    tool_name: tool, tool_input: args } = input ?? {};
  if (!sessionId || typeof sessionId !== "string" || !commandId || typeof commandId !== "string"
    || !phases.has(phase)) return null;
  if (host === "claude" && tool !== "Bash" && tool !== "PowerShell") return null;
  if (host === "codex" && tool !== "Bash" && tool !== "exec_command") return null;
  const command = args?.command ?? args?.cmd;
  if (typeof command !== "string" || !command.trim()) return null;

  const event = {
    schemaVersion: 1,
    sessionId,
    rootSessionId: sessionId,
    commandId,
    rawCommand: command,
    shell: tool === "PowerShell" ? "powershell" : args.shell ?? (host === "claude" ? "bash" : null),
    workdir: args.workdir ?? input.cwd,
  };
  if (host === "codex" && typeof input.transcript_path === "string") event.transcriptPath = input.transcript_path;
  if (phase === "PreToolUse") return { ...event, type: "command.submitted", startedAt: now };

  let exitCode;
  let output = outputText(input.tool_response);
  if (host === "claude") {
    const failure = typeof input.error === "string" && input.error.match(/^Exit code (-?\d+)(?:\r?\n|$)/);
    exitCode = phase === "PostToolUseFailure" ? (failure ? Number(failure[1]) : null) : null;
    if (phase === "PostToolUseFailure" && typeof input.error === "string") {
      output = failure ? input.error.slice(failure[0].length) : input.error;
    }
  } else {
    exitCode = Number.isInteger(input.tool_response?.exit_code) ? input.tool_response.exit_code : null;
  }
  let type = "command.unknown";
  if (Number.isInteger(exitCode)) type = "command.exited";
  else if (phase === "PostToolUseFailure" && !input.is_interrupt) type = "command.failed";
  else if (host === "claude" && phase === "PostToolUse" && input.tool_response?.interrupted === false
    && input.tool_response.backgroundTaskId == null && args.run_in_background !== true) {
    type = "command.succeeded";
  }
  return { ...event, type, exitCode, output, endedAt: now, durationMs: input.duration_ms };
}
