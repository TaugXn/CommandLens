import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { compareVersions, releaseInfo, requestBytes, verifyChecksum } from "../app/src/core/releases.mjs";
import { createUpdater, validAction } from "../app/src/core/updates.mjs";

const release = (version = "1.4.0") => ({
  tag_name: "v" + version, draft: false, prerelease: false, body: "改进面板".repeat(100),
  assets: ["command-lens-windows-" + version + ".zip", "app-command-lens-" + version + ".zip", "SHA256SUMS.txt"]
    .map(name => ({ name, browser_download_url: "https://github.com/TaugXn/CommandLens/releases/download/v" + version + "/" + name })),
});
async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "lens updates "));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
async function finish(run, result) {
  for (let n = 0; result.busy && n < 500; n++) { await delay(10); result = await run("status"); }
  assert.ok(!result.busy);
  return result;
}

test("stable tags, bounded notes, precise asset URLs and closed actions", () => {
  assert.equal(compareVersions("1.10.0", "1.9.9"), 1);
  for (const v of ["1.3.0", "1.2.0"]) assert.equal(releaseInfo(release(v), "1.3.0", "windows"), null);
  for (const patch of [{ draft: true }, { prerelease: true }, { tag_name: "v2.0.0-rc" }, { tag_name: "v1.03.0" }, { assets: [] },
    { assets: [...release().assets, release().assets[0]] }]) {
    assert.throws(() => releaseInfo({ ...release(), ...patch }, "1.3.0", "windows"));
  }
  const bad = release();
  bad.assets[0].browser_download_url += "?wrong";
  assert.throws(() => releaseInfo(bad, "1.3.0", "windows"));
  assert.ok(releaseInfo(release(), "1.3.0", "windows").notes.length <= 180);
  for (const input of [{ action: "install" }, { action: "check", path: "x" }, { action: "install", version: "../" }, { action: "shell" }])
    assert.equal(validAction(input), false);
});

test("bounded downloads stop at bad redirects, rate limits, checksum errors and interrupted bodies", async () => {
  const url = release().assets[0].browser_download_url;
  for (const status of [403, 404, 429, 500]) await assert.rejects(requestBytes(async () => new Response("", { status }), url, 8), /HTTP/);
  await assert.rejects(requestBytes(async () => Response.redirect("https://example.org/bad"), url, 8), /跳转/);
  await assert.rejects(requestBytes(async () => new Response("oversized"), url, 8), /大小/);
  await assert.rejects(requestBytes(async () => new Response(new ReadableStream({ start(c) { c.error(new Error("中断")); } })), url, 8));
  await assert.rejects(requestBytes(async (_, { signal }) => { await delay(100, null, { signal }); }, url, 8, 5), /超时/);
  const sum = createHash("sha256").update("test").digest("hex") + "  archive.zip\n";
  verifyChecksum(Buffer.from("test"), "archive.zip", sum);
  assert.throws(() => verifyChecksum(Buffer.from("bad"), "archive.zip", sum), /SHA-256/);
  assert.throws(() => verifyChecksum(Buffer.from("test"), "archive.zip", sum + sum));
});

test("independent panels share an automatic check, local snooze and manual retry, never install on check", async t => {
  const dir = await fixture(t);
  let date = new Date(2026, 11, 12, 23), calls = 0, offline = false;
  const panel = () => createUpdater({ dir, current: "1.3.0", kind: "windows", now: () => date, fetcher: async url => {
    assert.match(url, /releases\/latest$/);
    calls++;
    if (offline) throw new Error("offline");
    await delay(40);
    return Response.json(release());
  } });
  const a = panel(), b = panel();
  const results = await Promise.all([a("auto"), b("auto")]);
  for (const first of results) assert.equal((await finish(a, first)).version, "1.4.0");
  assert.equal(calls, 1);
  await a("later", "1.4.0");
  assert.ok(!(await panel()("auto")).version);
  assert.equal((await finish(b, await b("check"))).version, "1.4.0");
  assert.ok(!(await panel()("auto")).version);
  date = new Date(2026, 11, 13);
  assert.equal((await finish(a, await a("auto"))).version, "1.4.0");
  offline = true;
  date = new Date(2026, 11, 14);
  assert.equal((await finish(b, await b("auto"))).message, undefined);
  await panel()("auto");
  assert.equal(calls, 4);
  assert.match((await finish(b, await b("check"))).message, /重试/);
  assert.equal(calls, 5);
});

test("a stale click cannot install a different tag or choose an arbitrary target", async t => {
  const dir = await fixture(t);
  let calls = 0;
  const run = createUpdater({ dir, current: "1.3.0", kind: "windows", fetcher: async url => {
    calls++;
    return Response.json(release(url.endsWith("latest") ? "1.4.0" : "1.5.0"));
  } });
  await finish(run, await run("auto"));
  assert.match((await run("install", "1.5.0")).message, /检查/);
  const jobs = await Promise.all([run("install", "1.4.0"), run("install", "1.4.0")]);
  assert.match((await finish(run, jobs[0])).message, /发布版本已变化/);
  assert.equal(calls, 2);
});
