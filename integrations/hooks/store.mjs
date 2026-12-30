import pkg from "../../package.json" with { type: "json" };
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { createRuleFiles } from "../../app/src/core/rule-files.mjs";
import { parseRuleMarkdown } from "../../app/src/core/explain.mjs";
import { MAX_COMMAND_LENGTH, MAX_OUTPUT_LENGTH, MAX_RECORDS, RECORD_RETENTION_MS } from "../../app/src/core/lifecycle.mjs";
import { commandRecords } from "../records.mjs";
import { codexTranscripts, enrichCodexEvents, hookTranscript } from "./codex-transcript.mjs";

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
  await withEventLock(file, async () => {
    if (await isCleared(cleared)) return;
    const previous = await readFile(file, "utf8").then(JSON.parse, error => {
      if (error.code !== "ENOENT") throw error;
    });
    if (previous && phase === "end") {
      // The first explicit outcome owns the status. A weaker report can fill missing output.
      const explicit = previous.kind === "file" ? ["succeeded","failed","rejected"].includes(previous.toolStatus)
        : Number.isInteger(previous.exitCode) || ["command.failed","command.succeeded"].includes(previous.type);
      if (explicit) {
        if (previous.output || !event.output || previous.kind === "file") return;
        event = { ...previous, output: event.output, hostOutputTruncated: event.hostOutputTruncated };
      } else if (!event.output && previous.output) {
        event = { ...event, output: previous.output, hostOutputTruncated: previous.hostOutputTruncated };
      }
    }
    await writeEvent(file, event);
  });
  // Each tool phase owns its own file, so concurrent sessions never rewrite each other's records.
  const entries = await listEvents(dir, "", true);
  const records = entries.filter(({ name }) => eventFile.test(name));
  const cutoff = Date.now() - RECORD_RETENTION_MS;
  const calls = [...new Set(records.map(({ name }) => name.split(".")[0]))];
  const overflow = new Set(calls.slice(MAX_RECORDS));
  const expired = new Set([...records.filter(({ name }) => overflow.has(name.split(".")[0])), ...entries.filter((entry) => entry.mtime < cutoff)]);
  await Promise.all([...expired].map(({ file }) => rm(file, { force: true })));
}

async function withEventLock(file, update) {
  const lock = file + ".lock";
  for (let attempt = 0; ; attempt++) {
    try {
      await writeFile(lock, String(process.pid), { flag: "wx" });
      break;
    } catch (error) {
      if (error.code !== "EEXIST" || attempt >= 100) throw error;
      const info = await stat(lock).catch(() => null);
      if (info && Date.now() - info.mtimeMs > 30000) await rm(lock, { force: true });
      await delay(15);
    }
  }
  try { await update(); }
  finally { await rm(lock, { force: true }); }
}

async function writeEvent(file, event, original) {
  const cleared = file.replace(/\.(start|end)\.json$/, ".cleared");
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    if (event.kind === "file") event = { ...event, rawCommand: event.toolName, commandTruncated: false, output: "", hostOutputTruncated: false };
    const output = event.output?.slice(-MAX_OUTPUT_LENGTH);
    const outputTruncated = event.hostOutputTruncated === true || event.output?.length > MAX_OUTPUT_LENGTH;
    const raw = !original && typeof event.rawCommand === "string"
      ? { rawCommand: event.rawCommand.slice(0, MAX_COMMAND_LENGTH).replace(/[\uD800-\uDBFF]$/, ""), commandTruncated: event.commandTruncated === true || event.rawCommand.length > MAX_COMMAND_LENGTH } : {};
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
  if (event?.kind === "file" && (event.rawCommand !== event.toolName || event.output)) {
    Object.assign(event, { rawCommand: event.toolName, commandTruncated: false, output: "", hostOutputTruncated: false });
    await withEventLock(file, () => writeEvent(file, event, { text, mtime }));
  } else if (typeof event?.output === "string" && event.output.length > MAX_OUTPUT_LENGTH) {
    event.output = event.output.slice(-MAX_OUTPUT_LENGTH);
    event.hostOutputTruncated = true;
    await withEventLock(file, () => writeEvent(file, event, { text, mtime }));
  }
  return event;
}

