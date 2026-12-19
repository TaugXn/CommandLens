import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { compareVersions, releaseInfo, requestBytes, verifyChecksum } from "../app/src/core/releases.mjs";
import { autoCheckDue, createUpdater, validAction } from "../app/src/core/updates.mjs";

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
  assert.ok(releaseInfo(release(), "1.3.0", "windows").notes.length <= 4096);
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
  await assert.rejects(requestBytes(() => new Promise(() => {}), url, 8, 10), /超时/);
  const sum = createHash("sha256").update("test").digest("hex") + "  archive.zip\n";
  verifyChecksum(Buffer.from("test"), "archive.zip", sum);
  assert.throws(() => verifyChecksum(Buffer.from("bad"), "archive.zip", sum), /SHA-256/);
  assert.throws(() => verifyChecksum(Buffer.from("test"), "archive.zip", sum + sum));
});

test("automatic checks reuse local dates across months and recover from an invalid or future date", () => {
  const now = new Date(2028, 2, 1);
  for (const last of [undefined, "invalid", "2028-2-30", "2028-3-2", "2028-2-23"])
    assert.equal(autoCheckDue(last, now), true, last);
  for (const last of ["2028-2-24", "2028-2-29", "2028-3-1"])
    assert.equal(autoCheckDue(last, now), false, last);
});

