// Offline regression against the actual ZIPs. No test tag or asset is published.
import assert from "node:assert/strict";
import { once } from "node:events";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, stat, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { unpack, validateFiles } from "../app/src/core/archive.mjs";
import { localDay } from "../app/src/core/updates.mjs";

const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const name = "command-lens-windows-" + version;
const tar = (...args) => execFileSync("tar", args, { windowsHide: true });
const read = file => readFile(file, "utf8");
const json = async file => JSON.parse(await read(file));
async function settle(run, action, target) {
  let reply = await run(action, target);
  for (let i = 0; reply.busy && i < 1000; i++) { await delay(20); reply = await run("status"); }
  assert.ok(!reply.busy);
  return reply;
}

for (const previous of ["1.3.0", "1.6.0", "2.0.0", "2.1.0"]) await verifyUpgrade(previous);

async function verifyUpgrade(previous) {
  const dir = await mkdtemp(path.join(tmpdir(), "透镜 lens upgrade "));
  const base = path.join(dir, "command-lens-windows-1.2.0");
  const env = { ...process.env, HOME:dir, USERPROFILE:dir, COMMANDLENS_DATA_DIR: path.join(dir, "data"), CODEX_HOME: path.join(dir, "codex"), CLAUDE_CONFIG_DIR: path.join(dir, "claude") };
  const run = (file, args, input) => execFileSync(process.execPath, [path.join(base, "integrations", file + ".mjs"), ...args],
    { encoding: "utf8", env, input, windowsHide: true, timeout: 15000, stdio:"pipe" });
  const mcp = (method, params = {}) => JSON.parse(run("codex-mcp", [], JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) + "\n")).result;
  const active = () => mcp("initialize").serverInfo.version;
  const capture = id => run("hooks/capture", ["codex"], JSON.stringify({ session_id: "fixture", tool_use_id: id, hook_event_name: "PreToolUse",
    tool_name: "exec_command", tool_input: { command: "git status", shell: "bash" } }));
  const records = () => mcp("tools/call", {name: "read_panel", arguments: { sessionId: "fixture" }})._meta.records;
  const state = path.join(base, ".commandlens");
  const settings = [path.join(dir, "codex/hooks.json"), path.join(dir, "claude/settings.json")];
  try {
    tar("-xf", "artifacts/command-lens-windows-1.2.0.zip", "-C", dir);
    assert.equal(active(), "1.2.0");
    for (const host of ["codex", "claude"]) run("install", ["install", host]);
    capture("first");
    assert.equal(records().length, 1);
    const rules = path.join(dir, "data/rules");
    await writeFile(path.join(rules, "builtin.md"), '个人笔记\n```json\n{"version":1,"rules":[]}\n```\n');
    await writeFile(path.join(rules, "custom.md"), '自定义\n```json\n{"version":1,"rules":[{"id":"git-status","shell":"any","command":"git","subcommand":"status","summary":"个人说明"}]}\n```\n');
    await writeFile(path.join(rules, "builtin-saved.bak"), "保留备份");
    await rename(base, base + ".backup");
    tar("-xf", `artifacts/command-lens-windows-${previous}.zip`, "-C", dir);
    await rename(path.join(dir, "command-lens-windows-" + previous), base);
    for (const host of ["codex", "claude"]) run("install", ["install", host]);
    assert.equal(active(), previous);
    assert.equal(records()[0].summary, "个人说明");
    const snapshot = () => Promise.all([...settings, ...settings.map(file => file + ".commandlens.json"),
      ...["builtin.md", "custom.md", "rules-state.json", "builtin-saved.bak"].map(file => path.join(rules, file))].map(read));
    const before = await snapshot();
    console.log(`通过 1.2.0 → ${previous} 原路径手动安装，旧记录与自定义说明保留`);

    const customTime = (await stat(path.join(rules, "custom.md"))).mtimeMs;
    const zip = path.join("artifacts", name + ".zip");
    const bytes = await readFile(zip);
    const archive = unpack(bytes, name + "/");
    validateFiles(archive, "windows", version);
    const missing = new Map(archive);
    missing.delete("app/ui/assets/explanation.mjs");
    missing.set("release.json",Buffer.from(JSON.stringify({version,files:[...missing.keys()]})));
    assert.throws(()=>validateFiles(missing,"windows",version),/清单/);
    const files = JSON.parse(archive.get("release.json")).files;
    assert.throws(() => validateFiles(archive, "windows", "1.9.0"));
    const central = bytes.readUInt32LE(bytes.length - 6);
    const link = Buffer.from(bytes);
    link.writeUInt32LE(0xa1ff0000, central + 38);
    assert.throws(() => unpack(link, name + "/"), /链接/);
    const escaped = Buffer.from(bytes);
    for (const offset of [30, central + 46]) escaped.write("../", offset + name.length + 1);
    assert.throws(() => unpack(escaped, name + "/"), /路径/);
    const duplicate = new Map(archive);
    duplicate.set("release.json", Buffer.from(JSON.stringify({ version, files: [...files, files[0]] })));
    assert.throws(() => validateFiles(duplicate, "windows", version), /清单/);
    const wrong = new Map(archive);
    wrong.set("integrations/dsh/package.json", Buffer.from(JSON.stringify({ version, name: "other" })));
    assert.throws(() => validateFiles(wrong, "dsh", version), /插件 ID/);
    const sums = createHash("sha256").update(bytes).digest("hex") + "  " + name + ".zip\n";
    let downloads = 0;
    const calls = [];
    globalThis.fetch = async url => {
      calls.push(url);
      if (url.endsWith(".zip")) { downloads++; return new Response(bytes); }
      if (url.endsWith("SHA256SUMS.txt")) return new Response(sums);
      assert.ok(url.endsWith("/latest") || url.endsWith("/tags/v" + version));
      return Response.json({ tag_name: "v" + version, assets: [name + ".zip", "SHA256SUMS.txt"].map(file => ({
        name: file, browser_download_url: "https://github.com/TaugXn/CommandLens/releases/download/v" + version + "/" + file,
      })) });
    };
    Object.assign(process.env, env);
    const { windowsUpdater } = await import(pathToFileURL(path.join(base, "integrations/update.mjs")));
    const codex = windowsUpdater("codex"), claude = windowsUpdater("claude");
    assert.equal((await settle(codex, "auto")).version, version);
    assert.equal((await settle(claude, "auto")).version, version);
    assert.equal(calls.length, 1);
    assert.match(run("hooks/statusline", [], '{"session_id":"test"}'), new RegExp(RegExp.escape(version)));
    await codex("later", version);
    assert.doesNotMatch(run("hooks/statusline", [], '{"session_id":"test"}'), new RegExp(RegExp.escape(version)));
    assert.equal((await settle(claude, "check")).version, version);

    const pointer = path.join(state, "active.json");
    // Let readers see the old selection, but refuse replacement on Windows.
    await writeFile(pointer, JSON.stringify({slot:"program-absent",version}));
    const locked = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      '$f=[IO.File]::Open($env:TEST_POINTER,"Open","Read","Read"); Write-Output ready; [Console]::ReadLine(); $f.Dispose()'],
      { env: { ...env, TEST_POINTER: pointer }, windowsHide: true, timeout: 15000 });
    await once(locked.stdout, "data");
    const failed = await settle(codex, "install", version);
    locked.stdin.end("\n");
    await once(locked, "exit");
    assert.match(failed.message, /旧版保留/);
    await rm(pointer);
    assert.equal(active(), previous);
    assert.deepEqual(await snapshot(), before);
    await mkdir(path.join(state, "busy"));
    await writeFile(path.join(state, "busy", "2000000000"), "");
    const interrupted = await json(path.join(state, "state.json"));
    await writeFile(path.join(state, "state.json"), JSON.stringify({ ...interrupted, progress: "正在安装…" }));
    assert.match((await codex("auto")).message, /中断/);
    assert.equal(active(), previous);
    assert.equal((await settle(codex, "check")).version, version);
    const count = downloads;
    const results = await Promise.all([settle(codex, "install", version), settle(claude, "install", version)]);
    for (const result of results) assert.match(result.message, /重新连接 MCP.*Claude/);
    assert.equal(downloads - count, 1);
    assert.deepEqual(await snapshot(), before);
    assert.match((await codex("auto")).message, /重新连接 MCP/);
    assert.equal(active(), version);
    assert.match(mcp("tools/call", { name: "check_update", arguments: {action:"auto"} })._meta.message, new RegExp("已更新至 v" + RegExp.escape(version)));
    capture("second");
    assert.equal(records().length, 2);
    assert.ok(records().every(record => record.summary === "个人说明"));
    const after = await snapshot();
    assert.deepEqual(after.slice(0, 4), before.slice(0, 4));
    assert.match(after[4], /程序更新时会覆盖这份默认词典/);
    assert.doesNotMatch(after[4], /个人笔记/);
    assert.equal(after[5], before[5]);
    assert.equal((await stat(path.join(rules, "custom.md"))).mtimeMs, customTime);
    assert.equal(after[7], before[7]);
    assert.equal(await read(path.join(rules, "builtin.version")), version);
    assert.deepEqual((await readdir(rules)).filter(file => file.endsWith(".bak")), ["builtin-saved.bak"]);
    console.log(`通过 ${previous} → ${version}，共享安装、重连、采集、词典与配置保留`);
    const selected = await json(pointer);
    const config = path.join(dir, ".gemini/config/mcp_config.json");
    run("install", ["install", "antigravity"]);
    run("install", ["install", "antigravity"]);
    const ag = (await json(config)).mcpServers["command-lens"];
    assert.deepEqual(ag.args, [path.join(base, "integrations/codex-mcp.mjs"), "--antigravity"]);
    const resource = JSON.stringify({jsonrpc:"2.0", id:1, method:"resources/read", params:{uri:"ui://command-lens/antigravity"}});
    assert.match(JSON.parse(run("codex-mcp", ["--antigravity"], resource+"\n")).result.contents[0].text, /id="session"/);
    run("install", ["uninstall", "antigravity"]);
    assert.deepEqual(await json(config), {});
    const program = path.join(state, selected.slot, "integrations");
    const entry = path.join(program, "codex-mcp.main.mjs");
    await rename(entry, entry + ".unavailable");
    assert.equal(active(), previous);
    await rename(entry + ".unavailable", entry);
    const dependency = path.join(program, "records.mjs");
    await rename(dependency, dependency + ".unavailable");
    assert.throws(active, /records.mjs/);
    await rename(dependency + ".unavailable", dependency);
    assert.equal(active(), version);
    console.log("通过 Antigravity 全局配置、资源和卸载，确认间接依赖损坏须恢复文件");
    // Run the upgraded status line in its slot against the shared cache, with child processes disabled.
    const last = new Date();
    last.setDate(last.getDate() - 6);
    const cached = { day: localDay(last), offer: { version: "99.0.0" } };
    const notice = () => execFileSync(process.execPath, ["--permission", "--allow-fs-read=*",
      "--allow-fs-write=" + env.COMMANDLENS_DATA_DIR, path.join(base, "integrations/hooks/statusline.mjs")],
      { encoding: "utf8", env, input: '{"session_id":"test"}', windowsHide: true, timeout: 15000 });
    await writeFile(path.join(state, "state.json"), JSON.stringify(cached));
    assert.match(notice(), /v99\.0\.0 可用/);
    cached.later = localDay(new Date()) + "/99.0.0";
    await writeFile(path.join(state, "state.json"), JSON.stringify(cached));
    assert.doesNotMatch(notice(), /v99\.0\.0/);
    await rename(path.join(state, selected.slot), path.join(state, "unavailable"));
    assert.equal(active(), previous);
    console.log("通过切换失败、失效任务锁和新版目录缺失后的旧版启动");
    if (previous !== "1.3.0") return;
    await rename(base, base + ".previous");
    await rename(base + ".backup", base);
    env.COMMANDLENS_DATA_DIR = path.join(dir, "direct");
    capture("direct");
    assert.equal(records().length, 1);
    const direct = path.join(env.COMMANDLENS_DATA_DIR, "rules");
    await writeFile(path.join(direct, "custom.md"), before[5]);
    await rename(base, base + ".old");
    tar("-xf", zip, "-C", dir);
    await rename(path.join(dir, name), base);
    for (const host of ["codex", "claude"]) run("install", ["install", host]);
    assert.equal(active(), version);
    assert.equal(records()[0].summary, "个人说明");
    assert.equal(await read(path.join(direct, "custom.md")), before[5]);
    assert.equal(await read(path.join(direct, "builtin.version")), version);
    console.log("通过 1.2.0 直接手动安装当前版");
  } finally { await rm(dir, { recursive: true, force: true, maxRetries: 3 }); }
}
