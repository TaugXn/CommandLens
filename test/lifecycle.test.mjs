import assert from "node:assert/strict";
import test from "node:test";
import {
  createEmptyState,
  MAX_OUTPUT_LENGTH,
  MAX_RECORDS,
  mergeCommandEvent,
  pruneRecords,
  RECORD_RETENTION_MS,
} from "../app/src/core/lifecycle.mjs";

function event(type, extra = {}) {
  return {
    schemaVersion: 1,
    type,
    sessionId: "session-a",
    rootSessionId: "session-a",
    source: "main",
    commandId: "call-a",
    rawCommand: "Get-Content notes.txt",
    shell: "pwsh",
    explanation: { summary: "读取文本", details: [], ruleVersion: 1 },
    ...extra,
  };
}

test("authoritative end can create a row before start and duplicate start cannot overwrite it", () => {
  const state = createEmptyState();
  mergeCommandEvent(state, event("command.exited", { exitCode: 0, endedAt: 2000, startedAt: 1000 }), 2000);
  const original = structuredClone(state.records[0]);
  mergeCommandEvent(state, event("command.submitted", { rawCommand: "different command", shell: "bash" }), 3000);
  assert.equal(state.records.length, 1);
  assert.equal(state.records[0].status, "succeeded");
  assert.equal(state.records[0].command, original.command);
  assert.equal(state.records[0].shell, original.shell);
});

test("unknown state can later resolve from an authoritative exit", () => {
  const state = createEmptyState();
  mergeCommandEvent(state, event("command.unknown", { processId: null, endedAt: 1500 }), 1500);
  assert.equal(state.records[0].status, "unknown");
  mergeCommandEvent(state, event("command.exited", { processId: null, exitCode: 7, endedAt: 2500 }), 2500);
  assert.equal(state.records[0].status, "failed");
  assert.equal(state.records[0].exitCode, 7);
});

test("output chunks append once and retain only a bounded tail", () => {
  const state = createEmptyState();
  mergeCommandEvent(state, event("command.running", { processId: "p1", output: "start", outputMode: "snapshot" }), 1000);
  mergeCommandEvent(state, event("command.output", { processId: "p1", output: "-more", outputMode: "append", outputEventId: "poll-1" }), 1100);
  mergeCommandEvent(state, event("command.output", { processId: "p1", output: "-more", outputMode: "append", outputEventId: "poll-1" }), 1200);
  assert.equal(state.records[0].output, "start-more");
  mergeCommandEvent(state, event("command.output", { processId: "p1", output: "x".repeat(MAX_OUTPUT_LENGTH + 1), outputMode: "snapshot" }), 1300);
  assert.equal(state.records[0].output.length, MAX_OUTPUT_LENGTH);
  assert.equal(state.records[0].outputTruncated, true);
});

test("record retention and global record cap are enforced", () => {
  const now = 10_000_000;
  const records = Array.from({ length: MAX_RECORDS + 2 }, (_, index) => ({
    startedAt: now - RECORD_RETENTION_MS - (index === 0 ? 1 : -index),
    sequence: index + 1,
  }));
  const pruned = pruneRecords(records, now);
  assert.equal(pruned.length, MAX_RECORDS);
  assert.ok(pruned.every((record) => record.startedAt >= now - RECORD_RETENTION_MS));
  assert.equal(pruned.at(-1).sequence, MAX_RECORDS + 2);
});
