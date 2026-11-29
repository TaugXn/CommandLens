import { canonicalShell, explainCommand, mergeRules } from "../app/src/core/explain.mjs";
import { createEmptyState, mergeCommandEvent, recordsForSession } from "../app/src/core/lifecycle.mjs";

export const statusLabels = {
  pending: "已提交", running: "运行中", succeeded: "成功", failed: "失败", rejected: "已拒绝", unknown: "结果未知",
};

export function panelRecord(record) {
  return {
    id: record.id,
    kind: record.kind ?? "terminal",
    fileView: record.fileView,
    toolName: record.toolName,
    command: record.fullCommand,
    summary: record.explanation.summary,
    summaryLines: Array.isArray(record.explanation.summaryLines) ? record.explanation.summaryLines : [],
    details: record.explanation.details,
    effects: Array.isArray(record.explanation.effects) ? record.explanation.effects : [],
    commandTruncated: record.commandTruncated,
    status: statusLabels[record.status],
    exitCode: record.exitCode,
    output: record.output,
    outputTruncated: record.outputTruncated || record.hostOutputTruncated,
  };
}

export function commandRecords(sessionId, events, rules) {
  const state = createEmptyState();
  const index = mergeRules(rules, []);
  const reportedSuccess = new Set();
  const latest = new Map();
  for (const event of events) {
    if (event.sessionId !== sessionId) continue;
    const input = latest.get(event.commandId) ?? {};
    if (typeof event.rawCommand === "string" && (!input.command
      || input.truncated && !event.commandTruncated
      || Boolean(input.truncated) === Boolean(event.commandTruncated) && event.rawCommand.length > input.command.length)) {
      input.command = event.rawCommand;
      input.truncated = event.commandTruncated === true;
    }
    if (event.shell && !["auto", "unknown"].includes(canonicalShell(event.shell))) input.shell = event.shell;
    if (event.explanation?.summary) input.explanation = event.explanation;
    latest.set(event.commandId, input);
    const type = event.type === "command.succeeded" ? "command.exited" : event.type;
    if (event.type === "command.succeeded") reportedSuccess.add(event.commandId);
    mergeCommandEvent(state, { ...event, type });
  }
  return recordsForSession(state, sessionId).map((record) => {
    if (record.kind === "file") return { ...record, fullCommand: record.command };
    const input = latest.get(record.commandId);
    const shell = input.shell ?? record.shell;
    const fullCommand = input.command ?? record.command;
    const explanation = !input.truncated && fullCommand && ["powershell", "bash"].includes(canonicalShell(shell))
      ? explainCommand(fullCommand, shell, index) : input.explanation ?? { summary: "", details: [] };
    return {
      ...record, shell, fullCommand, explanation, ruleVersion: explanation.ruleVersion ?? record.ruleVersion,
      commandTruncated: record.commandTruncated || input.truncated === true,
      status: record.status === "unknown" && reportedSuccess.has(record.commandId) ? "succeeded" : record.status,
    };
  });
}
