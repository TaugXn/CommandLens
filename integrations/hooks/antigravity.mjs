import { createHash } from "node:crypto";
import { open, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { MAX_COMMAND_LENGTH, MAX_RECORDS, RECORD_RETENTION_MS, limitOutput } from "../../app/src/core/lifecycle.mjs";

const brain = join(homedir(),".gemini","antigravity","brain");
const maxLine = 4 * 1024 * 1024;

// Retain only the command projection. In particular, never copy planner content or tool context.
function consume(state, row, sessionId, fallbackTime) {
  if (row?.type === "PLANNER_RESPONSE") {
    if (!row.tool_calls) return;
    const step = row.step_index;
    if (!Array.isArray(row.tool_calls) || !Number.isSafeInteger(step)) { state.invalid = true; return; }
    for (const [index,call] of row.tool_calls.entries()) {
      if (call?.name !== "run_command") continue;
      const raw = call.args?.CommandLine;
      if (typeof raw !== "string" || !raw.trim()) { state.invalid = true; continue; }
      const commandId = [step,index,row.created_at ?? ""].join("/");
      if (state.calls.has(commandId)) continue;
      const shell = call.args.Shell || (process.platform === "win32" ? "powershell.exe" : "bash");
      const event = {
        schemaVersion:1, sessionId, rootSessionId:sessionId, commandId, type:"command.submitted", awaitingConfirmation:true,
        rawCommand:raw.slice(0,MAX_COMMAND_LENGTH).replace(/[\uD800-\uDBFF]$/,""),
        commandTruncated:raw.length > MAX_COMMAND_LENGTH, shell,
        startedAt:Date.parse(row.created_at) || fallbackTime,
      };
      state.calls.set(commandId,{id:call.id,step,index,event,total:row.tool_calls.length});
      if (state.calls.size > MAX_RECORDS) state.calls.delete(state.calls.keys().next().value);
    }
    if (state.early?.length) state.early = state.early.filter(result => !applyResult(state, result));
    return;
  }
  if (row?.type !== "GENERIC") {
    if (!row?.type || row.tool_calls || row.tool_call_id != null || row.exit_code != null) state.invalid = true;
    return;
  }
  if ((row.name ?? row.tool_name ?? "run_command") !== "run_command") return;
  const refused = row.status === "ERROR" && typeof row.error === "string" &&
    /\b(?:user|approval) (?:denied|declined|rejected)\b|\b(?:denied|declined|rejected) by (?:the )?user\b|用户拒绝/i.test(row.error);
  const result = {
    id: row.tool_call_id, step: row.planner_step_index, index: row.tool_call_index,
    status: row.status, code: Number.isInteger(row.exit_code) ? row.exit_code : null,
    refused, failed: row.status === "ERROR" && Boolean(row.error),
    endedAt: Date.parse(row.completed_at) || fallbackTime,
  };
  if (!applyResult(state, result, row.output)) {
    // Retain correlation and status only. An unmatched result might belong to another tool.
    state.early ??= [];
    state.early.push(result);
    if (state.early.length > MAX_RECORDS) state.early.shift();
  }
}

function applyResult(state, result, output) {
  const {id,step,index,status,code,refused,failed,endedAt} = result;
  const linked = id != null || step != null;
  // Include completed calls so a repeated step-only result cannot settle a sibling.
  const matches = [...state.calls.values()].filter(c =>
    (id == null || c.id === id) && (step == null || c.step === step) && (index == null || c.index === index));
  if (!matches.length) return !linked;
  if (!linked || matches.length !== 1 || (id == null && index == null && matches[0].total !== 1)) {
    const waiting = matches.filter(c => c.event.type === "command.submitted");
    if ((linked || code !== null) && new Set(waiting.map(c => c.step)).size === 1) {
      for (const {event} of waiting) event.type = "command.unknown";
    }
    return true;
  }
  const {event} = matches[0];
  if (event.type === "command.exited") return true;
  if (status === "RUNNING") {
    if (!event.endedAt) event.type = "command.running";
    return true;
  }
  const hasCode = ["DONE","ERROR"].includes(status) && code !== null && !(status === "ERROR" && code === 0);
  if (event.endedAt && !hasCode && !refused && !failed) return true;
  event.endedAt = endedAt;
  event.type = refused || hasCode ? "command.exited" : failed ? "command.failed" : "command.unknown";
  if (refused) event.toolStatus = "rejected";
  else if (hasCode) event.exitCode = code;
  if (typeof output === "string") {
    const clipped = limitOutput(output);
    event.output = clipped.output;
    event.hostOutputTruncated = clipped.outputTruncated;
  }
  return true;
}

// Retain a fingerprint, never the planner text. A truncate-and-grow can keep the same inode.
async function checkpoint(file, offset) {
  const size = Math.min(offset, 4096);
  const bytes = Buffer.alloc(size);
  const {bytesRead} = await file.read(bytes, 0, size, offset - size);
  if (bytesRead !== size) throw new Error("读取期间日志发生变化");
  return createHash("sha256").update(bytes).digest("hex");
}

async function readSession(root, id, previous) {
  const file = await open(join(root,id,".system_generated","logs","transcript_full.jsonl"),"r");
  try {
    const {size,mtimeMs,ctimeMs,dev,ino} = await file.stat();
    if (mtimeMs < Date.now()-RECORD_RETENTION_MS) return;
    const same = previous && previous.dev===dev && previous.ino===ino;
    if (same && previous.size===size && previous.mtimeMs===mtimeMs && previous.ctimeMs===ctimeMs) return previous;
    const appended = same && size > previous.size &&
      await checkpoint(file, previous.offset) === previous.checkpoint;
    const state = appended ? previous : {calls:new Map(),offset:0};
    // Only commit offsets at newlines. An incomplete final line is read again on growth.
    let tail = Buffer.alloc(0), skip = false;
    if (size>state.offset) {
      let cursor = state.offset;
      const stream = file.createReadStream({start:state.offset,end:size-1,autoClose:false});
      for await (const chunk of stream) {
        let start = 0;
        while (start < chunk.length) {
          const end = chunk.indexOf(10,start);
          const part = chunk.subarray(start,end<0 ? chunk.length : end);
          if (tail.length+part.length>maxLine) skip = state.invalid = true;
          if (!skip) tail = Buffer.concat([tail,part]);
          if (end<0) break;
          if (!skip && tail.length) {
            try { consume(state,JSON.parse(tail.toString("utf8")),id,mtimeMs); }
            catch { state.invalid = true; }
          }
          start = end+1;
          state.offset = cursor + start;
          tail = Buffer.alloc(0);
          skip = false;
        }
        cursor += chunk.length;
      }
    }
    state.checkpoint = await checkpoint(file, state.offset);
    const after = await file.stat();
    if (after.size !== size || after.mtimeMs !== mtimeMs || after.ctimeMs !== ctimeMs) {
      throw new Error("读取期间日志发生变化");
    }
    return Object.assign(state,{size,mtimeMs,ctimeMs,dev,ino});
  } finally { await file.close(); }
}

export function createObserver(root = brain, onlySession) {
  const sessions = new Map();
  let scanning, timer, closed = false;
  async function refresh() {
    const issues = {};
    const dirs = await readdir(root,{withFileTypes:true}).catch(error=>{
      issues[error.code==="ENOENT" ? "missing" : "denied"] = 1;
      return [];
    });
    const active = new Set();
    const events = [];
    for (const dir of dirs) {
      if (closed || !dir.isDirectory() || (onlySession && dir.name !== onlySession)) continue;
      const id = dir.name;
      try {
        const state = await readSession(root,id,sessions.get(id));
        if (!state || closed) continue;
        active.add(id);
        sessions.set(id,state);
        if (state.size > state.offset) issues.incomplete = (issues.incomplete || 0)+1;
        if (state.invalid) issues.unreadable = (issues.unreadable || 0)+1;
        for (const {event} of state.calls.values()) if (event.startedAt >= Date.now()-RECORD_RETENTION_MS) events.push({...event});
      } catch (error) {
        const key = error.code==="ENOENT" ? "missing" : "unreadable";
        issues[key] = (issues[key] || 0)+1;
      }
    }
    for (const id of sessions.keys()) if (!active.has(id)) sessions.delete(id);
    if (onlySession && !dirs.some(dir => dir.isDirectory() && dir.name === onlySession) && !issues.denied) issues.missing = 1;
    return {events:events.sort((a,b)=>a.startedAt-b.startedAt),issues};
  }
  const scan = () => closed ? Promise.resolve({events:[],issues:{}}) : scanning ??= refresh().finally(()=>{scanning=undefined;});
  return {
    scan,
    async invalidate() {
      await scanning;
      sessions.clear();
    },
    start() {
      if (timer || closed) return;
      const tick = () => void scan().catch(()=>{});
      tick();
      timer = setInterval(tick,3000);
      timer.unref();
    },
    close() { closed=true; clearInterval(timer); sessions.clear(); },
  };
}
