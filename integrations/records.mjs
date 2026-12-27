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
    label: record.explanation.label,
    title: record.explanation.title,
    display: record.explanation.display,
    summary: record.explanation.summary,
    summaryLines: Array.isArray(record.explanation.summaryLines) ? record.explanation.summaryLines : [],
    details: record.explanation.details,
    effects: Array.isArray(record.explanation.effects) ? record.explanation.effects : [],
    commandTruncated: record.commandTruncated,
    status: record.awaitingConfirmation && record.status==="pending" ? "待确认" : statusLabels[record.status],
    exitCode: record.exitCode,
    output: record.output,
    outputTruncated: record.outputTruncated || record.hostOutputTruncated,
  };
}

const explanationCache = new WeakMap();

export function commandRecords(sessionId, events, rules) {
  const state = createEmptyState();
  if (!explanationCache.has(rules)) explanationCache.set(rules, { index: mergeRules(rules, []), values: new Map() });
  const { index, values } = explanationCache.get(rules);
  function explain(text, shell) {
    const key = shell + "\0" + text;
    if (text.length > 10000) return explainCommand(text, shell, index);
    if (!values.has(key)) {
      if (values.size >= 400) values.delete(values.keys().next().value);
      values.set(key, explainCommand(text, shell, index));
    }
    return values.get(key);
  }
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
    if (event.awaitingConfirmation) input.awaitingConfirmation = true;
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
    let explanation = input.explanation ?? (input.truncated
      ? { label: "查看", title: "命令原文不完整", summary: "命令原文不完整，无法可靠解释。", details: [] }
      : { summary: "", details: [] });
    if (!input.truncated && fullCommand && ["powershell", "bash"].includes(canonicalShell(shell))) {
      try { explanation = explain(fullCommand, shell); }
      catch { explanation = input.explanation ?? record.explanation; }
    }
    return {
      ...record, shell, fullCommand, explanation, ...(input.awaitingConfirmation ? {awaitingConfirmation:true} : {}), ruleVersion: explanation.ruleVersion ?? record.ruleVersion,
      commandTruncated: input.command ? input.truncated === true : record.commandTruncated,
      status: record.status === "unknown" && reportedSuccess.has(record.commandId) ? "succeeded" : record.status,
    };
  });
}
