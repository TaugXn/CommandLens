import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { MAX_COMMAND_LENGTH, MAX_RECORDS, limitOutput } from "../../app/src/core/lifecycle.mjs";
import { codexFileChanges, fileToolInput } from "../../app/src/core/file-ops.mjs";

const cache = new Map();
const fileLimit = 400, byteLimit = 32 * 1024 * 1024;
let cachedBytes = 0;
function forgetTranscript(file) {
  cachedBytes -= cache.get(file)?.bytes ?? 0;
  cache.delete(file);
}

function patchFailure(call, payload, endedAt) {
  const blocks = Array.isArray(payload.output) ? payload.output.filter((block) => block?.type === "input_text" && typeof block.text === "string").map((block) => block.text)
    : typeof payload.output === "string" ? [payload.output] : [];
  const codeMode = call.toolName === "exec";
  // Use the runtime's failed-script envelope, never text printed by a successful script.
  const error = codeMode ? /^Script failed\r?\n/.test(blocks[0] ?? "")
    && blocks.at(-1)?.match(/^Script error:\r?\n(apply_patch verification failed:[\s\S]*)$/)?.[1]
    : blocks.join("\n");
  if (typeof error !== "string" || !error.startsWith("apply_patch verification failed:")) return null;
  const failedPath = error.match(/^apply_patch verification failed: Failed to find expected lines in ([^\r\n]+):\r?\n/)?.[1];
  const file = codeMode ? {
    kind: "file", toolName: "apply_patch", fileActions: failedPath ? [{ action: "modify", path: failedPath }] : [],
    fileActionsIncomplete: true, rawCommand: "宿主未提供原始补丁；文件明细仅来自补丁校验失败返回。",
  } : call.file;
  if (!file) return null;
  const clipped = limitOutput(error);
  return {
    schemaVersion: 1, sessionId: call.sessionId, rootSessionId: call.sessionId,
    commandId: codeMode ? `code-mode-patch:${payload.call_id}` : payload.call_id,
    ...file, rawCommand: file.rawCommand.slice(0, MAX_COMMAND_LENGTH),
    commandTruncated: file.commandTruncated === true || file.rawCommand.length > MAX_COMMAND_LENGTH,
    type: "command.exited", toolStatus: "failed", workdir: call.workdir,
    startedAt: call.startedAt, endedAt, turnId: call.turnId,
    ...(codeMode ? { codeModeFailure: true, failedPath } : {}),
    output: clipped.output, hostOutputTruncated: clipped.outputTruncated,
  };
}

function workdirOf(value) {
  if (typeof value !== "string") return undefined;
  if (!value.startsWith("file:")) return value;
  try { return fileURLToPath(value); } catch { return value; }
}

