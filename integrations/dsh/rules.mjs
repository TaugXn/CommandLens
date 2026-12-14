import pkg from "./package.json" with { type: "json" };
import path from "node:path";
import { builtinRules, createRuleFiles } from "./dictionary.mjs";

export function createDshRuleLoader(profileDir) {
  const files = createRuleFiles(path.join(profileDir, "command-lens"), builtinRules, "dsh", pkg.version);
  const load = async () => ({ ...await files.load(), path: files.paths.custom });
  load.openPath = files.openPath;
  return load;
}
