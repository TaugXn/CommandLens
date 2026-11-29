import { createHash, randomUUID } from "node:crypto";
import { link, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { mergeRules, parseCompleteRuleMarkdown, parseRuleMarkdown } from "./explain.mjs";

const MAX_RULE_FILE_BYTES = 256_000;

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

function serialize(document, newline = "\n") {
  return JSON.stringify(document, null, 2).replaceAll("\n", newline) + newline;
}

function replaceBlock(markdown, block, document) {
  const newline = markdown.slice(0, block.start).endsWith("\r\n") ? "\r\n" : "\n";
  return markdown.slice(0, block.start) + serialize(document, newline) + markdown.slice(block.end);
}

export function createRuleFiles(rulesDir, bundledRules) {
  const path = join(rulesDir, "rules.md");
  const legacyPath = join(rulesDir, "user-rules.md");
  const defaults = bundledRules.map(({ source, ...rule }) => rule);
  const defaultById = new Map(defaults.map((rule) => [rule.id, rule]));
  const defaultIds = defaults.map((rule) => rule.id);
  const digest = createHash("sha256").update(JSON.stringify(defaults)).digest("hex");
  let openPath = path;

  async function save(markdown, previous) {
    checkSize(markdown, "rules.md");
    const temporary = join(rulesDir, `.rules-${randomUUID()}.tmp`);
    try {
      // AppHost runs with Node's permission model, which disables fsync.
      await writeFile(temporary, markdown, { flag: "wx" });
      const written = await readFile(temporary, "utf8");
      const { document } = parseCompleteRuleMarkdown(written);
      if (written !== markdown) throw new Error("rules.md: 临时文件校验失败。");
      if (previous === null) {
        await link(temporary, path);
      } else {
        if (await readOptional(path) !== previous) throw new Error("rules.md: 保存期间文件已更改，请重新加载后重试。");
        await rename(temporary, path);
      }
      return document;
    } finally {
      await unlink(temporary).catch(() => {});
    }
  }

  async function load(replace = false) {
    openPath = path;
    const markdown = await readOptional(path);
    let document;
    let backup = null;
    let migrated = 0;
    let conflicts = [];
    if (markdown === null) {
      if (replace) throw new Error("rules.md: 请先完成规则迁移。");
      const legacy = await readOptional(legacyPath);
      if (legacy !== null) openPath = legacyPath;
      let customRules = [];
      if (legacy !== null) {
        checkSize(legacy, "user-rules.md");
        customRules = parseRuleMarkdown(legacy, "user-rules.md").map(({ source, ...rule }) => rule);
      }
      const initial = { version: 2, builtinRules: defaults, customRules, processedBuiltinIds: defaultIds, acceptedDefaults: digest };
      document = await save([
        "# 命令透镜规则",
        "",
        "可编辑 builtinRules（默认区）及 customRules（自定义区）。自定义区的同 ID 条目优先。",
        "保存后在卡片中选择「重新加载」。请保留 version、processedBuiltinIds 与 acceptedDefaults，笔记可写在 JSON 围栏外。",
        "",
        "```json",
        serialize(initial).trimEnd(),
        "```",
        "",
      ].join("\n"), null);
      openPath = path;
    } else {
      checkSize(markdown, "rules.md");
      const block = parseCompleteRuleMarkdown(markdown);
      document = block.document;
      const seen = new Set(document.processedBuiltinIds);
      const newDefaults = defaults.filter((rule) => !seen.has(rule.id));
      if (replace || newDefaults.length) {
        const existing = new Set(document.builtinRules.map((rule) => rule.id));
        const customIds = new Set(document.customRules.map((rule) => rule.id));
        const additions = document.builtinRules.filter((rule) => !seen.has(rule.id) && (replace || defaultById.has(rule.id)));
        const preserved = additions.filter((rule) => !customIds.has(rule.id));
        migrated = preserved.length;
        conflicts = additions.filter((rule) => customIds.has(rule.id) || defaultById.has(rule.id)).map((rule) => rule.id);
        const updated = {
          ...document,
          builtinRules: replace ? defaults
            : [...document.builtinRules, ...newDefaults.filter((rule) => !existing.has(rule.id))],
          customRules: [...document.customRules, ...preserved],
          processedBuiltinIds: [...new Set([...seen, ...defaultIds])],
          acceptedDefaults: replace ? digest : document.acceptedDefaults,
        };
        const next = replaceBlock(markdown, block, updated);
        checkSize(next, "rules.md");
        parseCompleteRuleMarkdown(next);
        if (replace || migrated) {
          const backupPath = join(rulesDir, `rules-backup-${randomUUID()}.md`);
          await writeFile(backupPath, markdown, { flag: "wx" });
          backup = basename(backupPath);
        }
        document = await save(next, markdown);
      }
    }
    return {
      rules: mergeRules(
        document.builtinRules.map((rule) => ({ ...rule, source: "built-in",
          ...(isDeepStrictEqual(rule, defaultById.get(rule.id)) ? {} : { edited: true }) })),
        document.customRules.map((rule) => ({ ...rule, source: "rules.md" })),
      ),
      updateAvailable: document.acceptedDefaults !== digest,
      backup,
      migrated,
      preservedCustom: document.customRules.length,
      conflicts,
    };
  }

  return { load, get path() { return openPath; } };
}