async function readTranscript(transcript, priority = false) {
  const { size, mtimeMs, ctimeMs, ino, dev } = await stat(transcript);
  const saved = cache.get(transcript);
  if (saved?.size === size && saved.mtimeMs === mtimeMs && saved.ctimeMs === ctimeMs && saved.ino === ino && saved.dev === dev) return saved.data;
  if (saved) forgetTranscript(transcript);
  const commands = new Map();
  const calls = new Map();
  const failures = new Map();
  let sessionId, workdir, malformed = false, partial = false;
  const input = createReadStream(transcript, { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      if (partial) malformed = true;
      partial = line.trim() === "{";
      if (partial) continue;
      if (!line.trimStart().startsWith("{")) { malformed = true; continue; }
      let entry;
      try { entry = JSON.parse(line); } catch { malformed = true; continue; }
      const payload = entry.payload;
      if (entry.type === "session_meta") {
        sessionId = payload?.id ?? payload?.session_id;
        workdir = workdirOf(payload?.cwd);
        continue;
      }
      if (entry.type === "response_item") {
        if (payload?.type === "custom_tool_call" && ["exec", "apply_patch"].includes(payload.name) && typeof payload.call_id === "string" && typeof sessionId === "string") {
          const file = payload.name === "apply_patch" ? fileToolInput("codex", "apply_patch", payload.input) : undefined;
          calls.set(payload.call_id, { toolName: payload.name, sessionId, workdir, startedAt: Date.parse(entry.timestamp),
            turnId: payload.internal_chat_message_metadata_passthrough?.turn_id,
            ...(file ? { file: { ...file, rawCommand: file.rawCommand.slice(0, MAX_COMMAND_LENGTH), commandTruncated: file.rawCommand.length > MAX_COMMAND_LENGTH } } : {}) });
        } else if (payload?.type === "custom_tool_call_output" && calls.has(payload.call_id)) {
          const failure = patchFailure(calls.get(payload.call_id), payload, Date.parse(entry.timestamp));
          if (failure) failures.set(failure.commandId, failure);
        }
        continue;
      }
      const { item, thread_id: thread } = payload ?? {};
      if (entry.type !== "event_msg" || !["item_started", "item_completed"].includes(payload?.type)
        || !["CommandExecution", "FileChange"].includes(item?.type) || typeof item.id !== "string" || typeof thread !== "string") continue;
      sessionId ??= thread;
      if (thread !== sessionId) continue;
      const prior = commands.get(item.id);
      const running = payload.type === "item_started" || ["in_progress", "inProgress", "running"].includes(item.status);
      if (running && prior && prior.type !== "command.running") continue;
      if (prior?.type === "command.exited" && (Number.isInteger(prior.exitCode) ||
          prior.toolStatus === "rejected" || prior.toolStatus === "succeeded" ||
          (prior.toolStatus === "failed" && !(item.status === "failed" && Number.isInteger(item.exit_code))))) continue;
      if (item.type === "FileChange") {
        const previous = commands.get(item.id);
        const endedAt = Number.isFinite(payload.completed_at_ms) ? payload.completed_at_ms : Date.parse(entry.timestamp);
        const startedAt = previous?.startedAt ?? (Number.isFinite(payload.started_at_ms) ? payload.started_at_ms : endedAt);

        const raw = `宿主结构化文件变更（未提供原始补丁）：\n${JSON.stringify(item.changes ?? {}, null, 2)}`;
        const output = [item.stdout, item.stderr].filter((value) => typeof value === "string").join("\n");
        const clipped = limitOutput(output);
        commands.set(item.id, {
          schemaVersion: 1, sessionId, rootSessionId: sessionId, commandId: item.id, kind: "file", toolName: "apply_patch",
          type: running ? "command.running" : "command.exited",
          toolStatus: ({ completed: "succeeded", failed: "failed", declined: "rejected" })[item.status] ?? "unknown",
          ...codexFileChanges(item.changes),
          rawCommand: raw.slice(0, MAX_COMMAND_LENGTH), commandTruncated: raw.length > MAX_COMMAND_LENGTH || item.truncated === true,
          workdir, startedAt, endedAt: running ? undefined : endedAt,
          startedAtFromCompletion: previous?.startedAtFromCompletion ?? (!running && !Number.isFinite(payload.started_at_ms)),
          output: clipped.output, hostOutputTruncated: clipped.outputTruncated || item.output_truncated === true,
        });
        continue;
      }
      const argv = item.command;
      const command = Array.isArray(argv) ? argv.at(-1) : argv;
      if (typeof command !== "string" || !command.trim()) continue;
      const executable = Array.isArray(argv) && typeof argv[0] === "string" ? argv[0] : "";
      const shell = executable.split(/[\\/]/).at(-1).toLowerCase() || null;
      const exitCode = Number.isInteger(item.exit_code) &&
        (item.status === "completed" || (item.status === "failed" && item.exit_code !== 0)) ? item.exit_code : null;
      const toolStatus = item.status === "declined" ? "rejected" : item.status === "failed" ? "failed" : undefined;
      const durationMs = Number.isFinite(item.duration?.secs) ? item.duration.secs * 1000 + (item.duration.nanos ?? 0) / 1_000_000 : undefined;
      const endedAt = Number.isFinite(payload.completed_at_ms) ? payload.completed_at_ms : Date.parse(entry.timestamp);
      const previous = commands.get(item.id);
      const startedAt = Number.isFinite(payload.started_at_ms) ? payload.started_at_ms
        : previous?.startedAt ?? (Number.isFinite(endedAt) ? endedAt - (durationMs ?? 0) : undefined);
      const clipped = typeof item.aggregated_output === "string" ? limitOutput(item.aggregated_output) : {};
      workdir ??= workdirOf(item.cwd);
      commands.set(item.id, {
        schemaVersion: 1, sessionId, rootSessionId: sessionId, commandId: item.id,
        type: running ? "command.running" : exitCode !== null || toolStatus ? "command.exited" : "command.unknown", toolStatus,
        rawCommand: command, commandTruncated: item.command_truncated === true || item.truncated === true, shell, workdir: workdirOf(item.cwd) ?? workdir,
        startedAt, endedAt: running ? undefined : endedAt, durationMs, exitCode,
        processId: item.process_id == null ? undefined : String(item.process_id),
        output: clipped.output, hostOutputTruncated: clipped.outputTruncated === true,
      });
    }
  } finally {
    lines.close();
    input.destroy();
  }
  for (const [id, failure] of failures) if (!commands.has(id)) commands.set(id, failure);
  const events = [...commands.values()].sort((a, b) => a.startedAt - b.startedAt).slice(-MAX_RECORDS);
  const data = { sessionId, workdir, events, malformed, partial };
  const bytes = Buffer.byteLength(JSON.stringify(data)) * 2;
  if (!malformed && !partial && bytes <= byteLimit && !cache.has(transcript)) {
    const full = () => cache.size >= fileLimit || cachedBytes + bytes > byteLimit;
    // Avoid evicting the next file in the same enumeration.
    if (priority) while (full()) forgetTranscript(cache.keys().next().value);
    if (!full()) {
      cache.set(transcript,{size,mtimeMs,ctimeMs,ino,dev,data,bytes});
      cachedBytes += bytes;
    }
  }
  return data;
}

