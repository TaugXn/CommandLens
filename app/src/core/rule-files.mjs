import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { mergeRules, parseCompleteRuleMarkdown, parseRuleMarkdown } from "./explain.mjs";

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
  try { return await readFile(path, "utf8"); }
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
const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const plain = ({ source, ...rule }) => rule;
const guide = "# CommandLens 自定义规则\n\n相同 ID 整条覆盖默认规则。保存后点击「重新加载」。\n\n" + ruleGuide;
const heading = "# CommandLens 默认规则\n\n可直接修改或删除，清空时保留空的 rules 数组。";

function documentText(rules, original, intro = heading) {
  const json = "```json\n" + JSON.stringify({ version: 1, rules }, null, 2) + "\n```";
  if (!original) return intro + "\n\n" + json + "\n";
  return original.replace(block, () => original.includes("\r\n") ? json.replaceAll("\n", "\r\n") + "\r" : json);
}

function parse(text, file) {
  checkSize(text, file);
  return parseRuleMarkdown(text, file).map(plain);
}

async function save(file, text, previous, beforeCommit) {
  const temporary = file + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temporary, text, { flag: "wx" });
    if (await readFile(temporary, "utf8") !== text) throw new Error(file + " 临时文件校验失败。");
    await beforeCommit?.();
    if (previous === null) await link(temporary, file);
    else {
      if (await readOptional(file) !== previous) throw new Error(file + " 已更改，请重新加载后重试。");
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

export function createRuleFiles(rulesDir, bundledRules, host = "hana") {
  const paths = { builtin: join(rulesDir, "builtin.md"), custom: join(rulesDir, "custom.md") };
  const statePath = join(rulesDir, "rules-state.json");
  const defaults = bundledRules.map(plain);
  const byId = new Map(defaults.map(rule => [rule.id, rule]));
  const digest = hash(defaults);
  const metadata = { acceptedDefaults: digest, processedBuiltinIds: [...byId.keys()] };
  let cached;

  function validate(builtin, custom) {
    const base = builtin === null ? [] : parse(builtin, paths.builtin);
    if (custom === null) throw new Error(paths.custom + " 缺失，请从备份恢复，或手动创建空规则模板。");
    const personal = parse(custom, paths.custom);
    const rules = mergeRules(base.map(rule => ({ ...rule, source: "built-in",
      ...(isDeepStrictEqual(rule, byId.get(rule.id)) ? {} : { edited: true }) })),
    personal.map(rule => ({ ...rule, source: "custom.md" })));
    return { base, personal, rules };
  }

  async function initialize() {
    await mkdir(rulesDir, { recursive: true });
    const legacy = join(rulesDir, "rules.md");
    const older = join(rulesDir, "user-rules.md");
    const imported = join(rulesDir, "legacy-builtin.bak");
    const original = await readOptional(legacy);
    const old = host === "dsh" ? null : await readOptional(older);
    const backup = host === "windows" ? await readOptional(imported) : null;
    let builtin = documentText(defaults), personal = [], notes = "", meta = metadata;
    const complete = original !== null && (host === "hana" || host === "windows" && /"version"\s*:\s*2\b/.test(original.match(block)?.[0]));
    if (complete) {
      if (host === "windows" && (backup !== null || old !== null)) {
        throw new Error(legacy + " 已有独立默认区，不能自动合并其他旧版来源，请先备份并手动合并。");
      }
      checkSize(original, legacy);
      const { document } = parseCompleteRuleMarkdown(original, legacy);
      builtin = documentText(document.builtinRules);
      personal = document.customRules;
      meta = { acceptedDefaults: document.acceptedDefaults, processedBuiltinIds: document.processedBuiltinIds };
    } else if (original !== null || old !== null) {
      if (original !== null && old !== null) throw new Error(legacy + " 与 " + older + " 同时存在，请先备份并合并。");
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
    if (backup !== null) {
      const previous = parse(backup, imported);
      builtin = backup;
      meta = { ...metadata, acceptedDefaults: hash(previous) };
    }
    const custom = documentText(personal, null, guide) + notes;
    const existingBase = await readOptional(paths.builtin);
    const existingCustom = await readOptional(paths.custom);
    validate(existingBase ?? builtin, existingCustom ?? custom);
    if (await readOptional(statePath) !== null) return;
    if ((existingBase !== null && (backup !== null || complete) && existingBase !== builtin)
      || (existingCustom !== null && (original !== null || old !== null) && existingCustom !== custom)) {
      throw new Error(paths.builtin + " 或 " + paths.custom + " 与旧数据冲突，请先备份并手动合并。");
    }
    // Record the migration intent before publishing either file. A retry only creates missing targets.
    await createOnce(statePath, JSON.stringify({ ...meta, initializing: true, builtin, custom }));
  }

  async function openPath(kind) {
    if (!["builtin", "custom"].includes(kind)) throw new Error("规则文件类型无效。");
    const file = paths[kind];
    if (await readOptional(file) !== null) return file;
    const raw = await readOptional(statePath);
    if (!raw || JSON.parse(raw).initializing) throw new Error("请先修复迁移错误并重新加载。" + file);
    if (kind === "custom") throw new Error(file + " 缺失，请先恢复备份或手动创建空模板。");
    await createOnce(file, documentText([]));
    return file;
  }

  async function load(replace = false) {
    let state;
    try {
      let raw = await readOptional(statePath);
      if (raw === null) {
        await initialize();
        raw = await readFile(statePath, "utf8");
      }
      try { state = cached?.raw === raw ? cached.state : JSON.parse(raw); }
      catch { throw new Error(statePath + " 损坏，请从备份恢复。"); }
      if (state.initializing) {
        await createOnce(paths.builtin, state.builtin);
        await createOnce(paths.custom, state.custom);
      }
      let builtin = await readOptional(paths.builtin);
      let custom = await readOptional(paths.custom);
      if (!replace && cached && cached.raw === raw && cached.builtin === builtin && cached.custom === custom) return cached.result;
      let pair = validate(builtin, custom);
      let { processedBuiltinIds, acceptedDefaults } = state;
      let backup = null, migrated = 0, conflicts = [];
      const checkPair = async () => {
        if (await readOptional(paths.builtin) !== builtin || await readOptional(paths.custom) !== custom) {
          throw new Error("保存期间规则文件已更改，请重新加载后重试。");
        }
      };
      if (replace) {
        if (acceptedDefaults === digest) throw new Error("当前默认版本已确认，请重新加载。");
        const seen = new Set(processedBuiltinIds);
        const ids = new Set(pair.personal.map(rule => rule.id));
        const added = pair.base.filter(rule => !seen.has(rule.id));
        const keep = added.filter(rule => !ids.has(rule.id));
        conflicts = added.filter(rule => ids.has(rule.id) || byId.has(rule.id)).map(rule => rule.id);
        migrated = keep.length;
        const nextBase = documentText(defaults, builtin);
        const nextCustom = migrated ? documentText([...pair.personal, ...keep], custom) : custom;
        pair = validate(nextBase, nextCustom);
        if (builtin !== null) {
          backup = join(rulesDir, "builtin-" + randomUUID() + ".bak");
          await save(backup, builtin, null);
        }
        // Preserve additions first so an interrupted update cannot lose them.
        if (migrated) {
          await save(paths.custom, nextCustom, custom, checkPair);
          custom = nextCustom;
        }
        await save(paths.builtin, nextBase, builtin, checkPair);
        builtin = nextBase;
        acceptedDefaults = digest;
        processedBuiltinIds = metadata.processedBuiltinIds;
      }
      const result = { ok: true, paths, rules: pair.rules, updateAvailable: acceptedDefaults !== digest,
        backup, migrated, conflicts, preservedCustom: pair.personal.length, customCount: pair.personal.length };
      const snapshot = { acceptedDefaults, processedBuiltinIds, rules: result.rules, customCount: result.customCount };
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
      cached = { raw: next, state: snapshot, builtin, custom, result: { ...result, backup: null, migrated: 0, conflicts: [] } };
      return result;
    } catch (error) {
      const active = state?.rules ? state : cached?.state;
      const rules = active?.rules ?? [];
      return { ok: false, paths, rules, hasSnapshot: Boolean(active?.rules), customCount: active?.customCount ?? 0,
        error: error.message + (active?.rules ? " 继续使用上次有效规则。" : " 暂无有效规则。请修复后重新加载。") };
    }
  }

  return { load, paths, openPath };
}
