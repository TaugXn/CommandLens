import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { deferValidatorEntry } from "../scripts/hana-toolchain.mjs";

const fixture = `
async function Sg() {
  const { validateAppPackage } = await Promise.resolve().then(() => J3);
  await validateAppPackage();
}
Sg().catch((e) => {
  console.error(e.message); process.exitCode = 1;
});
await Promise.resolve();
const J3 = { validateAppPackage: async () => {
  if (process.argv.includes("--invalid")) throw new Error("INVALID_APP");
  console.log("validated");
} };
`;
const run = (source, args = []) => spawnSync(process.execPath, ["--input-type=module", "--eval", source, ...args], { encoding: "utf8" });

test("Hana bundled CLI initialization reproduces the failure and validates after deferral", () => {
  const before = run(fixture);
  assert.equal(before.status, 1);
  assert.match(before.stderr, /Cannot access 'J3' before initialization/);
  const after = run(deferValidatorEntry(fixture));
  assert.equal(after.status, 0, after.stderr);
  assert.equal(after.stdout.trim(), "validated");
});

test("deferred Hana CLI still rejects invalid packages", () => {
  const result = run(deferValidatorEntry(fixture), ["--", "--invalid"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /INVALID_APP/);
});