export async function codexTranscripts(selected, issues = {}, onlySession = false) {
  const root = path.join(process.env.CODEX_HOME || path.join(homedir(), ".codex"), "sessions");
  const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch((error) => {
    if (error.code === "ENOENT") return [];
    if (["EACCES","EPERM"].includes(error.code)) { issues.denied = 1; return []; }
    throw error;
  });
  const files = entries.filter((entry) => entry.isFile() && entry.name.startsWith("rollout-") && entry.name.endsWith(".jsonl"));
  const sessions = new Array(files.length);
  const present = new Set(files.map(file=>path.join(file.parentPath,file.name)));
  for (const key of cache.keys()) if (!present.has(key)) forgetTranscript(key);
  // Admit a selected miss only after every existing cache entry has had its turn.
  // Keep the original directory order for equal timestamps.
  const order = [...files.keys()];
  const priority = selected ? files.findIndex(file => file.name.endsWith("-" + selected + ".jsonl")) : -1;
  if (priority >= 0) order.push(...order.splice(priority, 1));
  for (const index of order) {
    const file = files[index];
    if (onlySession && !file.name.endsWith("-" + selected + ".jsonl")) continue;
    const transcript = path.join(file.parentPath, file.name);
    const data = await readTranscript(transcript, index === priority).catch(error=>{
      const kind = ["EACCES","EPERM"].includes(error.code) ? "denied" : "unreadable";
      issues[kind] = (issues[kind] || 0)+1;
      forgetTranscript(transcript);
    });
    if (data?.malformed) issues.unreadable = (issues.unreadable || 0)+1;
    if (typeof data?.sessionId !== "string" || !file.name.endsWith(`-${data.sessionId}.jsonl`)) continue;
    sessions[index] = { ...data, transcript };
  }
  return sessions.filter(Boolean);
}

function validTranscript({transcriptPath,sessionId}) {
  return typeof transcriptPath === "string" && path.isAbsolute(transcriptPath)
    && path.basename(transcriptPath).startsWith("rollout-") && path.basename(transcriptPath).endsWith("-"+sessionId+".jsonl");
}

export async function hookTranscript(event, requireComplete = false) {
  if (!validTranscript(event)) return [];
  const data = await readTranscript(event.transcriptPath).catch(()=>null);
  if (requireComplete && (data?.malformed || data?.partial || data?.sessionId !== event.sessionId || !data.events.length)) return null;
  return data ? data.events.filter(row=>row.sessionId===event.sessionId) : null;
}

