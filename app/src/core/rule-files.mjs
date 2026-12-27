import { randomUUID } from "node:crypto";
import { link, mkdir, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { mergeRules, parseLegacyCustomRules, parseRuleMarkdown } from "./explain.mjs";

const MAX_RULE_FILE_BYTES = 256 * 1024;
const exampleMarker = "<!-- 默认不生效的完整示例。";
const ruleGuide = [
  "在 rules 数组中添加下面的规则对象，多条对象之间用逗号分隔，最后一条后不加逗号。",
  "必填：id（唯一标识，字母、数字、点、下划线或短横线，最多 64 字符）、shell（powershell／pwsh／bash／any）、command（单个命令名）、summary（中文动作说明）。",
  "可选：subcommand（子命令）、parameters（带值参数说明）、switches（开关）、effects（影响说明）、examples（命令示例）；未使用的可选字段可以省略。",
  `${exampleMarker}复制对象到 rules 中，按实际工具修改；不要增加第二个 JSON 围栏。`,
  "~~~text",
  JSON.stringify({ id: "mytool-inspect", shell: "any", command: "mytool", subcommand: "inspect", summary: "检查指定项目", parameters: { "--path": "指定项目路径" }, switches: ["--recursive"], effects: ["读取项目中的文件"], examples: ["mytool inspect --path src --recursive"] }, null, 2),
  "~~~",
  "-->",
].join("\n");

async function readOptional(path) {
  try {
    if (!path.endsWith(".md")) return await readFile(path, "utf8");
    const file = await open(path,"r");
    try {
      const bytes = Buffer.allocUnsafe(MAX_RULE_FILE_BYTES + 1);
      let used = 0;
      while (used < bytes.length) {
        const {bytesRead} = await file.read(bytes,used,bytes.length-used);
        if (!bytesRead) break;
        used += bytesRead;
      }
      if (used > MAX_RULE_FILE_BYTES) throw new Error(path + ": 规则文件不能超过 262,144 字节，请缩减后重新加载。");
      return bytes.toString("utf8",0,used);
    } finally { await file.close(); }
  }
  catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function checkSize(markdown, name) {
  if (Buffer.byteLength(markdown, "utf8") > MAX_RULE_FILE_BYTES) {
    throw new Error(`${name}: 规则文件不能超过 ${MAX_RULE_FILE_BYTES.toLocaleString("zh-CN")} 字节。`);
  }
}

const block = /^```json[ \t]*\r?\n[\s\S]*?^```[ \t]*\r?$/im;
const plain = ({ source, ...rule }) => rule;
const guide = "# CommandLens 自定义规则\n\n相同 ID 整条覆盖默认规则。保存后点击「重新加载」。\n\n" + ruleGuide;
const heading = "# CommandLens 默认规则\n\n程序更新时会覆盖这份默认词典。想修改某条解释，请将整条规则复制到自定义词典（`custom.md`）的 `rules` 数组中，保留相同的 `id`，修改后保存并点击「重新加载」。同 ID 的自定义规则会整条覆盖默认规则。";

function documentText(rules, intro = heading) {
  const json = "```json\n" + JSON.stringify({ version: 1, rules }, null, 2) + "\n```";
  return intro + "\n\n" + json + "\n";
}

function parse(text, file) {
  checkSize(text, file);
  return parseRuleMarkdown(text, file).map(plain);
}

function changed(file) {
  return Object.assign(new Error(file + " 已更改，请重新加载后重试。"), { code: "ESTALE" });
}

async function save(file, text, previous, beforeCommit) {
  const temporary = file + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temporary, text, { flag: "wx" });
    if (await readFile(temporary, "utf8") !== text) throw new Error(file + " 临时文件校验失败。");
    await beforeCommit?.();
    if (previous === null) await link(temporary, file);
    else {
      if (await readOptional(file) !== previous) throw changed(file);
      await rename(temporary, file);
    }
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

async function createOnce(file, text) {
  try { await save(file, text, null); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
}

export function createRuleFiles(rulesDir, bundledRules, host, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("缺少有效的运行版本号。");
  const paths = { builtin: join(rulesDir, "builtin.md"), custom: join(rulesDir, "custom.md") };
  const statePath = join(rulesDir, "rules-state.json");
  const defaults = bundledRules.map(plain);
  const byId = new Map(defaults.map(rule => [rule.id, rule]));
  const versionPath = join(rulesDir, "builtin.version");
  const lock = versionPath + ".lock";
  const packaged = documentText(defaults);
  let cached;

  function validate(builtin, custom) {
    const base = builtin === null ? [] : parse(builtin, paths.builtin);
    if (custom === null) throw new Error(paths.custom + " 缺失，请创建含 version: 1 和 rules: [] 的 JSON 规则块后重新加载。");
    const personal = parse(custom, paths.custom);
    const rules = mergeRules(base.map(rule => ({ ...rule, source: "built-in",
      ...(isDeepStrictEqual(rule, byId.get(rule.id)) ? {} : { edited: true }) })),
    personal.map(rule => ({ ...rule, source: "custom.md" })));
    return { personal, rules };
  }

  async function initialize() {
    await mkdir(rulesDir, { recursive: true });
    if (await readOptional(paths.custom) !== null) return createOnce(statePath, "{}");
    const legacy = join(rulesDir, "rules.md");
    const older = join(rulesDir, "user-rules.md");
    const original = await readOptional(legacy);
    // Hana 1.0 kept user-rules.md after importing it into rules.md.
    const old = host === "dsh" || (host === "hana" && original !== null) ? null : await readOptional(older);
    let personal = [], notes = "";
    if (original !== null && old !== null) throw new Error(legacy + " 与 " + older + " 同时存在，请手动合并后重新加载。");
    if (original !== null && /"version"\s*:\s*2\b/.test(original.match(block)?.[0])) {
      checkSize(original, legacy);
      personal = parseLegacyCustomRules(original, legacy);
    } else if (original !== null || old !== null) {
      personal = parse(original ?? old, original !== null ? legacy : older);
    }
    if (original !== null || old !== null) {
      // Strip only the old generated instructions. Free-form notes stay outside the new block.
      notes = (original ?? old).replace(block, "")
        .replace(/<!-- 默认不生效的完整示例。[\s\S]*?^-->\r?$/gm, "")
        .replace(/^(?:# 命令透镜规则|# DSH 用户规则|可编辑 builtinRules（默认区）及 customRules（自定义区）。自定义区的同 ID 条目优先。|保存后在卡片中选择「重新加载」。请保留 version、processedBuiltinIds 与 acceptedDefaults，笔记可写在 JSON 围栏外。)\r?$/gm, "")
        .replace(/^在 customRules 数组中添加下面的规则对象，[^\n]*\n必填：id[^\n]*\n可选：subcommand[^\n]*/gm, "")
        .replace(/^在 JSON 的 rules 数组中添加规则对象；[^\n]*\n相同 id 覆盖随包规则。[^\n]*\n\r?\n字段：id 为唯一标识[^\n]*\ncommand 为单个命令名[^\n]*\nswitches 列出开关[^\n]*/gm, "");
    }
    let custom = documentText(personal, guide) + notes;
    if (Buffer.byteLength(custom) > MAX_RULE_FILE_BYTES) {
      const source = original ?? old;
      custom = source && !/"version"\s*:\s*2\b/.test(source.match(block)?.[0]) ? source :
        "```json\n" + JSON.stringify({version:1,rules:personal}) + "\n```\n" + notes;
      if (Buffer.byteLength(custom) > MAX_RULE_FILE_BYTES)
        throw new Error(paths.custom + " 迁移结果超过 262,144 字节，个人项未启用。请精简原文件后重试。");
    }
    parse(custom, paths.custom);
    await createOnce(statePath, JSON.stringify({ initializing: true, custom }));
  }

  function delivered(value) {
    if (value === null) return false;
    if (!/^\d+\.\d+\.\d+$/.test(value)) throw new Error(versionPath + " 版本号无效。");
    return value.localeCompare(version, "en", { numeric: true }) >= 0;
  }

  // Serialize the file and marker commits across hosts. Publish the owner atomically.
  async function deliver() {
    if (delivered(await readOptional(versionPath))) return;
    for (let attempt = 0; ; attempt++) {
      try {
        await save(lock, String(process.pid), null);
        try {
          const previous = await readOptional(versionPath);
          if (delivered(previous)) return;
          const builtin = await readOptional(paths.builtin);
          if (builtin !== packaged) {
            await save(paths.builtin, packaged, builtin);
          }
          await save(versionPath, version, previous);
          return;
        } finally { await unlink(lock); }
      } catch (error) {
        if (attempt >= 8 || !["EEXIST", "EBUSY", "EPERM", "EACCES"].includes(error.code)) throw error;
        if (error.code === "EEXIST") {
          const owner = Number(await readOptional(lock));
          if (Number.isSafeInteger(owner) && owner > 0 && owner !== process.pid) {
            try { process.kill(owner, 0); }
            catch (failure) {
              if (failure.code === "ESRCH" && Number(await readOptional(lock)) === owner)
                await unlink(lock).catch(() => {});
            }
          }
        }
        await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
      }
    }
  }

  async function openPath(kind) {
    if (!["builtin", "custom"].includes(kind)) throw new Error("规则文件类型无效。");
    const file = paths[kind];
    if (await readOptional(file) !== null) return file;
    const raw = await readOptional(statePath);
    if (!raw || JSON.parse(raw).initializing) throw new Error("请先修复迁移错误并重新加载。" + file);
    if (kind === "custom") throw new Error(file + " 缺失，请手动创建规则模板后重新加载。");
    await createOnce(file, documentText([]));
    return file;
  }

  async function load(attempt = 0) {
    let state, migrating = false;
    try {
      let raw = await readOptional(statePath);
      if (raw === null) {
        migrating = host === "dsh";
        await initialize();
        raw = await readFile(statePath, "utf8");
      }
      try { state = cached?.raw === raw ? cached.state : JSON.parse(raw); }
      catch { throw new Error(statePath + " 损坏，请修复后重新加载。"); }
      // initialize() writes {} when custom.md already exists, until the first valid pair is saved.
      migrating = host === "dsh" && (raw === "{}" || state?.initializing === true);
      if (state?.initializing) {
        if (await readOptional(paths.custom) === null) {
          if (state.initializing !== true || typeof state.custom !== "string") throw new Error(statePath + " 迁移内容损坏。");
          parse(state.custom, statePath + " 中的 custom.md");
          await createOnce(paths.custom, state.custom);
        }
      }
      await deliver();
      const builtin = await readOptional(paths.builtin);
      const custom = await readOptional(paths.custom);
      if (cached && cached.raw === raw && cached.builtin === builtin && cached.custom === custom) return cached.result;
      const pair = validate(builtin, custom);
      const checkPair = async () => {
        if (await readOptional(paths.builtin) !== builtin || await readOptional(paths.custom) !== custom) {
          throw changed("保存期间规则文件");
        }
      };
      const result = { ok: true, paths, rules: pair.rules, customCount: pair.personal.length };
      const snapshot = { rules: result.rules, customCount: result.customCount };
      const next = JSON.stringify(snapshot);
      for (let retry = 0; next !== raw; retry++) {
        try { await save(statePath, next, raw, checkPair); break; }
        catch (error) {
          const latest = await readOptional(statePath);
          if (latest === next) break;
          // A concurrent startup can briefly hold the state file on Windows.
          if (latest !== raw || retry >= 3 || !["EPERM", "EBUSY", "EACCES"].includes(error.code)) throw error;
          await new Promise(resolve => setTimeout(resolve, 20 * (retry + 1)));
        }
      }
      cached = { raw: next, state: snapshot, builtin, custom, result };
      return result;
    } catch (error) {
      if (attempt < 3 && error.code === "ESTALE") return load(attempt + 1);
      let active = cached?.state;
      if (!active && !state?.initializing && Array.isArray(state?.rules) && Number.isInteger(state.customCount) && state.customCount >= 0 && state.customCount <= state.rules.length) {
        try {
          const rules = state.rules.map(({source,edited,...rule})=>rule);
          parseRuleMarkdown("```json\n" + JSON.stringify({version:1,rules}) + "\n```",statePath);
          active = state;
        } catch { /* Keep the last validated in-memory snapshot. */ }
      }
      const rules = active?.rules ?? (migrating ? bundledRules : []);
      return { ok: false, paths, rules, hasSnapshot: Boolean(active?.rules), customCount: active?.customCount ?? 0,
        error: error.message + (active?.rules ? " 继续使用上次有效规则，请修复后重新加载。" : migrating ? " 仅使用随包默认规则，个人项未启用。请修复后重新加载。" : " 暂无有效规则。请修复后重新加载。") };
    }
  }

  return { load: () => load(), paths, openPath };
}
