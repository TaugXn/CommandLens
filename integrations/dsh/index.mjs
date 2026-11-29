import { appendPluginRecord } from "@deepseek-ai/dsh-session";
import { Remote, TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";
import { loadUserRules } from "../user-rules.mjs";
import { checkRelease, CURRENT_VERSION } from "../../app/src/core/releases.mjs";

class CommandLensService extends TypertRemoteService {
  constructor(ctx) {
    super(ctx, "commandLens");
    this.owner = ctx;
    for (const name of ["rules", "check", "update"]) Remote(this[name], {
      kind: "method", name, static: false, private: false,
      addInitializer: (initialize) => initialize.call(this),
    });
  }
  rules() { return loadUserRules(); }
  check() { return checkRelease(); }
  async update() {
    const release = await checkRelease();
    if (!release.available) return { status: "up_to_date", version: CURRENT_VERSION };
    const manager = this.owner.get("pluginManager");
    if (!manager) throw new Error("此 DSH profile 未启用插件管理服务。");
    const result = await manager.installBundle(`github:TaugXn/CommandLens#v${release.version}`, { enabled: true });
    if (result.application === "failed" || result.application === "cancelled") throw new Error(result.error?.message ?? "DSH 安装取消。");
    return { status: result.application === "restart-required" ? "restart_required" : result.application, result };
  }
}

export const inject = ["tools"];

export function apply(ctx) {
  ctx.plugin(CommandLensService);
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
