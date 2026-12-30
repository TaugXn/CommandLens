import { filePresentation } from "./file-ops.mjs";

export const RECORD_SCHEMA_VERSION = 1;
export const RECORD_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_RECORDS = 400;
export const MAX_COMMAND_LENGTH = 8_000;
export const MAX_OUTPUT_LENGTH = 500;

export function limitOutput(output = "", outputTruncated = false) {
  return { output: output.slice(-MAX_OUTPUT_LENGTH), outputTruncated: outputTruncated || output.length > MAX_OUTPUT_LENGTH };
}

export function createEmptyState() {
  return {
    version: RECORD_SCHEMA_VERSION,
    records: [],
    bindings: [],
    activeRootId: null,
    blockedSessionIds: [],
    permissionNotice: null,
    nextSequence: 1,
    nextRevision: 1,
    clearRevision: 0,
    customRules: [],
    ruleError: null,
    trackingNotice: null,
  };
}

export function pruneRecords(records, now = Date.now()) {
  return [...records]
    .filter((record) => Number.isFinite(record.startedAt) && record.startedAt >= now - RECORD_RETENTION_MS)
    .sort((left, right) => left.startedAt - right.startedAt || left.sequence - right.sequence)
    .slice(-MAX_RECORDS);
}

function appendOutput(previous, next, mode) {
  if (typeof next !== "string" || !next) return { output: previous.output, outputTruncated: previous.outputTruncated };
  const combined = mode === "append" ? `${previous.output}${next}` : next;
  return limitOutput(combined, previous.outputTruncated);
}

function truncateCommand(command) {
  if (typeof command !== "string") return { command: "", truncated: false };
  return { command: command.slice(0, MAX_COMMAND_LENGTH).replace(/[\uD800-\uDBFF]$/, ""), truncated: command.length > MAX_COMMAND_LENGTH };
}

