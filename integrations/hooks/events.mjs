import { fileToolInput } from "../../app/src/core/file-ops.mjs";

const phases = new Set(["PreToolUse", "PostToolUse", "PostToolUseFailure"]);

function outputText(response) {
  if (typeof response === "string") return response;
  if (typeof response?.output === "string") return response.output;
  if (Array.isArray(response)) return response.filter((block) => ["text", "input_text"].includes(block?.type) && typeof block.text === "string").map((block) => block.text).join("\n");
  if (Array.isArray(response?.content)) return response.content.filter((block) => block?.type === "text").map((block) => block.text).join("\n");
  return [response?.stdout, response?.stderr].filter((value) => typeof value === "string" && value.length).join("\n");
}

export function fromHook(host, input, now = Date.now()) {
  const { session_id: sessionId, tool_use_id: commandId, hook_event_name: phase,
    tool_name: tool, tool_input: args } = input ?? {};
  if (!sessionId || typeof sessionId !== "string" || !commandId || typeof commandId !== "string"
    || !phases.has(phase)) return null;
  const file = fileToolInput(host, tool, args, phase === "PostToolUse" ? input.tool_response : undefined);
  if (file) {
    const output = typeof input.error === "string" ? input.error : outputText(input.tool_response);
    const denied = input.tool_response?.status === "declined" || input.tool_response?.status === "denied";
    const failed = phase === "PostToolUseFailure" || input.tool_response?.isError === true || input.tool_response?.status === "failed"
      || host === "codex" && /^apply_patch verification failed:/.test(output);
    const succeeded = host !== "codex" || input.tool_response?.status === "completed" || input.tool_response?.success === true
      || /^Success\. Updated the following files:/.test(output);
    return {
      schemaVersion: 1, sessionId, rootSessionId: sessionId, commandId, ...file,
      workdir: input.cwd, transcriptPath: host === "codex" ? input.transcript_path : undefined, turnId: input.turn_id,
      type: phase === "PreToolUse" ? "command.submitted" : "command.exited",
      toolStatus: denied ? "rejected" : input.is_interrupt ? "unknown" : failed ? "failed" : succeeded ? "succeeded" : "unknown",
      ...(phase === "PreToolUse" ? { startedAt: now } : { endedAt: now }),
      output: "", durationMs: input.duration_ms,
    };
  }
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
