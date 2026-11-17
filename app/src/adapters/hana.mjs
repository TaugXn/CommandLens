import { shellVariant } from "../core/explain.mjs";
import { findProcessRecord } from "../core/lifecycle.mjs";

function resultDetails(result) {
  return result && typeof result === "object" && result.details && typeof result.details === "object" ? result.details : {};
}

function executionDetails(result) {
  const details = resultDetails(result);
  return {
    details,
    exec: details.execCommand && typeof details.execCommand === "object" ? details.execCommand : {},
    backgroundTask: details.backgroundTask && typeof details.backgroundTask === "object" ? details.backgroundTask : {},
  };
}

function outputText(exec, result, details = {}, allowTextFallback = false) {
  const chunks = [];
  if (typeof exec.stdout === "string" && exec.stdout) chunks.push(exec.stdout);
  if (typeof exec.stderr === "string" && exec.stderr) chunks.push(exec.stderr);
  if (!chunks.length && typeof exec.output === "string" && exec.output) chunks.push(exec.output);
  if (!chunks.length && typeof details.output === "string" && details.output) chunks.push(details.output);
  if (!chunks.length && typeof details.stdout === "string" && details.stdout) chunks.push(details.stdout);
  if (!chunks.length && typeof details.stderr === "string" && details.stderr) chunks.push(details.stderr);
  if (!chunks.length && typeof result?.output === "string" && result.output) chunks.push(result.output);
  if (!chunks.length && allowTextFallback && Array.isArray(result?.content)) {
    const textBlock = result.content.find((block) => block?.type === "text" && typeof block.text === "string");
    if (textBlock?.text) chunks.push(textBlock.text);
  }
  return chunks.join("\n");
}

function hostOutputTruncated(exec, details, output) {
  return exec.truncated === true
    || details.truncated === true
    || details.outputPreviewTruncated === true
    || Boolean(details.truncation)
    || /\[exec_command output truncated\]/i.test(output);
}

function shellOf(args, exec) {
  const reported = [exec.shell, exec.shellFamily, exec.shellRequested, args.shell];
  return reported.find((shell) => typeof shell === "string" && shell.trim() && !["auto", "unknown"].includes(shellVariant(shell)))
    ?? reported.find((shell) => typeof shell === "string" && shell.trim()) ?? null;
}

function processIdOf(args, exec, task) {
  const value = exec.processId ?? task.processId ?? args.process_id ?? args.processId;
  return typeof value === "string" || typeof value === "number" ? String(value) : null;
}

function terminalIdOf(exec, task, details, processId) {
  const value = exec.terminalId ?? task.terminalId ?? details.terminalId ?? processId;
  return typeof value === "string" || typeof value === "number" ? String(value) : null;
}

function isWriteStdin(name) {
  return name === "write_stdin";
}

