import { Remote, TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";
import { openNativeTextFile } from "@deepseek-ai/dsh-native-command";
import { dshUpdater, validAction } from "./update.mjs";
import { createDshRuleLoader } from "./rules.mjs";

export class DshRulesService extends TypertRemoteService {
  static inject = ["profileContext"];

  constructor(ctx) {
    super(ctx, "commandLens");
    this.loadRules = createDshRuleLoader(ctx.profileContext.dir);
    // Register the public method using DSH's decorator API from plain JavaScript.
    for (const name of ["rules", "openBuiltin", "openCustom", "replaceDefaults", "programUpdate"]) Remote(this[name], {
      kind: "method", name, static: false, private: false,
      addInitializer: (initialize) => initialize.call(this),
    });
  }

  programUpdate(input) {
    if (!validAction(input)) throw new Error("无效的更新操作。");
    this.updater ??= dshUpdater(this.ctx.profileContext.dir);
    return this.updater(input?.action, input?.version);
  }

  rules() {
    return this.loadRules();
  }

  replaceDefaults() {
    return this.loadRules(true);
  }

  openBuiltin() { return this.openFile("builtin"); }
  openCustom() { return this.openFile("custom"); }

  async openFile(kind) {
    const file = await this.loadRules.openPath(kind);
    try {
      await openNativeTextFile(file, this.ctx.invocation?.signal ?? new AbortController().signal);
      return { ok: true };
    } catch (error) {
      throw new Error(error.message + " " + file);
    }
  }
}
