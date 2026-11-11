import { explainCommand, mergeRules } from "../app/src/core/explain.mjs";
import { createEmptyState, mergeCommandEvent, recordsForSession } from "../app/src/core/lifecycle.mjs";

export const statusLabels = {
  pending: "已提交", running: "运行中", succeeded: "成功", failed: "失败", unknown: "结果未知",
};

export function commandRecords(sessionId, events, rules) {
  const state = createEmptyState();
  const index = mergeRules(rules, []);
  const reportedSuccess = new Set();
  const fullCommands = new Map();
  for (const event of events) {
    if (event.sessionId !== sessionId) continue;
    if (typeof event.rawCommand === "string" && event.rawCommand.length > (fullCommands.get(event.commandId)?.length ?? 0)) {
      fullCommands.set(event.commandId, event.rawCommand);
    }
    const explanation = /^(?:pwsh|powershell)$/i.test(event.shell)
      && explainCommand(event.rawCommand, event.shell, index);
    const type = event.type === "command.succeeded" ? "command.exited" : event.type;
    if (event.type === "command.succeeded") reportedSuccess.add(event.commandId);
    mergeCommandEvent(state, { ...event, type, explanation: explanation || { summary: "", details: [] } });
  }
  return recordsForSession(state, sessionId).reverse().map((record) => ({
    ...record,
    status: record.status === "unknown" && reportedSuccess.has(record.commandId) ? "succeeded" : record.status,
    fullCommand: fullCommands.get(record.commandId) ?? record.command,
  }));
}