export async function enrichCodexEvents(events, sessionId, nativeEvents, boundary = 0) {
  if (!nativeEvents) {
    const hook = events.findLast(validTranscript);
    if (!hook) return events;
    nativeEvents = await hookTranscript(hook) ?? [];
  }
  if (boundary) nativeEvents = nativeEvents.filter(row=>row.startedAt > boundary);
  const commands = new Map(nativeEvents.filter((event) => event.sessionId === sessionId).map((event) => [event.commandId, event]));
  const starts = events.filter((event) => event.sessionId === sessionId && event.kind === "file" && event.type === "command.submitted" && !commands.has(event.commandId));
  const matches = new Map();
  for (const failure of commands.values()) {
    if (!failure.codeModeFailure) continue;
    const candidates = starts.filter((event) => {
      if (event.turnId && failure.turnId ? event.turnId !== failure.turnId : event.startedAt < failure.startedAt || event.startedAt > failure.endedAt) return false;
      if (!failure.failedPath) return true;
      const windows = /^[a-z]:[\\/]|^\\\\/i.test(failure.failedPath);
      const api = windows ? path.win32 : path.posix;
      const key = (value) => {
        const directory = event.workdir ?? failure.workdir;
        if (!directory && !api.isAbsolute(value)) return null;
        const resolved = api.resolve(directory ?? "", value);
        return windows ? resolved.toLowerCase() : resolved;
      };
      return event.fileActions.some((item) => key(item.path) === key(failure.failedPath));
    });
    const duringCall = candidates.filter((event) => event.startedAt >= failure.startedAt && event.startedAt <= failure.endedAt);
    matches.set(failure.commandId, duringCall.length ? duringCall : candidates);
  }
  for (const [id, candidates] of matches) {
    if (candidates.length !== 1) continue;
    const start = candidates[0];
    if ([...matches.values()].filter((entries) => entries.some((entry) => entry.commandId === start.commandId)).length !== 1) continue;
    const failure = commands.get(id);
    commands.delete(id);
    commands.set(start.commandId, { ...failure, commandId: start.commandId, nativeCommandId: id,
      startedAt: start.startedAt <= failure.endedAt ? start.startedAt : failure.startedAt, rawCommand: start.rawCommand, commandTruncated: start.commandTruncated === true,
      fileActions: start.fileActions, fileActionsIncomplete: start.fileActionsIncomplete === true });
  }
  for (const event of events) {
    const native = commands.get(event.commandId);
    if (native?.kind !== "file") continue;
    if (event.type === "command.exited" && ["succeeded","failed","rejected"].includes(event.toolStatus)
        && (native.type === "command.running" || native.toolStatus === "unknown")) {
      commands.set(event.commandId, { ...native, type:event.type, toolStatus:event.toolStatus,
        endedAt:event.endedAt, durationMs:event.durationMs, output:event.output, hostOutputTruncated:event.hostOutputTruncated });
    }
    if (event.type === "command.submitted") {
      if (native.startedAtFromCompletion && Number.isFinite(event.startedAt)) {
        commands.set(event.commandId, { ...native, startedAt: event.startedAt, startedAtFromCompletion: false });
      }
      if (event.kind === "file" && event.rawCommand) {
        commands.set(event.commandId, { ...commands.get(event.commandId), rawCommand:event.rawCommand,
          commandTruncated:event.commandTruncated === true });
      }
    }
  }
  const seen = new Set();
  const completed = new Map();
  const enriched = events.map((event) => {
    const execution = commands.get(event.commandId);
    if (!execution) return event;
    seen.add(event.commandId);
    if (execution.kind === "file") {
      // Native structured changes are authoritative, including completion-only calls.
      if (event.type === "command.submitted") return { ...event, ...execution, type: execution.type === "command.running" ? execution.type : "command.submitted" };
      return execution;
    }
    const saved = event.rawCommand;
    const rawCommand = (saved?.length === MAX_COMMAND_LENGTH || saved && event.commandTruncated) && execution.rawCommand.startsWith(saved) ? execution.rawCommand : saved;
    const update = {
      ...event, rawCommand, shell: execution.shell ?? event.shell,
      workdir: event.workdir ?? execution.workdir,
      startedAt: execution.startedAt ?? event.startedAt,
      durationMs: execution.durationMs ?? event.durationMs,
      processId: execution.processId ?? event.processId,
      ...(rawCommand !== saved ? { commandTruncated: execution.commandTruncated === true } : {}),
    };
    // An explicit Post owns its outcome, output and end time together.
    if (Number.isInteger(event.exitCode) && event.exitCode !== execution.exitCode) {
      completed.delete(event.commandId);
      return { ...event, rawCommand, commandTruncated: update.commandTruncated, startedAt: update.startedAt };
    }
    if (event.type !== "command.submitted" && execution.output !== undefined) {
      update.output = execution.output;
      update.hostOutputTruncated = execution.hostOutputTruncated;
    }
    if (event.type === "command.submitted" && execution.type === "command.running") {
      return { ...update, type: "command.running", output: execution.output, hostOutputTruncated: execution.hostOutputTruncated };
    }
    if (event.type === "command.submitted" && execution.type === "command.unknown") {
      completed.set(event.commandId, { ...update, type: "command.unknown", endedAt: execution.endedAt,
        output: execution.output, hostOutputTruncated: execution.hostOutputTruncated });
    }
    if (event.type !== "command.submitted") completed.delete(event.commandId);
    if (execution.type === "command.exited" && !Number.isInteger(event.exitCode)) {
      const result = {
        ...update, type: "command.exited", exitCode: execution.exitCode, toolStatus: execution.toolStatus,
        endedAt: execution.endedAt ?? event.endedAt,
        output: execution.output ?? update.output,
        hostOutputTruncated: execution.output !== undefined ? execution.hostOutputTruncated : update.hostOutputTruncated,
      };
      if (event.type !== "command.submitted") {
        return result;
      }
      completed.set(event.commandId, result);
    }
    return update;
  });
  for (const event of commands.values()) {
    if (event.kind === "file" && seen.has(event.commandId) && event.type !== "command.running") completed.set(event.commandId, event);
  }
  return [...enriched, ...completed.values(), ...[...commands.values()].filter((event) => !seen.has(event.commandId))];
}
