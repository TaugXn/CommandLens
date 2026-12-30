import { mkdir, readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { createUpdater, validAction } from "./src/core/updates.mjs";
import { defineApp } from "./sdk/app-contract/server-client.js";
import { compactHanaFileEvent, compactHanaResult, createHanaAdapter } from "./src/adapters/hana.mjs";
import { filePresentation } from "./src/core/file-ops.mjs";
import { canonicalShell, explainCommand, EXPLANATION_VERSION, mergeRules, parseRuleMarkdown } from "./src/core/explain.mjs";
import { createRuleFiles } from "./src/core/rule-files.mjs";
import {
  createEmptyState,
  MAX_COMMAND_LENGTH,
  MAX_OUTPUT_LENGTH,
  MAX_RECORDS,
  limitOutput,
  mergeCommandEvent,
  pruneRecords,
  recordsForSession,
  RECORD_RETENTION_MS,
} from "./src/core/lifecycle.mjs";

const EVENT_TYPES = ["block_update", "tool_execution_start", "tool_execution_update", "tool_execution_end"];
const MAX_BINDINGS = 30;
const MAX_PENDING_EVENTS = 128;
const PENDING_EVENT_TTL_MS = 15_000;

function clearedKey(root, session, call) {
  return createHash("sha256").update(JSON.stringify([root, session, call])).digest("hex");
}

function restoreState(saved) {
  const state = createEmptyState();
  if (!saved || saved.version !== 1 || typeof saved !== "object") return state;
  state.records = Array.isArray(saved.records) ? saved.records.filter((record) => record && typeof record.id === "string" && typeof record.rootSessionId === "string") : [];
  state.bindings = Array.isArray(saved.bindings)
    ? [...new Map(saved.bindings
      .filter(binding => typeof binding?.sessionId === "string" && binding.sessionId && typeof binding.sessionPath === "string" && binding.sessionPath)
      .map(binding => [binding.sessionId, binding])).values()].sort((a, b) => a.lastBoundAt - b.lastBoundAt).slice(-MAX_BINDINGS)
    : [];
  state.activeRootId = typeof saved.activeRootId === "string" ? saved.activeRootId : null;
  state.blockedSessionIds = Array.isArray(saved.blockedSessionIds) ? saved.blockedSessionIds.filter((id) => typeof id === "string") : [];
  state.permissionNotice = typeof saved.permissionNotice === "string" ? saved.permissionNotice : null;
  state.customRules = Array.isArray(saved.customRules) ? saved.customRules : [];
  state.effectiveRules = Array.isArray(saved.effectiveRules) ? saved.effectiveRules : null;
  state.ruleError = typeof saved.ruleError === "string" ? saved.ruleError : null;
  state.trackingNotice = typeof saved.trackingNotice === "string" ? saved.trackingNotice : null;
  const maxSequence = state.records.reduce((maximum, record) => Math.max(maximum, Number(record.sequence) || 0), 0);
  const maxRevision = state.records.reduce((maximum, record) => Math.max(maximum, Number(record.revision) || 0), 0);
  state.nextSequence = Math.max(maxSequence + 1, Number(saved.nextSequence) || 1);
  state.nextRevision = Math.max(maxRevision + 1, Number(saved.nextRevision) || 1);
  state.clearedCalls = Array.isArray(saved.clearedCalls)
    ? saved.clearedCalls.filter(key => typeof key === "string" && /^[a-f0-9]{64}$/.test(key)).slice(-MAX_RECORDS) : [];
  state.clearRevision = Math.max(0, Number(saved.clearRevision) || 0);
  for (const record of state.records) {
    record.kind ??= "terminal";
    if (record.kind === "file") {
      record.fileView = filePresentation(record.fileActions ?? [], record.fileActionsIncomplete, record.workdir);
      Object.assign(record, { command: record.toolName, commandTruncated: false, output: "", outputTruncated: false, hostOutputTruncated: false });
    }
    Object.assign(record, limitOutput(typeof record.output === "string" ? record.output : "", record.outputTruncated === true));
    record.terminalTaskSettled = record.terminalTaskSettled === true;
    record.terminalId ??= record.processId ?? null;
    record.revision ??= state.nextRevision++;
  }
  state.records = pruneRecords(state.records);
  return state;
}

function safeErrorText(error) {
  if (!error) return "未知错误";
  const message = typeof error.message === "string" ? error.message : String(error);
  return message.replace(/[\r\n\t]+/g, " ").slice(0, 300);
}

function deferredEvent(event, sessionPath, createdAt = Date.now()) {
  if (!event || !["exec_command", "write", "edit"].includes(event.toolName) || !["tool_execution_start", "tool_execution_update", "tool_execution_end"].includes(event.type)) return null;
  if (event.toolName !== "exec_command") return { event: compactHanaFileEvent(event), sessionPath, createdAt, rootIdAtObservation: null };
  const copy = { type: event.type, toolName: event.toolName, toolCallId: event.toolCallId, isError: event.isError === true };
  if (event.type === "tool_execution_start") {
    const args = event.args && typeof event.args === "object" ? event.args : {};
    copy.args = {
      cmd: typeof args.cmd === "string" ? args.cmd.slice(0, MAX_COMMAND_LENGTH + 1) : typeof args.command === "string" ? args.command.slice(0, MAX_COMMAND_LENGTH + 1) : "",
      shell: typeof args.shell === "string" ? args.shell.slice(0, 80) : null,
      workdir: typeof args.workdir === "string" ? args.workdir.slice(0, 1024) : null,
    };
  } else {
    if (event.type === "tool_execution_update") copy.partialResult = compactHanaResult(event.partialResult);
    else copy.result = compactHanaResult(event.result);
  }
  return { event: copy, sessionPath, createdAt, rootIdAtObservation: null };
}

export default defineApp(async (sdk) => {
  const dataDir = sdk.dataDir;
  const rulesDir = join(dataDir, "rules");
  const storage = sdk.storage.global;
  await mkdir(rulesDir, { recursive: true });

  const builtInMarkdown = await readFile(new URL("./rules/builtin.md", import.meta.url), "utf8");
  const builtInRules = parseRuleMarkdown(builtInMarkdown, "built-in");
  const manifest = JSON.parse(await readFile(new URL("./manifest.json", import.meta.url), "utf8"));
  const ruleFiles = createRuleFiles(rulesDir, builtInRules, "hana", manifest.version);
  let saved = await storage.get("commandlens.state.v1", null);
  const state = restoreState(structuredClone(saved));
  state.capturePaused = saved?.capturePaused === true;
  let activeRules = state.effectiveRules ?? (state.customRules.length ? mergeRules(builtInRules, state.customRules) : []);
  function explain(command, shell) {
    try { return explainCommand(command, shell, activeRules); }
    catch { return undefined; }
  }

  const adapter = createHanaAdapter();
  const pendingEvents = [];
  let identityByPath = new Map();
  let identityById = new Map();
  let eventQueue = Promise.resolve();
  let writing = null;
  let dirty = false;
  let outputTimer;
  let persistenceWarning = null;
  const patches = [];
  const verified = new Map();
  const missingRoots = new Set();
  let childTasks = [];
  let taskAccess = true;
  let nextTaskRefreshAt = 0;
  let nextCapabilityRefreshAt = 0;

  async function save(snapshot) {
    try {
      await storage.set("commandlens.state.v1", snapshot);
      persistenceWarning = null;
      return true;
    } catch {
      persistenceWarning = "本地保存失败，将自动重试。";
      try { await sdk.logger.error("命令透镜本地保存失败。"); } catch {}
      return false;
    }
  }

  // Take a snapshot only when the previous write has finished.
  function schedulePersist(defer = false) {
    dirty = true;
    if (defer) {
      outputTimer ??= setTimeout(() => schedulePersist(), 100);
      outputTimer.unref?.();
      return;
    }
    clearTimeout(outputTimer);
    outputTimer = undefined;
    writing ??= (async () => {
      do {
        dirty = false;
        if (!await save(JSON.parse(JSON.stringify(state)))) {
          dirty = true;
          break;
        }
      } while (dirty && !outputTimer);
      writing = null;
    })();
    return writing;
  }

  function refreshExplanations(rulesChanged) {
    for (const record of state.records) {
      if (record.kind === "file") continue;
      if ((!rulesChanged && record.ruleVersion === EXPLANATION_VERSION) || record.commandTruncated || !record.command
        || !["powershell", "bash"].includes(canonicalShell(record.shell))) continue;
      const next = explain(record.command, record.shell);
      if (!next) {
        if (rulesChanged) record.ruleVersion = 0;
        continue;
      }
      record.explanation = next;
      record.ruleVersion = EXPLANATION_VERSION;
      record.revision = state.nextRevision++;
    }
  }

  async function loadRules(initial = false) {
    const previousError = state.ruleError;
    const revision = state.nextRevision;
    const previousRules = JSON.stringify(state.effectiveRules);
    const persistChanges = () => {
      if (previousError !== state.ruleError || revision !== state.nextRevision ||
          previousRules !== JSON.stringify(state.effectiveRules) || initial && JSON.stringify(saved) !== JSON.stringify(state))
        return schedulePersist();
    };
    try {
      const result = await ruleFiles.load();
      if (!result.ok) {
        if (result.hasSnapshot) {
          const changed = JSON.stringify(state.effectiveRules) !== JSON.stringify(result.rules);
          activeRules = state.effectiveRules = result.rules;
          refreshExplanations(changed);
        }
        throw new Error(result.error);
      }
      const rulesChanged = JSON.stringify(state.effectiveRules) !== JSON.stringify(result.rules);
      activeRules = state.effectiveRules = result.rules;
      state.ruleError = null;
      refreshExplanations(rulesChanged);
      await persistChanges();
      return { ok: true, count: result.rules.length };
    } catch (error) {
      state.ruleError = safeErrorText(error);
      await persistChanges();
      return { ok: false, error: state.ruleError };
    }
  }

  await loadRules(true);
  saved = null;
  async function updateRules(context) {
    const pending = eventQueue.then(() => loadRules());
    eventQueue = pending.catch(() => {});
    const result = await pending;
    return context.json(result, result.ok ? 200 : 422);
  }

  const validId = value => typeof value === "string" && value.length > 0 && value.length <= 2048;
  function forgetAssociations(root) {
    adapter.forget(root);
    const remove = id => !root || id === root;
    for (const [key, item] of verified) if (remove(item.root)) verified.delete(key);
    for (const queue of [patches, pendingEvents]) {
      for (let i = queue.length - 1; i >= 0; i--) if (remove(queue[i].rootIdAtObservation)) queue.splice(i, 1);
    }
    if (root) missingRoots.delete(root);
    else missingRoots.clear();
  }

  function updateIdentityMaps(tasks) {
    if (tasks) {
      childTasks = tasks.filter(task => task?.type === "subagent" && validId(task.taskId))
        .map(({ taskId, parentSessionId, parentSessionPath, metadata }) => ({
          taskId, parentSessionId, parentSessionPath, sessionId: metadata?.sessionId,
          sessionPath: metadata?.sessionPath, threadId: metadata?.threadId,
        }));
    }
    const previous = new Map([...identityByPath.values()].map(item => [item.sessionId, item]));
    const priorTasks = new Map(verified);
    verified.clear();
    const now = Date.now();
    while (patches.length && pendingIsExpired(patches[0], now)) patches.shift();
    missingRoots.clear();
    identityByPath = new Map();
    identityById = new Map();
    for (const binding of state.bindings) {
      if (state.blockedSessionIds.includes(binding.sessionId)) continue;
      const identity = { rootSessionId: binding.sessionId, sessionId: binding.sessionId, source: "main", sessionPath: binding.sessionPath };
      identityByPath.set(binding.sessionPath, identity);
      identityById.set(binding.sessionId, identity);
    }
    const unresolved = new Set(childTasks);
    let changed = true;
    while (changed) {
      changed = false;
      for (const task of unresolved) {
        const parent = identityById.get(task.parentSessionId);
        if (!parent || (task.parentSessionPath && task.parentSessionPath !== parent.sessionPath)) continue;
        const root = parent.rootSessionId;
        const matches = item => item && item.root === root && item.parent === parent.sessionId
          && item.path === parent.sessionPath && (!task.threadId || !item.threadId || task.threadId === item.threadId)
          && (!task.sessionId || task.sessionId === item.sessionId) && (!task.sessionPath || task.sessionPath === item.sessionPath);
        const known = priorTasks.get(task.taskId);
        const patch = patches.find(item => item.taskId === task.taskId && matches(item) && (!item.reply ||
          [...priorTasks.values(), ...verified.values()].some(old => old.root === root && old.parent === parent.sessionId
            && old.threadId === item.threadId && old.sessionId === item.sessionId && old.sessionPath === item.sessionPath)));
        const source = validId(task.sessionId) && validId(task.sessionPath) ? task : matches(known) ? known : patch;
        if (!source) continue;
        const { sessionId, sessionPath } = source;
        const existing = identityById.get(sessionId);
        if (existing || identityByPath.has(sessionPath)) {
          if (existing?.source !== "child" || existing.rootSessionId !== root || existing.sessionPath !== sessionPath) continue;
        }
        const threadId = task.threadId || source.threadId;
        verified.set(task.taskId, { root, parent: parent.sessionId, path: parent.sessionPath, threadId, sessionId, sessionPath });
        const identity = { rootSessionId: root, sessionId, source: "child", sessionPath };
        identityByPath.set(sessionPath, identity);
        identityById.set(sessionId, identity);
        unresolved.delete(task);
        changed = true;
      }
    }
    for (let i = patches.length - 1; i >= 0; i--) {
      if (verified.has(patches[i].taskId)) patches.splice(i, 1);
    }
    for (const task of unresolved) {
      const parent = identityById.get(task.parentSessionId);
      if (parent && (!task.parentSessionPath || task.parentSessionPath === parent.sessionPath)) missingRoots.add(parent.rootSessionId);
    }
    // A task may leave the registry before its last tool result arrives.
    if (taskAccess) for (const record of state.records) {
      const old = previous.get(record.sessionId);
      if (old?.source !== "child" || old.rootSessionId !== record.rootSessionId || !identityById.has(old.rootSessionId)
        || identityByPath.has(old.sessionPath) || identityById.has(old.sessionId)
        || !["pending", "running", "unknown"].includes(record.status)) continue;
      identityByPath.set(old.sessionPath, { ...old, finishing: true });
    }
  }

  function pendingIsExpired(item, now = Date.now()) {
    return now - item.createdAt > PENDING_EVENT_TTL_MS;
  }

  function pruneBindings() {
    const inFlightRoots = new Set(state.records.filter((record) => ["pending", "running", "unknown"].includes(record.status)).map((record) => record.rootSessionId));
    state.bindings = state.bindings.filter((binding) => binding.sessionId === state.activeRootId || inFlightRoots.has(binding.sessionId));
    const keep = new Set(state.bindings.map((binding) => binding.sessionId));
    for (const [path, identity] of identityByPath) if (!keep.has(identity.rootSessionId)) {
      forgetAssociations(identity.rootSessionId);
      identityByPath.delete(path);
    }
    for (const [sessionId, identity] of identityById) if (!keep.has(identity.rootSessionId)) identityById.delete(sessionId);
  }

  async function applyNormalized(event) {
    if (!event) return false;
    const id = `${event.sessionId}\u0000${event.commandId}`;
    const beforeRecord = state.records.find((record) => record.rootSessionId === event.rootSessionId && record.id === id);
    const previousTime = beforeRecord?.updatedAt;
    const previousStatus = beforeRecord?.status;
    const before = beforeRecord ? JSON.stringify(beforeRecord) : null;
    mergeCommandEvent(state, event);
    const afterRecord = state.records.find((record) => record.rootSessionId === event.rootSessionId && record.id === id);
    const updatedAt = afterRecord?.updatedAt;
    if (beforeRecord && afterRecord) afterRecord.updatedAt = previousTime;
    const after = afterRecord ? JSON.stringify(afterRecord) : null;
    if (before !== after) {
      if (afterRecord) {
        afterRecord.updatedAt = updatedAt;
        afterRecord.revision = state.nextRevision++;
      }
      pruneBindings();
      schedulePersist(event.type === "command.output" || event.type === "command.running" && previousStatus === "running");
      return true;
    }
    return false;
  }

  async function handleEvent(event, sessionPath, allowBuffer = true, rootIdAtObservation = state.activeRootId) {
    if (typeof sessionPath !== "string" || !sessionPath) return;
    if (state.capturePaused) rootIdAtObservation = null;
    if (!rootIdAtObservation && event.type !== "tool_execution_end") return;
    const identity = identityByPath.get(sessionPath);
    const eventName = typeof event?.toolName === "string" ? event.toolName : "";
    const eventCallId = typeof event?.toolCallId === "string" ? event.toolCallId : "";
    const reply = eventName === "subagent_reply" && event.type === "tool_execution_end" && !event.isError;
    if (event.type === "block_update" || reply) {
      if (!taskAccess || !identity || identity.finishing || identity.rootSessionId !== rootIdAtObservation) return;
      const data = reply ? event.result?.details : event.patch;
      const taskId = reply ? data?.taskId : event.taskId;
      const sessionId = data?.sessionId, childPath = reply ? data?.sessionPath : data?.streamKey;
      if (![taskId, sessionId, childPath].every(validId) || ((reply || data.threadId != null) && !validId(data.threadId))) return;
      patches.push({ taskId, root: identity.rootSessionId, parent: identity.sessionId, path: sessionPath,
        sessionId, sessionPath: childPath, threadId: data.threadId, reply, rootIdAtObservation, createdAt: Date.now() });
      if (patches.length > MAX_PENDING_EVENTS) patches.shift();
      if (childTasks.some(task => task.taskId === taskId)) {
        updateIdentityMaps();
        await replayPendingEvents();
      } else await refreshChildAssociations();
      return;
    }
    if (identity?.finishing && eventName !== "write_stdin" && (event.type !== "tool_execution_end" || !state.records.some(record =>
      record.sessionId === identity.sessionId && record.rootSessionId === identity.rootSessionId && record.commandId === eventCallId))) return;
    if (!identity) {
      if (taskAccess && allowBuffer && rootIdAtObservation) {
        const deferred = deferredEvent(event, sessionPath);
        if (deferred) {
          deferred.rootIdAtObservation = rootIdAtObservation;
          pendingEvents.push(deferred);
          if (pendingEvents.length > MAX_PENDING_EVENTS) pendingEvents.splice(0, pendingEvents.length - MAX_PENDING_EVENTS);
        }
      }
      return;
    }
    if (state.blockedSessionIds.includes(identity.rootSessionId)) return;
    if (["exec_command", "write", "edit"].includes(eventName) && event.type === "tool_execution_start"
      && (!rootIdAtObservation || identity.rootSessionId !== rootIdAtObservation)) return;
    if (["exec_command", "write", "edit"].includes(eventName) && event.type !== "tool_execution_start" && eventCallId
      && !state.records.some((record) => record.rootSessionId === identity.rootSessionId && record.sessionId === identity.sessionId && record.commandId === eventCallId)) {
      // Never buffer late updates for a cleared invocation for reuse by a new start.
      if (state.clearedCalls?.includes(clearedKey(identity.rootSessionId, identity.sessionId, eventCallId))) return;
      if (allowBuffer && rootIdAtObservation) {
        const deferred = deferredEvent(event, sessionPath);
        if (deferred) {
          deferred.rootIdAtObservation = rootIdAtObservation;
          pendingEvents.push(deferred);
          if (pendingEvents.length > MAX_PENDING_EVENTS) pendingEvents.splice(0, pendingEvents.length - MAX_PENDING_EVENTS);
        }
      }
      return;
    }
    const normalized = adapter(event, sessionPath, identity, state.records, explain);
    if (normalized) await applyNormalized(normalized);
    if (["exec_command", "write", "edit"].includes(eventName) && event.type === "tool_execution_start") await replayPendingEvents();
  }

  async function replayPendingEvents() {
    const now = Date.now();
    const pending = pendingEvents.splice(0, pendingEvents.length);
    for (const item of pending) {
      if (pendingIsExpired(item, now)) continue;
      const identity = identityByPath.get(item.sessionPath);
      if (!identity || identity.rootSessionId !== item.rootIdAtObservation) { pendingEvents.push(item); continue; }
      const event = item.event;
      if (event.type !== "tool_execution_start" && ["exec_command", "write", "edit"].includes(event.toolName)
        && !state.records.some((record) => record.rootSessionId === identity.rootSessionId && record.sessionId === identity.sessionId && record.commandId === event.toolCallId)) {
        if (!state.clearedCalls?.includes(clearedKey(identity.rootSessionId, identity.sessionId, event.toolCallId))) {
          pendingEvents.push(item);
        }
        continue;
      }
      await handleEvent(event, item.sessionPath, false, item.rootIdAtObservation);
    }
  }

  async function hasSessionReadGrant(sessionId) {
    const result = await sdk.capabilities.get({ sessionId });
    const grant = result?.capabilities?.find((item) => item?.capability === "app/sessions.read");
    return grant?.status === "always" || grant?.status === "session";
  }

  async function refreshSessionCapabilities(force = false) {
    if (!state.bindings.length || (!force && Date.now() < nextCapabilityRefreshAt)) return false;
    nextCapabilityRefreshAt = Date.now() + 15_000;
    let changed = false;
    for (const binding of state.bindings) {
      if (state.blockedSessionIds.includes(binding.sessionId)) continue;
      let allowed = false;
      try { allowed = await hasSessionReadGrant(binding.sessionId); } catch { /* revoked or unreadable grants fail closed */ }
      if (!allowed) {
        state.blockedSessionIds.push(binding.sessionId);
        forgetAssociations(binding.sessionId);
        changed = true;
      }
    }
    const activeBlocked = state.activeRootId && state.blockedSessionIds.includes(state.activeRootId);
    if (activeBlocked) state.capturePaused = true;
    const nextNotice = activeBlocked ? "聊天读取权限已撤销或未授予；命令采集已暂停。重新授予权限后请重新选择聊天。"
      : state.capturePaused ? "命令采集已暂停，请重新绑定当前聊天。" : null;
    if (state.permissionNotice !== nextNotice) { state.permissionNotice = nextNotice; changed = true; }
    if (changed) {
      updateIdentityMaps();
      nextTaskRefreshAt = 0;
      await schedulePersist();
    }
    return changed;
  }

  async function refreshChildAssociations() {
    const usableBindings = state.bindings.filter((binding) => !state.blockedSessionIds.includes(binding.sessionId));
    if (!usableBindings.length || Date.now() < nextTaskRefreshAt) return;
    try {
      const tasks = await sdk.tasks.list({ scope: "all" });
      taskAccess = true;
      updateIdentityMaps(tasks);
      await settleTerminalTasks(tasks);
      state.trackingNotice = null;
      await replayPendingEvents();
    } catch (error) {
      if (!["EACCES","EPERM","PERMISSION_DENIED"].includes(error.code) && !/permission|denied|权限/i.test(error.message)) {
        nextTaskRefreshAt = Date.now() + 15_000;
        state.trackingNotice = "任务列表暂时无法读取，稍后重试。";
        return;
      }
      taskAccess = false;
      forgetAssociations();
      updateIdentityMaps([]);
      nextTaskRefreshAt = Date.now() + 15_000;
      const notice = "宿主未提供跨任务关联权限；主聊天仍会记录，部分子 Agent 命令可能无法归属。";
      if (state.trackingNotice !== notice) {
        state.trackingNotice = notice;
        await schedulePersist();
      }
    }
  }

  async function settleTerminalTasks(tasks) {
    for (const task of tasks) {
      if (task?.type !== "terminal-command" || typeof task.taskId !== "string") continue;
      const metadata = task.metadata && typeof task.metadata === "object" ? task.metadata : {};
      const terminalId = metadata.terminalId;
      const sessionPath = typeof metadata.sessionPath === "string" ? metadata.sessionPath : task.parentSessionPath;
      const result = task.result && typeof task.result === "object" ? task.result : null;
      if ((typeof terminalId !== "string" && typeof terminalId !== "number") || typeof sessionPath !== "string" || !result
        || !Object.hasOwn(result, "exitCode") || (result.exitCode !== null && !Number.isInteger(result.exitCode))) continue;
      const identity = identityByPath.get(sessionPath);
      if (!identity || state.blockedSessionIds.includes(identity.rootSessionId)) continue;
      const record = state.records.find((item) => item.rootSessionId === identity.rootSessionId && item.sessionId === identity.sessionId
        && item.taskId === task.taskId
        && item.terminalId === String(terminalId)
        && item.terminalTaskSettled !== true);
      if (!record) continue;
      const outputTail = typeof result.outputTail === "string" ? result.outputTail.slice(-MAX_OUTPUT_LENGTH - 1) : "";
      await applyNormalized({
        schemaVersion: 1,
        type: "command.exited",
        sessionId: record.sessionId,
        rootSessionId: record.rootSessionId,
        source: record.source,
        commandId: record.commandId,
        processId: record.processId,
        taskId: record.taskId,
        startedAt: record.startedAt,
        exitCode: result.exitCode,
        endedAt: Date.now(),
        output: outputTail,
        outputMode: "snapshot",
        hostOutputTruncated: Boolean(outputTail),
        terminalTaskSettled: true,
      });
    }
  }

  await refreshSessionCapabilities(true);
  updateIdentityMaps([]);
  await refreshChildAssociations();

  const subscribeReceipt = await sdk.bus.subscribe((event, sessionPath) => {
    const rootIdAtObservation = state.capturePaused ? null : state.activeRootId;
    eventQueue = eventQueue.then(() => handleEvent(event, sessionPath, true, rootIdAtObservation)).catch(async (error) => {
      try { await sdk.logger.error("命令透镜无法处理一条宿主事件。"); } catch { /* event contents stay local */ }
    });
  }, { types: EVENT_TYPES });

  const taskRefreshTimer = setInterval(() => {
    eventQueue = eventQueue.then(async () => {
      if (dirty && !writing && !outputTimer) await schedulePersist();
      const beforeCount = state.records.length;
      const beforeBindingCount = state.bindings.length;
      state.records = pruneRecords(state.records);
      pendingEvents.splice(0, pendingEvents.length, ...pendingEvents.filter((item) => !pendingIsExpired(item)));
      pruneBindings();
      if (state.records.length !== beforeCount || state.bindings.length !== beforeBindingCount) await schedulePersist();
      await refreshSessionCapabilities();
      await refreshChildAssociations();
    }).catch(async (error) => {
      try { await sdk.logger.warn("命令透镜子 Agent 关联刷新失败。"); } catch { /* task fields stay local */ }
    });
  }, 5000);
  taskRefreshTimer.unref();

  function clearRecords(context, sessionId = null) {
    const pending = eventQueue.then(async () => {
      if (sessionId !== null && sessionId !== state.activeRootId) return context.json({ error: "当前聊天已切换，请重新发起清理。" }, 409);
      const cleared = new Set(state.clearedCalls);
      for (const record of state.records) {
        if (sessionId && record.rootSessionId !== sessionId) continue;
        const key = clearedKey(record.rootSessionId, record.sessionId, record.commandId);
        cleared.delete(key);
        cleared.add(key);
      }
      clearTimeout(outputTimer);
      outputTimer = undefined;
      await writing;
      const revision = state.nextRevision;
      const candidate = {
        ...state, clearedCalls: [...cleared].slice(-MAX_RECORDS),
        records: sessionId ? state.records.filter(record => record.rootSessionId !== sessionId) : [],
        nextSequence: sessionId ? state.nextSequence : 1,
        bindings: sessionId ? state.bindings : state.bindings.filter(binding => binding.sessionId === state.activeRootId),
        clearRevision: revision, nextRevision: revision + 1,
      };
      if (!await save(JSON.parse(JSON.stringify(candidate)))) {
        persistenceWarning = "清理结果未能保存，请重试。";
        return context.json({ error: persistenceWarning }, 500);
      }
      dirty = false;
      Object.assign(state, candidate);
      forgetAssociations(sessionId);
      if (sessionId) childTasks = childTasks.filter(task => identityById.get(task.parentSessionId)?.rootSessionId !== sessionId);
      else childTasks = [];
      updateIdentityMaps();
      return context.json({ ok: true, revision });
    });
    eventQueue = pending.catch(() => {});
    return pending;
  }

  const updatesDir = join(dataDir, "updates");
  const update = createUpdater({
    dir: updatesDir, current: manifest.version, kind: "hana",
    fetcher: (url, options) => sdk.network.fetch(url, options),
    install: async ({ archive, name }) => {
      const path = join(updatesDir, name);
      await rename(archive, path);
      return { path, message: "已校验，尚未安装。在 Hana 市场 → 已安装 → 安装中选择此 ZIP 并审阅。取消可继续用旧版。包路径：" + path };
    },
  });
  await sdk.routes.register((app) => {
    app.post("/updates", async context => {
      const input = await context.req.json().catch(() => null);
      if (!validAction(input)) return context.json({ error: "无效的更新操作。" }, 400);
      return context.json(await update(input.action, input.version));
    });
    app.get("/snapshot", (context) => {
      const rootId = state.activeRootId;
      const active = state.bindings.find((binding) => binding.sessionId === rootId) ?? null;
      const afterValue = context.req.query("after");
      const parsedAfter = afterValue === undefined ? null : Number(afterValue);
      const incremental = Number.isSafeInteger(parsedAfter) && parsedAfter >= 0;
      const sessionRecords = active ? recordsForSession(state, active.sessionId) : [];
      const cleared = incremental && parsedAfter < state.clearRevision;
      const visibleRecords = incremental && !cleared ? sessionRecords.filter((record) => record.revision > parsedAfter) : sessionRecords;
      return context.json({
        session: active ? { sessionId: active.sessionId, title: active.title, agentId: active.agentId } : null,
        records: visibleRecords,
        revision: state.nextRevision - 1,
        clearRevision: state.clearRevision,
        cleared,
        recordFloorSequence: sessionRecords.length ? sessionRecords[0].sequence : state.nextSequence,
        retentionDays: Math.ceil(RECORD_RETENTION_MS / (24 * 60 * 60 * 1000)),
        recordLimit: MAX_RECORDS,
        commandLimit: MAX_COMMAND_LENGTH,
        outputLimit: MAX_OUTPUT_LENGTH,
        ruleError: state.ruleError,
        permissionNotice: state.permissionNotice,
        trackingNotice: state.trackingNotice || (missingRoots.has(rootId) ? "宿主缺少子会话关联信息，当前聊天的部分子命令无法归属。" : null),
        persistenceWarning,
      });
    });

    app.post("/bind", context => {
      const pending = eventQueue.then(() => bind(context));
      eventQueue = pending.catch(() => {});
      return pending;
    });

    async function bind(context) {
      let body;
      try { body = await context.req.json(); } catch { return context.json({ error: "会话选择数据无效。" }, 400); }
      if (body?.sessionId === null) {
        if (body?.sessionPath === null) {
          if (!state.activeRootId && !state.capturePaused) return context.json({ ok: true, session: null });
          state.activeRootId = null;
          state.capturePaused = false;
          state.permissionNotice = null;
          pruneBindings();
          await schedulePersist();
          return context.json({ ok: true, session: null });
        }
        return context.json({ error: "会话选择数据无效。" }, 400);
      }
      if (typeof body?.sessionId !== "string" || !body.sessionId) return context.json({ error: "会话选择数据无效。" }, 400);
      const pause = async (error, status) => {
        await refreshSessionCapabilities(true);
        if (!state.capturePaused) {
          state.capturePaused = true;
          state.permissionNotice = error;
          await schedulePersist();
        }
        return context.json({ error }, status);
      };
      let session;
      try {
        const result = await sdk.bus.request("session:get", { sessionId: body.sessionId, scope: "all" });
        session = result?.session;
      } catch {
        return pause("无法验证当前聊天，采集已暂停，请重试。", 403);
      }
      if (!session || session.sessionId !== body.sessionId || typeof session.path !== "string" || !session.path) {
        return pause("宿主没有返回可绑定的当前聊天，采集已暂停。", 404);
      }
      let sessionReadGranted = false;
      try { sessionReadGranted = await hasSessionReadGrant(session.sessionId); } catch { /* fail closed */ }
      if (!sessionReadGranted) {
        return pause("尚未授予聊天读取权限；命令采集已暂停。", 403);
      }
      const previous = JSON.stringify([state.activeRootId, state.bindings, state.capturePaused, state.blockedSessionIds]);
      state.capturePaused = false;
      state.blockedSessionIds = state.blockedSessionIds.filter((id) => id !== session.sessionId);
      state.permissionNotice = null;
      const binding = {
        sessionId: session.sessionId.slice(0, 256),
        sessionPath: session.path.slice(0, 2048),
        title: typeof session.title === "string" ? session.title.slice(0, 240) : "当前聊天",
        agentId: typeof session.agentId === "string" ? session.agentId.slice(0, 128) : null,
        lastBoundAt: state.activeRootId === session.sessionId ? state.bindings.at(-1)?.lastBoundAt ?? Date.now() : Date.now(),
      };
      const inFlightRoots = new Set(state.records.filter((record) => ["pending", "running", "unknown"].includes(record.status)).map((record) => record.rootSessionId));
      for (const item of state.bindings) {
        if (item.sessionId === binding.sessionId ? item.sessionPath !== binding.sessionPath : !inFlightRoots.has(item.sessionId))
          forgetAssociations(item.sessionId);
      }
      state.bindings = [...state.bindings.filter(item => item.sessionId !== binding.sessionId && inFlightRoots.has(item.sessionId)), binding].slice(-MAX_BINDINGS);
      state.activeRootId = binding.sessionId;
      updateIdentityMaps();
      if (dirty || previous !== JSON.stringify([state.activeRootId, state.bindings, state.capturePaused, state.blockedSessionIds])) await schedulePersist();
      else await writing;
      await refreshChildAssociations();
      return context.json({ ok: true, session: { sessionId: binding.sessionId, title: binding.title } });
    }

    app.post("/clear", (context) => clearRecords(context));
    app.post("/clear-session", async (context) => {
      const body = await context.req.json().catch(() => null);
      if (typeof body?.sessionId !== "string" || !body.sessionId) return context.json({ error: "尚未选择要清空的聊天。" }, 400);
      return clearRecords(context, body.sessionId);
    });

    for (const kind of ["builtin", "custom"]) {
      app.post("/rules/open-" + kind, async context => {
        try { return context.json({ path: await ruleFiles.openPath(kind) }); }
        catch (error) { return context.json({ error: safeErrorText(error) }, 422); }
      });
    }
    app.post("/rules/reload", (context) => updateRules(context));
  });

  try { await sdk.logger.info("命令透镜已启动。"); } catch { /* logging is optional */ }
});
