import { open } from "node:fs/promises";
import path from "node:path";
import { MAX_COMMAND_LENGTH } from "../../app/src/core/lifecycle.mjs";

const MAX_TAIL_BYTES = 2 * 1024 * 1024;
let cache;

async function commandExecutions(transcript, sessionId) {
  const handle = await open(transcript, "r");
  try {
    const { size, mtimeMs } = await handle.stat();
    if (cache?.transcript === transcript && cache.size === size && cache.mtimeMs === mtimeMs) return cache.commands;
    const length = Math.min(size, MAX_TAIL_BYTES);
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, size - length);
    const lines = buffer.toString("utf8", 0, bytesRead).split("\n");
    if (size > length) lines.shift();
    const commands = new Map();
    for (const line of lines) {
      if (!line.includes('"CommandExecution"') || !line.includes('"item_completed"')) continue;
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      const { item, thread_id: thread, completed_at_ms: endedAt } = entry.payload ?? {};
      if (entry.type !== "event_msg" || entry.payload?.type !== "item_completed" || thread !== sessionId
        || item?.type !== "CommandExecution" || typeof item.id !== "string") continue;

      const executable = Array.isArray(item.command) && typeof item.command[0] === "string" ? item.command[0] : "";
      const name = executable.split(/[\\/]/).at(-1).toLowerCase();
      const exitCode = ["completed", "failed"].includes(item.status) && Number.isInteger(item.exit_code)
        ? item.exit_code : null;
      const command = Array.isArray(item.command) ? item.command.at(-1) : null;
      const output = typeof item.aggregated_output === "string" ? item.aggregated_output : undefined;
      commands.set(item.id, { shell: name || null, exitCode, endedAt, command, output });
    }
    cache = { transcript, size, mtimeMs, commands };
    return commands;
  } finally {
    await handle.close();
  }
}

export async function enrichCodexEvents(events, sessionId) {
  const transcript = events.findLast(({ transcriptPath }) =>
    typeof transcriptPath === "string" && path.isAbsolute(transcriptPath)
    && path.basename(transcriptPath).startsWith("rollout-")
    && path.basename(transcriptPath).endsWith(`-${sessionId}.jsonl`))?.transcriptPath;
  if (!transcript) return events;
  // Rollout JSONL is version-specific. If the file or matching fields are absent,
  // leave the Hook record as it was.
  const commands = await commandExecutions(transcript, sessionId).catch(() => new Map());
  const completed = new Map();
  const enriched = events.map((event) => {
    const execution = commands.get(event.commandId);
    if (!execution) return event;
    const saved = event.rawCommand;
    const rawCommand = saved?.length === MAX_COMMAND_LENGTH && typeof execution.command === "string"
      && execution.command.startsWith(saved) ? execution.command : saved;
    const update = {
      ...event, rawCommand, shell: execution.shell ?? event.shell,
      ...(rawCommand !== saved ? { commandTruncated: false } : {}),
    };
    if (event.type !== "command.submitted" && execution.output !== undefined) update.output = execution.output;
    if (execution.exitCode !== null) {
      const result = {
        ...update, type: "command.exited", exitCode: execution.exitCode,
        endedAt: execution.endedAt ?? event.endedAt,
        output: execution.output ?? update.output,
      };
      if (event.type !== "command.submitted") {
        completed.delete(event.commandId);
        return result;
      }
      completed.set(event.commandId, result);
    }
    return update;
  });
  return [...enriched, ...completed.values()];
}
