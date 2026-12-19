import { createHash } from "node:crypto";
import { join } from "node:path";
import { readJson, saveJson } from "../../app/src/core/updates.mjs";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { statusLabels } from "../records.mjs";
import { dataRoot, recentCommands, ruleFiles } from "./store.mjs";

const graphemes = new Intl.Segmenter("zh", { granularity: "grapheme" });
const wide = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f\uff01-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}|[\u{20000}-\u{3fffd}]/u;

export function fit(text, columns) {
  const clean = text.replace(/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]+/gu, " ");
  let result = "";
  let width = 0;
  for (const { segment, index } of graphemes.segment(clean)) {
    width += wide.test(segment) ? 2 : 1;
    if (width > columns || (width === columns && index + segment.length < clean.length)) return result + "…";
    result += segment;
  }
  return result;
}

// Claude starts a new process per redraw. Persist only fingerprints and display times.
const noticeFile = join(dataRoot, "claude-notices.json");
async function visibleNotices(messages, previous) {
  const now = Date.now(), next = {};
  const visible = messages.filter(Boolean).filter(message => {
    const key = createHash("sha256").update(message).digest("hex");
    next[key] = previous?.[key] ?? now;
    return now - next[key] < 3000;
  });
  if (JSON.stringify(previous) !== JSON.stringify(next)) await saveJson(noticeFile, next).catch(() => {});
  return visible;
}

async function main() {
  const stdin = readFileSync(0);
  const { session_id: sessionId } = JSON.parse(stdin);
  const statePath = process.argv[2];
  let originalLines = 0;
  if (statePath) {
    const { original, interpreter } = JSON.parse(readFileSync(statePath, "utf8"));
    if (original?.command) {
      const flags = interpreter === "powershell.exe" ? ["-NoProfile", "-Command"] : ["-c"];
      const { stdout } = spawnSync(interpreter, [...flags, original.command], {
        input: stdin, timeout: 1_500, windowsHide: true, encoding: "utf8",
      });
      if (stdout?.trim()) {
        const text = stdout.trimEnd();
        originalLines = text.split("\n").length;
        process.stdout.write(`${text}\n`);
      }
    }
  }
  const columns = Math.max(1, (Number(process.env.COLUMNS) || 80) - 2);
  const [result, notice, previous] = await Promise.all([
    ruleFiles().then(files => files.load()),
    import("../update.mjs").then(module => module.terminalNotice()).catch(() => ""),
    readJson(noticeFile, {}).catch(() => ({})),
  ]);
  const notices = await visibleNotices([notice, !result.ok && "词典错误 " + result.error], previous);
  for (const message of notices) process.stdout.write(fit(message, columns) + "\n");
  const rows = Math.max(1, Math.min(10, Math.floor((Number(process.env.LINES) || 24) / 5)) - originalLines - notices.length);
  const records = await recentCommands("claude", sessionId, result.rules);
  for (const record of records.slice(-rows)) {
    const status = statusLabels[record.status];
    const summary = record.kind === "file" ? record.fileView.summary : record.explanation.summary;
    const description = summary ? ` · ${summary}` : "";
    const content = record.kind === "file" ? `[${record.fileView.label}] ${record.fileView.title}` : record.command;
    process.stdout.write(`${fit(`${status}  ${content}${description}`, columns)}\n`);
  }
}

if (process.argv[1] && (import.meta.url.endsWith("/statusline.main.mjs") || import.meta.url === pathToFileURL(process.argv[1]).href)) {
  await main().catch(() => {});
}