export function createHanaAdapter() {
  const stdinCalls = new Map();

  return function normalizeHanaToolEvent(event, sessionPath, identity, records, explain) {
    if (!event || !identity || !sessionPath || !identity.rootSessionId || !identity.sessionId) return null;
    if (!["tool_execution_start", "tool_execution_update", "tool_execution_end"].includes(event.type)) return null;
    const toolName = typeof event.toolName === "string" ? event.toolName : "";
    const args = event.args && typeof event.args === "object" ? event.args : {};
    const isStart = event.type === "tool_execution_start";
    const isEnd = event.type === "tool_execution_end";
    const result = isEnd ? event.result : event.partialResult;
    const { details, exec, backgroundTask } = executionDetails(result);
    const callId = typeof event.toolCallId === "string" ? event.toolCallId : "";

    if (isWriteStdin(toolName)) {
      if (isStart) {
        const processId = processIdOf(args, {}, {});
        if (callId && processId) stdinCalls.set(`${identity.sessionId}\u0000${callId}`, processId);
        return null;
      }
      if (!isEnd || !callId) return null;
      const processId = processIdOf(args, exec, backgroundTask) ?? stdinCalls.get(`${identity.sessionId}\u0000${callId}`) ?? null;
      stdinCalls.delete(`${identity.sessionId}\u0000${callId}`);
      const record = findProcessRecord(records, identity.sessionId, processId);
      if (!record) return null;
      const output = outputText(exec, result, details, false);
      const exitCode = Number.isInteger(exec.exitCode) ? exec.exitCode : Number.isInteger(details.exitCode) ? details.exitCode : null;
      const hostTruncated = hostOutputTruncated(exec, details, output);
      const base = {
        schemaVersion: 1,
        sessionId: record.sessionId,
        rootSessionId: record.rootSessionId,
        source: record.source,
        commandId: record.commandId,
        processId: processId ?? record.processId,
        terminalId: record.terminalId ?? record.processId,
        shell: record.shell,
        workdir: record.workdir,
        startedAt: record.startedAt,
        output,
        outputMode: "append",
        outputEventId: callId,
        hostOutputTruncated: hostTruncated,
        durationMs: Number.isFinite(exec.durationMs) ? exec.durationMs : undefined,
      };
      if (Number.isInteger(exitCode)) return { ...base, type: "command.exited", exitCode, endedAt: Date.now() };
      if (output) return { ...base, type: "command.output", ...(event.isError ? { errorMessage: "后续状态读取返回错误；未据此判断原进程失败。" } : {}) };
      return null;
    }

    if (toolName !== "exec_command" || !callId) return null;
    const existing = records.find((record) => record.sessionId === identity.sessionId && record.commandId === callId);
    const rawCommand = typeof args.cmd === "string" ? args.cmd : typeof args.command === "string" ? args.command : existing?.command ?? "";
    const actualShell = shellOf(args, exec) ?? existing?.shell ?? null;
    const workdir = typeof exec.workdir === "string" ? exec.workdir : typeof args.workdir === "string" ? args.workdir : existing?.workdir ?? null;
    const processId = processIdOf(args, exec, backgroundTask);
    const terminalId = terminalIdOf(exec, backgroundTask, details, processId);
    const taskIdValue = backgroundTask.taskId ?? details.taskId;
    const taskId = typeof taskIdValue === "string" ? taskIdValue : null;
    const explanation = existing?.explanation && (existing.commandTruncated
      || shellVariant(existing.shell) === shellVariant(actualShell))
      ? existing.explanation
      : explain(rawCommand, actualShell);
    const output = outputText(exec, result, details, true);
    const exitCode = Number.isInteger(exec.exitCode) ? exec.exitCode : Number.isInteger(details.exitCode) ? details.exitCode : null;
    const hostTruncated = hostOutputTruncated(exec, details, output);
    const base = {
      schemaVersion: 1,
      sessionId: identity.sessionId,
      rootSessionId: identity.rootSessionId,
      source: identity.source,
      commandId: callId,
      processId,
      terminalId,
      taskId,
      rawCommand,
      shell: actualShell,
      workdir,
      explanation,
      output,
      outputMode: "snapshot",
      hostOutputTruncated: hostTruncated,
      durationMs: Number.isFinite(exec.durationMs) ? exec.durationMs : Number.isFinite(details.durationMs) ? details.durationMs : undefined,
    };

    if (isStart) return { ...base, type: "command.submitted", startedAt: Date.now() };
    if (!isEnd) {
      if (processId) return { ...base, type: "command.running" };
      if (output) return { ...base, type: "command.output" };
      return null;
    }
    if (Number.isInteger(exitCode)) return { ...base, type: "command.exited", exitCode, endedAt: Date.now() };
    if (processId) return { ...base, type: "command.running" };
    if (event.isError) return { ...base, type: "command.failed", endedAt: Date.now(), errorMessage: "命令执行工具返回错误。" };
    return { ...base, type: "command.unknown", endedAt: Date.now(), errorMessage: "工具调用已结束，但宿主未提供进程退出证据。" };
  };
}
