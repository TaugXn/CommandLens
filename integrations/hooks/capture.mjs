import { readFileSync } from "node:fs";
import { fromHook } from "./events.mjs";
import { saveEvent } from "./store.mjs";

try {
  const host = process.argv[2];
  if (host === "claude" || host === "codex") {
    const event = fromHook(host, JSON.parse(readFileSync(0, "utf8")));
    if (event) await saveEvent(host, event);
  }
} catch (error) {
  // A telemetry failure must not block or replace the host's tool result.
  process.stderr.write(`CommandLens: ${error.code ?? error.name}\n`);
}
