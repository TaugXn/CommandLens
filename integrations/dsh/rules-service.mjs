import { Remote, TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";
import { createDshRuleLoader } from "./rules.mjs";

export class DshRulesService extends TypertRemoteService {
  static inject = ["profileContext"];

  constructor(ctx) {
    super(ctx, "commandLens");
    this.loadRules = createDshRuleLoader(ctx.profileContext.dir);
    // Register the public method using DSH's decorator API from plain JavaScript.
    Remote(this.rules, {
      kind: "method", name: "rules", static: false, private: false,
      addInitializer: (initialize) => initialize.call(this),
    });
  }

  rules() {
    return this.loadRules();
  }
}
