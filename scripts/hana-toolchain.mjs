import { createHash } from "node:crypto";
import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

export function deferValidatorEntry(source) {
  const entry = source.match(/^Sg\(\)\.catch\(\(e\) => \{[\s\S]*?^\}\);/m)?.[0];
  if (!entry) throw new Error("Hana 校验器入口与已确认的初始化修复不匹配。");
  // A bundled top-level await otherwise runs this entry before J3 exists.
  return source.replace(entry, "") + "\n" + entry + "\n";
}

export function hanaToolEnv(serverRoot) {
  return { ...process.env, HANA_SERVER_ROOT: serverRoot, HANA_ROOT: serverRoot,
    NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${import.meta.url}`].filter(Boolean).join(" "),
  };
}

const serverRoot = process.env.HANA_SERVER_ROOT || process.env.HANA_ROOT;
if (serverRoot) {
  const fixes = new Map([
    ["validate-app.mjs", {
      hash: "6623d86028fd5e84575bf0ba226b9e17d744facb9a02ce3110b7b9086db8dbca",
      apply: deferValidatorEntry,
      message: "延后校验器入口至模块初始化完成，执行完整官方校验",
    }],
    ["app-validation-smoke.mjs", {
      hash: "ea3df4fade6bfd7d9e991973c1754ae5b4e8243869f4fde58972cc62ce59c919",
      // Keep Electron from consuming the driver's own --url/--profile-dir flags.
      apply: source => source.replace('[o, "--url", e, "--profile-dir", t,', '[o, "--", "--url", e, "--profile-dir", t,'),
      message: "分隔 Electron 与官方界面驱动的启动参数",
    }],
  ].map(([name, fix]) => [pathToFileURL(path.resolve(serverRoot, "scripts", name)).href, fix]));
  registerHooks({ load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    const fix = fixes.get(url);
    if (!fix) return result;
    const source = result.source.toString();
    if (createHash("sha256").update(source).digest("hex") !== fix.hash) return result;
    console.error(`Hana 1.6.5-beta：${fix.message}。`);
    return { ...result, source: fix.apply(source) };
  } });
}