async function listEvents(dir, prefix = "", includeCleared = false, boundaries) {
  const names = await readdir(dir).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  if (boundaries) for (const name of names) {
    if (/^[a-f0-9]{64}\.boundary$/.test(name)) boundaries.add(name.slice(0,64));
  }
  const files = names.filter((name) => name.startsWith(prefix) && (eventFile.test(name) || (includeCleared && clearedFile.test(name))));
  const entries = await Promise.all(files.map(async (name) => {
    const file = path.join(dir, name);
    const info = await stat(file).catch(() => null);
    return info?.isFile() ? { file, name, mtime: info.mtimeMs } : null;
  }));
  return entries.filter(Boolean).sort((a, b) => b.mtime - a.mtime);
}

const observerGenerations = new WeakMap();

export async function antigravityView(observer, sessionId, rules) {
  const generation = await readFile(path.join(dataRoot, "antigravity", "generation"), "utf8").catch(error => {
    if (error.code !== "ENOENT") throw error;
    return "";
  });
  if (observerGenerations.get(observer) !== generation) {
    if (generation || observerGenerations.has(observer)) await observer.invalidate();
    observerGenerations.set(observer, generation);
  }
  const {events,issues} = await observer.scan();
  const visible = (await visibleEvents(events,"antigravity")).slice(-MAX_RECORDS);
  const groups = new Map();
  for (const event of visible) {
    const id = event.sessionId;
    groups.set(id,{id,updatedAt:Math.max(event.endedAt ?? event.startedAt,groups.get(id)?.updatedAt ?? 0)});
  }
  const sessions = [...groups.values()].sort((a,b)=>b.updatedAt-a.updatedAt);
  const records = sessionId ? commandRecords(sessionId,visible,rules) : [];
  return {sessions,records,issues};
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
  if (host === "antigravity") {
    const {createObserver} = await import("./antigravity.mjs");
    const {events,issues} = await createObserver(undefined, sessionId).scan();
    if (issues.incomplete) throw new Error("日志末行尚未完整写入，未执行清空。请稍后重试。");
    if (issues.missing) throw new Error("会话日志缺失，未执行清空。请在日志恢复后重试。");
    if (issues.denied || issues.unreadable) throw new Error("部分会话无法读取，请检查日志后重试清空。");
    for (const event of events) if (!sessionId || event.sessionId === sessionId)
      commands.add(path.join(dir,digest(event.sessionId)+"-"+digest(event.commandId)));
  }
  if (host === "codex") {
    const issues = {};
    const nativeSessions = await codexTranscripts(sessionId, issues, Boolean(sessionId));
    if (issues.denied || issues.unreadable) throw new Error("日志未能完整读取，请检查后重试清空。");
    for (const session of nativeSessions) {
      if (sessionId && session.sessionId !== sessionId) continue;
      for (const event of session.events) commands.add(path.join(dir, `${digest(session.sessionId)}-${digest(event.commandId)}`));
    }
  }
  if (host === "codex") {
    // Hook-supplied rollouts outside sessions must be inspected before removing the pointers.
    const paths = new Set();
    for (const name of names) {
      if (!name.startsWith(prefix) || !eventFile.test(name)) continue;
      const file = path.join(dir,name);
      const event = await readEvent({ file, mtime:(await stat(file)).mtimeMs });
      if (!event?.transcriptPath || !event.sessionId || sessionId && event.sessionId !== sessionId || paths.has(event.transcriptPath)) continue;
      paths.add(event.transcriptPath);
      const native = await hookTranscript(event, true);
      if (native === null) {
        await writeFile(path.join(dir,digest(event.sessionId)+".boundary"),String(Date.now()));
        continue;
      }
      for (const row of native) for (const id of [row.commandId,row.nativeCommandId]) {
        if (id) commands.add(path.join(dir,digest(event.sessionId)+"-"+digest(id)));
      }
    }
  }
  if (commands.size || host === "antigravity") await mkdir(dir, { recursive: true });
  // Keep only identifiers for recently cleared calls so a late Hook cannot restore their content.
  await Promise.all([...commands].map(async (base) => {
    await writeFile(`${base}.cleared`, "");
    await Promise.all([rm(`${base}.start.json`, { force: true }), rm(`${base}.end.json`, { force: true })]);
  }));
  if (host === "antigravity") await writeFile(path.join(dir, "generation"), randomUUID());
}

