import { shellVariant } from "../core/explain.mjs";
import { findProcessRecord, limitOutput } from "../core/lifecycle.mjs";
import { fileToolInput } from "../core/file-ops.mjs";

function executionDetails(result) {
  const details = result?.details && typeof result.details === "object" ? result.details : {};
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

export function compactHanaResult(result) {
  const { details, exec, backgroundTask } = executionDetails(result);
  const output = outputText(exec, result, details, true);
  const clipped = limitOutput(output);
  const { processId, terminalId, shell, shellFamily, shellRequested, workdir, exitCode, durationMs } = exec;
  return { details: {
    execCommand: { processId, terminalId, shell, shellFamily, shellRequested, workdir, exitCode, durationMs },
    backgroundTask: { taskId: backgroundTask.taskId, processId: backgroundTask.processId, terminalId: backgroundTask.terminalId },
    taskId: details.taskId, terminalId: details.terminalId, exitCode: details.exitCode, durationMs: details.durationMs,
    output: clipped.output,
    outputPreviewTruncated: clipped.outputTruncated || hostOutputTruncated(exec, details, output),
  } };
}

function hanaFileResult(event) {
  const result = event.result ?? event.partialResult;
  if (result?.fileOutcome) return result.fileOutcome;
  const details = result?.details ?? {};
  const output = outputText({}, result, details, true);
  const rejected = details.staleWriteRefused === true || /permission.*denied|access.*denied|refused/i.test(details.errorCode ?? "");
  const failed = event.isError === true || result?.isError === true || Boolean(details.errorCode)
    || /^(?:Error:|[A-Z][A-Z_0-9]+:|Could not (?:edit|find)|Cannot |No replacement|Found \d+ occurrences|oldText|Edit tool input is invalid)/.test(output);
  const succeeded = /^Successfully (?:wrote \d+ bytes to |replaced \d+ block\(s\) in )/.test(output) || Boolean(details.sessionFile);
  return { ...limitOutput(output), toolStatus: rejected ? "rejected" : failed ? "failed" : succeeded ? "succeeded" : "unknown",
    operation: details.sessionFile?.operation };
}

export function compactHanaFileEvent(event, limit) {
  const input = fileToolInput("hana", event.toolName, event.args);
  return { ...event, args: undefined,
    ...(input ? { fileInput: { ...input, rawCommand: input.rawCommand.slice(0, limit).replace(/[\uD800-\uDBFF]$/, ""), commandTruncated: input.rawCommand.length > limit } } : {}),
    ...(event.type === "tool_execution_end" ? { result: { fileOutcome: hanaFileResult(event) } } : { result: undefined }) };
}

export function createHanaAdapter() {
  const stdinCalls = new Map();

  normalizeHanaToolEvent.forget = root => {
    for (const [key,item] of stdinCalls) if (!root || item.root === root) stdinCalls.delete(key);
  };
  return normalizeHanaToolEvent;

  function normalizeHanaToolEvent(event, sessionPath, identity, records, explain) {
    if (!event || !identity || !sessionPath || !identity.rootSessionId || !identity.sessionId) return null;
    if (!["tool_execution_start", "tool_execution_update", "tool_execution_end"].includes(event.type)) return null;
    records = records.filter(record => !record.rootSessionId || record.rootSessionId === identity.rootSessionId);
    const toolName = typeof event.toolName === "string" ? event.toolName : "";
    const args = event.args && typeof event.args === "object" ? event.args : {};
    const isStart = event.type === "tool_execution_start";
    const isEnd = event.type === "tool_execution_end";
    const result = isEnd ? event.result : event.partialResult;
    const { details, exec, backgroundTask } = executionDetails(result);
    const callId = typeof event.toolCallId === "string" ? event.toolCallId : "";

    if (["write", "edit"].includes(toolName) && callId) {
      const existing = records.find((record) => record.sessionId === identity.sessionId && record.commandId === callId);
      const file = event.fileInput ?? fileToolInput("hana", toolName, args)
        ?? (existing?.kind === "file" ? { kind: "file", toolName, fileActions: existing.fileActions } : null);
      if (!file) return null;
      const outcome = hanaFileResult(event);
      const fileActions = file.fileActions.map((item) => toolName === "write" && outcome.toolStatus === "succeeded"
        ? { ...item, action: outcome.operation === "created" ? "create" : "write",
          ...(outcome.operation === "modified" ? { note: "已有内容将被替换" } : {}) } : item);
      return {
        schemaVersion: 1, sessionId: identity.sessionId, rootSessionId: identity.rootSessionId, source: identity.source,
        commandId: callId, ...file, fileActions,
        type: isStart ? "command.submitted" : isEnd ? "command.exited" : "command.output",
        ...(isStart ? { startedAt: Date.now() } : isEnd ? { endedAt: Date.now() } : {}),
        output: outcome.output, hostOutputTruncated: outcome.outputTruncated, toolStatus: outcome.toolStatus,
      };
    }

    if (toolName === "write_stdin") {
      const key = JSON.stringify([identity.rootSessionId, identity.sessionId, callId]);
      const now = Date.now();
      for (const [id,item] of stdinCalls) if (now > item.until) stdinCalls.delete(id);
      if (isStart && !identity.finishing && callId) {
        const record = findProcessRecord(records,identity.sessionId,processIdOf(args,{},{}));
        if (record) stdinCalls.set(key,{record,root:identity.rootSessionId,until:now+3600000});
        return null;
      }
      if (!isEnd || !callId) return null;
      const poll = stdinCalls.get(key);
      stdinCalls.delete(key);
      if (identity.finishing && !poll) return null;
      const processId = processIdOf(args, exec, backgroundTask) ?? poll?.record.processId;
      const record = findProcessRecord(records, identity.sessionId, processId);
      if (!record || poll && (poll.record !== record || poll.root !== identity.rootSessionId)) return null;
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