export function mergeCommandEvent(state, event, now = Date.now()) {
  if (!event || event.schemaVersion !== 1 || typeof event.commandId !== "string" || typeof event.rootSessionId !== "string") return state;
  const id = `${event.sessionId}\u0000${event.commandId}`;
  const records = state.records;
  const index = records.findIndex((record) => record.rootSessionId === event.rootSessionId && record.id === id);
  if (index < 0 && !["command.submitted", "command.running", "command.output", "command.exited", "command.unknown", "command.failed"].includes(event.type)) return state;

  if (index >= 0 && event.type === "command.submitted") return state;

  let record;
  if (index < 0) {
    const clipped = truncateCommand(event.rawCommand ?? "");
    const explanation = event.explanation ?? { summary: "解释暂不可用。", details: [], ruleVersion: 1 };
    record = {
      schemaVersion: RECORD_SCHEMA_VERSION,
      id,
      rootSessionId: event.rootSessionId,
      sessionId: event.sessionId,
      source: event.source === "child" ? "child" : "main",
      commandId: event.commandId,
      kind: event.kind === "file" ? "file" : "terminal",
      toolName: event.toolName ?? null,
      processId: null,
      terminalId: null,
      taskId: null,
      terminalTaskSettled: false,
      command: clipped.command,
      commandTruncated: clipped.truncated || event.commandTruncated === true,
      shell: typeof event.shell === "string" ? event.shell : null,
      workdir: typeof event.workdir === "string" ? event.workdir : null,
      explanation,
      ruleVersion: Number.isInteger(explanation.ruleVersion) ? explanation.ruleVersion : 1,
      status: event.type === "command.submitted" ? "pending" : "unknown",
      startedAt: Number.isFinite(event.startedAt) ? event.startedAt : Number.isFinite(event.durationMs) ? Math.max(0, (event.endedAt ?? now) - event.durationMs) : Number.isFinite(event.endedAt) ? event.endedAt : now,
      updatedAt: now,
      endedAt: null,
      durationMs: null,
      exitCode: null,
      output: "",
      outputTruncated: false,
      hostOutputTruncated: false,
      seenOutputEventIds: [],
      sequence: state.nextSequence,
      revision: 0,
    };
    state.nextSequence += 1;
    records.push(record);
  } else {
    record = records[index];
    if (["succeeded", "failed", "rejected", "unknown"].includes(record.status)
      && !(record.status === "unknown" && (event.type === "command.running" || event.type === "command.exited" || event.processId))) return state;
  }

  if (record.kind === "file") {
    if (event.fileActions) {
      record.fileActions = event.fileActions;
      record.fileActionsIncomplete = event.fileActionsIncomplete === true;
      record.fileView = filePresentation(record.fileActions, record.fileActionsIncomplete, event.workdir ?? record.workdir);
      record.explanation = { summary: record.fileView.summary, details: [], effects: [] };
    }
    if (typeof event.rawCommand === "string") {
      const clipped = truncateCommand(event.rawCommand);
      record.command = clipped.command;
      record.commandTruncated = clipped.truncated || event.commandTruncated === true;
    }
    if (Number.isFinite(event.endedAt)) record.endedAt = event.endedAt;
  }

  if (typeof event.processId === "string" && event.processId) record.processId = event.processId;
  if (typeof event.terminalId === "string" || typeof event.terminalId === "number") record.terminalId = String(event.terminalId);
  if (typeof event.taskId === "string" && event.taskId) record.taskId = event.taskId;
  if (typeof event.shell === "string" && event.shell) record.shell = event.shell;
  if (typeof event.workdir === "string" && event.workdir) record.workdir = event.workdir;
  if (event.explanation && typeof event.explanation.summary === "string") {
    record.explanation = event.explanation;
    record.ruleVersion = Number.isInteger(event.explanation.ruleVersion) ? event.explanation.ruleVersion : 1;
  }
  if (event.type === "command.running") record.status = "running";
  if (event.type === "command.unknown") {
    record.status = "unknown";
    if (Number.isFinite(event.endedAt)) record.endedAt = event.endedAt;
  }
  if (event.type === "command.failed") record.status = "failed";
  if (event.type === "command.exited") {
    record.status = record.kind === "file" ? (["succeeded", "failed", "rejected"].includes(event.toolStatus) ? event.toolStatus : "unknown")
      : Number.isInteger(event.exitCode) ? (event.exitCode === 0 ? "succeeded" : "failed") : ["rejected","failed"].includes(event.toolStatus) ? event.toolStatus : "unknown";
    record.exitCode = Number.isInteger(event.exitCode) ? event.exitCode : null;
    record.endedAt = Number.isFinite(event.endedAt) ? event.endedAt : now;
    if (event.terminalTaskSettled === true) record.terminalTaskSettled = true;
  }
  if (event.type === "command.failed") record.endedAt = Number.isFinite(event.endedAt) ? event.endedAt : now;
  if (Number.isFinite(event.durationMs) && event.durationMs >= 0) record.durationMs = event.durationMs;
  if (event.outputEventId && record.seenOutputEventIds.includes(event.outputEventId)) return state;
  if (record.kind !== "file" && typeof event.output === "string") {
    const updated = appendOutput(record, event.output, event.outputMode ?? "snapshot");
    record.output = updated.output;
    record.outputTruncated = updated.outputTruncated;
    record.hostOutputTruncated = record.hostOutputTruncated || event.hostOutputTruncated === true;
    if (event.outputEventId) record.seenOutputEventIds = [...record.seenOutputEventIds, event.outputEventId].slice(-64);
  }
  if (typeof event.errorMessage === "string" && event.errorMessage) record.errorMessage = event.errorMessage.slice(0, 1000);
  record.updatedAt = now;
  state.records = pruneRecords(records, now);
  return state;
}

export function recordsForSession(state, rootSessionId) {
  return pruneRecords(state.records).filter((record) => record.rootSessionId === rootSessionId);
}

export function findProcessRecord(records, sessionId, processId) {
  if (!sessionId || !processId) return null;
  const active = records.filter(record => record.sessionId === sessionId && record.processId === processId && record.endedAt == null && !["succeeded","failed","rejected"].includes(record.status));
  return active.length === 1 ? active[0] : null;
}