async function visibleEvents(events,host = "codex") {
  const cutoff = Date.now() - RECORD_RETENTION_MS;
  const checks = await Promise.all(events.map(async (event) =>
    (event.startedAt ?? event.endedAt ?? Date.now()) >= cutoff
      && !await isCleared(path.join(dataRoot, host, `${digest(event.sessionId)}-${digest(event.commandId)}.cleared`))
      && (!event.nativeCommandId || !await isCleared(path.join(dataRoot, host, `${digest(event.sessionId)}-${digest(event.nativeCommandId)}.cleared`)))));
  return events.filter((_, index) => checks[index]);
}

async function clearBoundary(sessionId) {
  const file = path.join(dataRoot, "codex", digest(sessionId) + ".boundary");
  try {
    const timestamp = Number(await readFile(file, "utf8"));
    return timestamp >= Date.now() - RECORD_RETENTION_MS ? timestamp : 0;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return 0;
  }
}

export async function recentCodexSessions(discover = codexTranscripts) {
  const boundaries = new Set();
  const entries = await listEvents(path.join(dataRoot, "codex"), "", false, boundaries);
  const sessions = new Map();
  const cutoff = Date.now() - RECORD_RETENTION_MS;
  for (const { file, name, mtime } of entries.slice(0, MAX_RECORDS * 2)) {
    if (mtime < cutoff) break;
    const sessionKey = name.slice(0, 64);
    if (sessions.has(sessionKey)) continue;
    const event = await readEvent({ file, mtime });
    if (typeof event?.sessionId !== "string" || !event.sessionId || digest(event.sessionId) !== sessionKey) continue;
    if (boundaries.has(sessionKey) && event.type !== "command.submitted") {
      const boundary = await clearBoundary(event.sessionId);
      if (boundary && !(event.startedAt > boundary)) continue;
    }
    sessions.set(sessionKey, { id: event.sessionId, workdir: event.workdir, updatedAt: mtime });
  }
  for (const session of await discover()) {
    const key = digest(session.sessionId);
    const boundary = boundaries.has(key) ? await clearBoundary(session.sessionId) : 0;
    const events = await visibleEvents(boundary ? session.events.filter(e => e.startedAt > boundary) : session.events);
    if (!events.length) continue;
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

export async function recentCommands(host, sessionId, rules, discover = codexTranscripts) {
  if (typeof sessionId !== "string" || !sessionId) return [];
  const entries = await listEvents(path.join(dataRoot, host), `${digest(sessionId)}-`);
  const events = await Promise.all(entries.filter((entry) => entry.mtime >= Date.now() - RECORD_RETENTION_MS)
    .slice(0, MAX_RECORDS * 2).reverse().map(readEvent));
  const matched = events.filter((event) => event?.sessionId === sessionId).sort((a, b) =>
    Number(a.type !== "command.submitted") - Number(b.type !== "command.submitted")
    || (a.startedAt ?? a.endedAt) - (b.startedAt ?? b.endedAt));
  rules ??= (await (await ruleFiles()).load()).rules;
  if (host !== "codex") return commandRecords(sessionId, matched, rules);
  const native = (await discover()).filter((session) => session.sessionId === sessionId).flatMap((session) => session.events);
  const boundary = await clearBoundary(sessionId);
  // Keep an orphan Post isolated until a new start establishes its identity.
  const starts = new Set(matched.filter(e => e.type === "command.submitted").map(e => e.commandId));
  const safe = boundary ? matched.filter(e => starts.has(e.commandId) || e.startedAt > boundary) : matched;
  const enriched = await enrichCodexEvents(safe, sessionId, native.length ? native : undefined, boundary);
  return commandRecords(sessionId, await visibleEvents(enriched), rules);
}
