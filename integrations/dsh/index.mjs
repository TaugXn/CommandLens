import { appendPluginRecord } from "@deepseek-ai/dsh-session";
import { DshRulesService } from "./rules-service.mjs";

export const inject = ["tools"];

export function apply(ctx) {
  ctx.plugin(DshRulesService);
  ctx.on("tools/result", (execution, result) => {
    if (execution.name !== "bash" && execution.name !== "pwsh") return;
    const { session } = execution.agent ?? {};
    const value = result.value;
    if (!session || result.isError || !Number.isInteger(value?.exitCode)
      || value.signal !== null || value.timedOut !== false || value.aborted !== false) return;
    // Ignorable log-only record. The model's tool result and session messages are unchanged.
    appendPluginRecord(session, "plugin:command-lens/exit", {
      callId: String(execution.callId),
      exitCode: value.exitCode,
    });
  });
}
