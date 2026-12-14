import pkg from "../../package.json" with { type: "json" };
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { createRuleFiles } from "../../app/src/core/rule-files.mjs";
import { parseRuleMarkdown } from "../../app/src/core/explain.mjs";
import { MAX_COMMAND_LENGTH, MAX_OUTPUT_LENGTH, MAX_RECORDS, RECORD_RETENTION_MS } from "../../app/src/core/lifecycle.mjs";
import { commandRecords } from "../records.mjs";
import { codexTranscripts, enrichCodexEvents } from "./codex-transcript.mjs";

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
  await writeEvent(file, event);
  // Each tool phase owns its own file, so concurrent sessions never rewrite each other's records.
  const entries = await listEvents(dir, "", true);
  const records = entries.filter(({ name }) => eventFile.test(name));
  const cutoff = Date.now() - RECORD_RETENTION_MS;
  const calls = [...new Set(records.map(({ name }) => name.split(".")[0]))];
  const overflow = new Set(calls.slice(MAX_RECORDS));
  const expired = new Set([...records.filter(({ name }) => overflow.has(name.split(".")[0])), ...entries.filter((entry) => entry.mtime < cutoff)]);
  await Promise.all([...expired].map(({ file }) => rm(file, { force: true })));
}

async function writeEvent(file, event, original) {
  const cleared = file.replace(/\.(start|end)\.json$/, ".cleared");
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    const output = event.output?.slice(-MAX_OUTPUT_LENGTH);
    const outputTruncated = event.hostOutputTruncated === true || event.output?.length > MAX_OUTPUT_LENGTH;
    const raw = event.kind === "file" && typeof event.rawCommand === "string"
      ? { rawCommand: event.rawCommand.slice(0, MAX_COMMAND_LENGTH), commandTruncated: event.commandTruncated === true || event.rawCommand.length > MAX_COMMAND_LENGTH } : {};
    await writeFile(temp, JSON.stringify({ ...event, ...raw, output, hostOutputTruncated: outputTruncated }), { flag: "wx" });
    if (original) {
      await utimes(temp, original.mtime / 1000, original.mtime / 1000);
      // Do not replace a phase updated or cleared while it was being read.
      const current = await readFile(file, "utf8").catch((error) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (current !== original.text || await isCleared(cleared)) return;
    }
    await rename(temp, file);
    if (await isCleared(cleared)) await rm(file, { force: true });
  } finally {
    await rm(temp, { force: true });
  }
}

async function readEvent({ file, mtime }) {
  const text = await readFile(file, "utf8").catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  let event;
  try { event = JSON.parse(text); } catch { return null; }
  if (typeof event?.output === "string" && event.output.length > MAX_OUTPUT_LENGTH) {
    event.output = event.output.slice(-MAX_OUTPUT_LENGTH);
    event.hostOutputTruncated = true;
    await writeEvent(file, event, { text, mtime });
  }
  return event;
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
  if (host === "codex") {
    for (const session of await codexTranscripts()) {
      if (sessionId && session.sessionId !== sessionId) continue;
      for (const event of session.events) commands.add(path.join(dir, `${digest(session.sessionId)}-${digest(event.commandId)}`));
    }
  }
  if (commands.size) await mkdir(dir, { recursive: true });
  // Keep only identifiers for recently cleared calls so a late Hook cannot restore their content.
  await Promise.all([...commands].map(async (base) => {
    await writeFile(`${base}.cleared`, "");
    await Promise.all([rm(`${base}.start.json`, { force: true }), rm(`${base}.end.json`, { force: true })]);
  }));
}

async function visibleCodexEvents(events) {
  const cutoff = Date.now() - RECORD_RETENTION_MS;
  const checks = await Promise.all(events.map(async (event) =>
    (event.startedAt ?? event.endedAt ?? Date.now()) >= cutoff
      && !await isCleared(path.join(dataRoot, "codex", `${digest(event.sessionId)}-${digest(event.commandId)}.cleared`))
      && (!event.nativeCommandId || !await isCleared(path.join(dataRoot, "codex", `${digest(event.sessionId)}-${digest(event.nativeCommandId)}.cleared`)))));
  return events.filter((_, index) => checks[index]);
}

export async function recentCodexSessions() {
  const entries = await listEvents(path.join(dataRoot, "codex"));
  const sessions = new Map();
  const cutoff = Date.now() - RECORD_RETENTION_MS;
  for (const { file, name, mtime } of entries.slice(0, MAX_RECORDS * 2)) {
    if (mtime < cutoff) break;
    const sessionKey = name.slice(0, 64);
    if (sessions.has(sessionKey)) continue;
    const event = await readEvent({ file, mtime });
    if (typeof event?.sessionId !== "string" || !event.sessionId || digest(event.sessionId) !== sessionKey) continue;
    sessions.set(sessionKey, { id: event.sessionId, workdir: event.workdir, updatedAt: mtime });
  }
  for (const session of await codexTranscripts()) {
    const events = await visibleCodexEvents(session.events);
    if (!events.length) continue;
    const key = digest(session.sessionId);
    const previous = sessions.get(key);
    const updatedAt = Math.max(...events.map((event) => event.endedAt ?? event.startedAt), previous?.updatedAt ?? 0);
    sessions.set(key, { id: session.sessionId, workdir: session.workdir ?? previous?.workdir, updatedAt });
  }
  return [...sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

let files;
export async function ruleFiles() {
  if (!files) {
    const source = await readFile(new URL("../../app/rules/builtin.md", import.meta.url), "utf8");
    files = createRuleFiles(path.resolve(dataRoot, "rules"), parseRuleMarkdown(source, "built-in"), "windows", pkg.version);
  }
  return files;
}

export async function recentCommands(host, sessionId, rules) {
  if (typeof sessionId !== "string" || !sessionId) return [];
  const entries = await listEvents(path.join(dataRoot, host), `${digest(sessionId)}-`);
  const events = await Promise.all(entries.filter((entry) => entry.mtime >= Date.now() - RECORD_RETENTION_MS)
    .slice(0, MAX_RECORDS * 2).reverse().map(readEvent));
  const matched = events.filter((event) => event?.sessionId === sessionId).sort((a, b) =>
    Number(a.type !== "command.submitted") - Number(b.type !== "command.submitted")
    || (a.startedAt ?? a.endedAt) - (b.startedAt ?? b.endedAt));
  rules ??= (await (await ruleFiles()).load()).rules;
  if (host !== "codex") return commandRecords(sessionId, matched, rules);
  const native = (await codexTranscripts()).filter((session) => session.sessionId === sessionId).flatMap((session) => session.events);
  const enriched = await enrichCodexEvents(matched, sessionId, native.length ? native : undefined);
  return commandRecords(sessionId, await visibleCodexEvents(enriched), rules);
}
