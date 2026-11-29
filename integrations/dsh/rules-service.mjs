import { Remote, TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";
import { openNativeTextFile } from "@deepseek-ai/dsh-native-command";
import path from "node:path";
import { createDshRuleLoader } from "./rules.mjs";

export class DshRulesService extends TypertRemoteService {
  static inject = ["profileContext"];

  constructor(ctx) {
    super(ctx, "commandLens");
    this.loadRules = createDshRuleLoader(ctx.profileContext.dir);
    this.rulesPath = path.join(ctx.profileContext.dir, "command-lens", "rules.md");
    // Register the public method using DSH's decorator API from plain JavaScript.
    for (const name of ["rules", "openRules"]) Remote(this[name], {
      kind: "method", name, static: false, private: false,
      addInitializer: (initialize) => initialize.call(this),
    });
  }

  rules() {
    return this.loadRules();
  }

  async openRules() {
    await openNativeTextFile(this.rulesPath, this.ctx.invocation?.signal ?? new AbortController().signal);
    return { ok: true };
  }
}