test("independent panels share a weekly check, local snooze and manual retry, never install on check", async t => {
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
  assert.equal(calls, 2, "snooze ends the next day without another download");
  date = new Date(2026, 11, 18, 23, 59);
  assert.equal((await panel()("auto")).version, "1.4.0");
  assert.equal(calls, 2);
  offline = true;
  date = new Date(2026, 11, 19);
  assert.equal((await finish(b, await b("auto"))).message, undefined);
  assert.equal(calls, 3);
  date = new Date(2026, 11, 25);
  assert.deepEqual(await panel()("auto"), {});
  assert.equal(calls, 3);
  assert.match((await finish(b, await b("check"))).message, /重试/);
  assert.equal(calls, 4);
  offline = false;
  date = new Date(2026, 11, 26);
  assert.deepEqual(await panel()("auto"), {});
  date = new Date(2027, 0, 1);
  const renewed = await Promise.all([a("auto"), b("auto")]);
  for (const first of renewed) assert.equal((await finish(a, first)).version, "1.4.0");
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

test("manual check during automatic check is coalesced", async t => {
  const { updateController } = await import("../app/ui/assets/updates.mjs");
  globalThis.document = { addEventListener() {}, removeEventListener() {} };
  t.after(() => { delete globalThis.document; });
  const calls = [], views = [];
  let finish;
  const controller = updateController(({ action }) => {
    calls.push(action);
    return action === "auto" ? new Promise(resolve => { finish = resolve; }) : { type: "latest", current: "1.4.0" };
  }, view => views.push(view));
  controller.run("check");
  controller.run("check");
  finish({});
  await new Promise(resolve => setImmediate(resolve));
  controller.stop();
  assert.deepEqual(calls, ["auto", "check"]);
  assert.equal(views[0].busy, true);
  assert.equal(views.at(-1).type, "latest");
});

test("Hana only reports latest after a confirmed same or older stable release", async t => {
  const dir = await fixture(t);
  let remote = "1.4.0";
  const run = createUpdater({ dir, current: "1.4.0", kind: "hana", fetcher: async () =>
    remote ? Response.json(release(remote)) : new Response("", { status: 429 }) });
  assert.deepEqual(await run("status"), {});
  assert.deepEqual(await finish(run, await run("auto")), {});
  for (remote of ["1.4.0", "1.3.0"]) {
    assert.deepEqual(await finish(run, await run("check")), {
      type: "latest", current: "1.4.0", message: "当前已是最新正式版 v1.4.0。",
    });
  }
  remote = null;
  assert.match((await finish(run, await run("check"))).message, /429/);
  remote = "1.5.0";
  assert.equal((await finish(run, await run("check"))).version, remote);
});

test("manual check retries an empty status from another window without treating installation as latest", async t => {
  const { updateController } = await import("../app/ui/assets/updates.mjs");
  globalThis.document = { addEventListener() {}, removeEventListener() {} };
  t.after(() => { delete globalThis.document; });
  const calls = [], views = [];
  const responses = [{}, { busy: true }, {}, { type: "latest", current: "1.4.0" },
    { busy: true }, { path: "package.zip", message: "待导入" }];
  const controller = updateController(({ action }) => {
    calls.push(action);
    return responses.shift();
  }, view => views.push(view));
  await delay(0);
  await controller.run("check");
  assert.deepEqual(calls, ["auto", "check", "status", "check"]);
  assert.equal(views.at(-1).type, "latest");
  await controller.run("check");
  controller.stop();
  assert.deepEqual(views.at(-1), { path: "package.zip", message: "待导入" });
});

test("Hana check persists a final result under the AppHost Node permission model", async t => {
  const dir = await fixture(t);
  const code = `
    import { createUpdater } from "./app/src/core/updates.mjs";
    import { setTimeout as wait } from "node:timers/promises";
    const run = createUpdater({ dir: process.argv[1], current: "1.4.0", kind: "hana",
      fetcher: async () => Response.json({tag_name: "v1.4.0"}) });
    let result = await run("check");
    for (let n = 0; result.busy && n < 100; n++) { await wait(10); result = await run("status"); }
    console.log(JSON.stringify(result));
  `;
  const output = execFileSync(process.execPath, ["--permission", "--allow-fs-read=*", "--allow-fs-write=" + dir,
    "--input-type=module", "-e", code, dir], { encoding: "utf8" });
  assert.equal(JSON.parse(output).type, "latest", output);
});

test("busy, hanging and empty check responses stop, expire and allow another manual check", async t => {
  const { updateController } = await import("../app/ui/assets/updates.mjs");
  globalThis.document = { addEventListener() {}, removeEventListener() {} };
  t.after(() => { delete globalThis.document; });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const views = [], calls = [];
  let mode = "empty";
  const controller = updateController(({ action }) => {
    calls.push(action);
    if (action === "auto") return {};
    if (mode === "hang") return new Promise(() => {});
    if (mode === "package") return { path: "verified.zip", message: "待导入" };
    if (mode === "empty" && action === "status") return {};
    return { busy: true, message: "正在检查更新…" };
  }, view => views.push(view));
  const tick = async ms => {
    t.mock.timers.tick(ms);
    await new Promise(resolve => setImmediate(resolve));
  };
  await tick(0);
  const empty = controller.run("check");
  await tick(0);
  await tick(350);
  await tick(350);
  await empty;
  assert.deepEqual(calls, ["auto", "check", "status", "check", "status"]);
  assert.match(views.at(-1).message, /未收到/);
  for (mode of ["busy", "hang"]) {
    const pending = controller.run("check");
    await tick(0);
    await tick(350);
    await tick(2649);
    assert.ok(views.at(-1).busy);
    await tick(1);
    assert.deepEqual(views.at(-1), {});
    await tick(12000);
    await pending;
    assert.match(views.at(-1).message, /超时/);
    await tick(3000);
    assert.deepEqual(views.at(-1), {});
  }
  mode = "package";
  await controller.run("check");
  await tick(2999);
  assert.equal(views.at(-1).path, "verified.zip");
  await tick(1);
  assert.deepEqual(views.at(-1), {});
  controller.stop();
});

test("发布说明保留段落、列表和字面标签", () => {
  for (const kind of ["windows","hana"]) for (const nl of ["\n","\r\n"]) {
    const data = release();
    data.body = ["提醒\u0001","","## 版本","- <b>第一条</b>","* 第二条\u202e"].join(nl);
    assert.equal(releaseInfo(data,"1.3.0",kind).notes,"提醒\n\n版本\n• <b>第一条</b>\n• 第二条");
  }
});

test("新版卡片跨天、重复检查、失败、超时及稍后重试", async t => {
  const {updateController} = await import("../app/ui/assets/updates.mjs");
  let visible;
  globalThis.document = {addEventListener(_,fn){ visible = fn; },removeEventListener(){}};
  t.mock.timers.enable({apis:["Date","setTimeout"]});
  const flush = ()=>new Promise(resolve=>setImmediate(resolve));
  const offer = {current:"1.5.0",version:"1.6.0"};
  const responses = [{},offer,offer,{},new Error("失败"),new Promise(()=>{}),{}, {message:"保存失败"},{},offer,offer,{}];
  const views = [], calls = [];
  const controller = updateController(async input=>{
    calls.push(input.action);
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return {...await next};
  },v=>views.push(v),true);
  t.after(()=>{controller.stop(); delete globalThis.document;});
  await flush();
  await controller.run("check");
  assert.ok(views.at(-2).busy);
  const card = views.at(-1);
  assert.match(card.message,/。\n\n发布者未提供更新说明/);
  t.mock.timers.tick(30000);
  for (let i=0;i<3;i++) await controller.run("check");
  assert.equal(views.at(-1),card);
  const hang = controller.run("auto");
  t.mock.timers.tick(15001);
  await hang;
  t.mock.timers.tick(86400000);
  visible();
  await flush();
  assert.equal(calls.at(-1),"auto");
  assert.equal(views.at(-1),card);
  await controller.run("later",offer.version);
  assert.equal(views.at(-1).error,"保存失败");
  assert.equal(views.at(-1).version,offer.version);
  await controller.run("later",offer.version);
  assert.deepEqual(views.at(-1),{});
  await controller.run("check");
  assert.equal(views.at(-1).version,offer.version);
  controller.dismiss();
  assert.deepEqual(views.at(-1),{});
  await controller.run("check");
  await Promise.all([controller.run("install",offer.version),controller.run("install",offer.version)]);
  assert.equal(calls.filter(c=>c==="install").length,1);
});
