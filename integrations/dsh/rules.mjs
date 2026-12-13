import path from "node:path";
import { builtinRules, createRuleFiles } from "./dictionary.mjs";

export function createDshRuleLoader(profileDir) {
  const files = createRuleFiles(path.join(profileDir, "command-lens"), builtinRules, "dsh");
  const load = async (replace = false) => ({ ...await files.load(replace), path: files.paths.custom });
  load.openPath = files.openPath;
  return load;
}
