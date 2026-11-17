import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { parseRuleMarkdown } from "../../app/src/core/explain.mjs";
import { MAX_OUTPUT_LENGTH, MAX_RECORDS, RECORD_RETENTION_MS } from "../../app/src/core/lifecycle.mjs";
import { commandRecords } from "../records.mjs";
import { enrichCodexEvents } from "./codex-transcript.mjs";

export const dataRoot = process.env.COMMANDLENS_DATA_DIR || path.join(process.env.LOCALAPPDATA || homedir(), "CommandLens");
const digest = (id) => createHash("sha256").update(id).digest("hex");
const eventFile = /^[a-f0-9]{64}-[a-f0-9]{64}\.(?:start|end)\.json$/;
const clearedFile = /^[a-f0-9]{64}-[a-f0-9]{64}\.cleared$/;
const isCleared = (file) => stat(file).then((info) => info.mtimeMs >= Date.now() - RECORD_RETENTION_MS, (error) => {
  if (error.code === "ENOENT") return false;
  throw error;
});

export async function saveEvent(host, event) {
  const dir = path.join(dataRoot, host);
  await mkdir(dir, { recursive: true });
  const phase = event.type === "command.submitted" ? "start" : "end";
  const base = path.join(dir, `${digest(event.sessionId)}-${digest(event.commandId)}`);
  const cleared = `${base}.cleared`;
  if (await isCleared(cleared)) return;
  const file = `${base}.${phase}.json`;
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    const output = event.output?.slice(-MAX_OUTPUT_LENGTH);
    const outputTruncated = event.output?.length > MAX_OUTPUT_LENGTH;
    await writeFile(temp, JSON.stringify({ ...event, output, hostOutputTruncated: outputTruncated }), { flag: "wx" });
    await rename(temp, file);
    if (await isCleared(cleared)) await rm(file, { force: true });
  } finally {
    await rm(temp, { force: true });
  }
  // Each tool phase owns its own file, so concurrent sessions never rewrite each other's records.
  const entries = await listEvents(dir, "", true);
  const records = entries.filter(({ name }) => eventFile.test(name));
  const cutoff = Date.now() - RECORD_RETENTION_MS;
  const expired = new Set([...records.slice(MAX_RECORDS * 2), ...entries.filter((entry) => entry.mtime < cutoff)]);
  await Promise.all([...expired].map(({ file }) => rm(file, { force: true })));
}

async function listEvents(dir, prefix = "", includeCleared = false) {
  const names = await readdir(dir).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const files = names.filter((name) => name.startsWith(prefix) && (eventFile.test(name) || (includeCleared && clearedFile.test(name))));
  const entries = await Promise.all(files.map(async (name) => {
    const file = path.join(dir, name);
    const info = await stat(file).catch(() => null);
    return info?.isFile() ? { file, name, mtime: info.mtimeMs } : null;
  }));
  return entries.filter(Boolean).sort((a, b) => b.mtime - a.mtime);
}

export async function clearRecords(host, sessionId) {
  const dir = path.join(dataRoot, host);
  const prefix = sessionId ? `${digest(sessionId)}-` : "";
  const names = await readdir(dir).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const commands = new Set(names.filter((name) => name.startsWith(prefix) && eventFile.test(name))
    .map((name) => path.join(dir, name.split(".")[0])));
  // Keep only identifiers for recently cleared calls so a late Hook cannot restore their content.
  await Promise.all([...commands].map(async (base) => {
    await writeFile(`${base}.cleared`, "");
    await Promise.all([rm(`${base}.start.json`, { force: true }), rm(`${base}.end.json`, { force: true })]);
  }));
}

export async function recentCodexSessions() {
  const entries = await listEvents(path.join(dataRoot, "codex"));
  const sessions = new Map();
  const cutoff = Date.now() - RECORD_RETENTION_MS;
  for (const { file, name, mtime } of entries.slice(0, MAX_RECORDS * 2)) {
    if (mtime < cutoff) break;
    const sessionKey = name.slice(0, 64);
    if (sessions.has(sessionKey)) continue;
    const event = await readFile(file, "utf8").then(JSON.parse).catch(() => null);
    if (typeof event?.sessionId !== "string" || !event.sessionId || digest(event.sessionId) !== sessionKey) continue;
    sessions.set(sessionKey, { id: event.sessionId, workdir: event.workdir, updatedAt: mtime });
  }
  return [...sessions.values()];
}

export async function recentCommands(host, sessionId) {
  if (typeof sessionId !== "string" || !sessionId) return [];
  const entries = await listEvents(path.join(dataRoot, host), `${digest(sessionId)}-`);
  const events = await Promise.all(entries.filter((entry) => entry.mtime >= Date.now() - RECORD_RETENTION_MS)
    .slice(0, MAX_RECORDS * 2).map(({ file }) => readFile(file, "utf8").then(JSON.parse).catch(() => null)));
  const matched = events.filter((event) => event?.sessionId === sessionId).sort((a, b) =>
    Number(a.type !== "command.submitted") - Number(b.type !== "command.submitted")
    || (a.startedAt ?? a.endedAt) - (b.startedAt ?? b.endedAt));
  const markdown = await readFile(new URL("../../app/rules/builtin.md", import.meta.url), "utf8");
  const rules = parseRuleMarkdown(markdown, "built-in");
  if (host !== "codex") return commandRecords(sessionId, matched, rules);
  return commandRecords(sessionId, await enrichCodexEvents(matched, sessionId), rules);
}
