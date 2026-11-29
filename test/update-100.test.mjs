import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { checkRelease, compareVersions, releaseInfo } from "../app/src/core/releases.mjs";
import { downloadRelease, replaceInstallation, updateHost, verifyChecksum } from "../integrations/update.mjs";

const release = (version = "1.1.0") => ({ tag_name: `v${version}`, body: "更新说明", assets: [`command-lens-windows-${version}.zip`, `app-command-lens-${version}.zip`, "SHA256SUMS.txt"].map((name) => ({ name, browser_download_url: `https://github.com/TaugXn/CommandLens/releases/download/v${version}/${name}` })) });
const fixture = async (t) => { const root = await mkdtemp(path.join(tmpdir(), "commandlens update ")); t.after(() => rm(root, { recursive: true, force: true })); return root; };

test("release checks compare SemVer and reject incomplete, draft, and prerelease versions", async () => {
  assert.equal(compareVersions("1.10.0", "1.9.9"), 1);
  assert.equal(compareVersions("1.0.0-rc.10", "1.0.0-rc.2"), 1);
  assert.equal(compareVersions("1.0.0", "1.0.0-rc.2"), 1);
  assert.equal(releaseInfo(release("1.0.0")).available, false);
  assert.throws(() => releaseInfo({ ...release(), prerelease: true }), /正式/);
  assert.throws(() => releaseInfo({ ...release(), draft: true }), /正式/);
  assert.throws(() => releaseInfo({ ...release(), assets: [] }), /缺少/);
  for (const status of [403, 404, 429, 500]) await assert.rejects(checkRelease({ fetcher: async () => new Response("", { status }) }), /GitHub 检查失败/);
  let called;
  await checkRelease({ version: "1.1.0", fetcher: async (url) => { called = url; return Response.json(release()); } });
  assert.match(called, /tags\/v1.1.0$/);
});

test("downloads verify checksums before writing and report network/hash failures", async (t) => {
  const dir = await fixture(t), info = releaseInfo(release()), bytes = Buffer.from("zip fixture");
  const sums = `${createHash("sha256").update(bytes).digest("hex")}  ${info.windows.name}\n`;
  const fetcher = async (url) => new Response(url.endsWith("SHA256SUMS.txt") ? sums : bytes);
  const file = await downloadRelease(info, "codex", dir, fetcher);
  assert.deepEqual(await readFile(file), bytes);
  assert.throws(() => verifyChecksum(Buffer.from("tampered"), info.windows.name, sums), /校验失败/);
  await assert.rejects(downloadRelease(info, "codex", dir, async () => new Response("", { status: 403 })), /下载失败/);
  await assert.rejects(downloadRelease(info, "codex", dir, async (url) => new Response(url.endsWith("SHA256SUMS.txt") ? sums : "wrong")), /校验失败/);
});

test("program replacement rolls back after failure and preserves unrelated user files", async (t) => {
  const root = await fixture(t), stage = path.join(root, "new"), target = path.join(root, "installed");
  await mkdir(stage); await mkdir(target);
  await writeFile(path.join(stage, "release.json"), JSON.stringify({ version: "1.1.0", files: ["package.json", "new.mjs"] }));
  await writeFile(path.join(stage, "package.json"), "new"); await writeFile(path.join(stage, "new.mjs"), "new module");
  await writeFile(path.join(target, "package.json"), "old"); await writeFile(path.join(target, "rules.md"), "custom rules");
  await assert.rejects(replaceInstallation(stage, target, async () => { throw new Error("fixture file lock/config failure"); }), /程序文件已恢复/);
  assert.equal(await readFile(path.join(target, "package.json"), "utf8"), "old");
  await assert.rejects(readFile(path.join(target, "new.mjs")), { code: "ENOENT" });
  assert.equal((await replaceInstallation(stage, target)).status, "restart_required");
  assert.equal(await readFile(path.join(target, "rules.md"), "utf8"), "custom rules");
  assert.equal((await replaceInstallation(stage, target)).status, "restart_required");
});

test("user rule files survive processes and invalid reloads preserve the last valid translations", async (t) => {
  const dir = await fixture(t);
  const run = (action = "reload") => JSON.parse(execFileSync(process.execPath, [path.resolve("integrations/user-rules.mjs"), action], { env: { ...process.env, COMMANDLENS_DATA_DIR: dir }, encoding: "utf8" }));
  const first = run();
  assert.equal(first.ok, true);
  const original = await readFile(first.path, "utf8"), doc = JSON.parse(original.match(/```json\s*([\s\S]*?)```/)[1]);
  doc.customRules.push({ id: "user-check", shell: "any", command: "project-check", summary: "运行项目检查" });
  await writeFile(first.path, '```json\n' + JSON.stringify(doc) + '\n```');
  assert.equal(run().count, first.count + 1);
  await writeFile(first.path, "broken json");
  const code = `import {loadUserRules} from './integrations/user-rules.mjs'; console.log(JSON.stringify(await loadUserRules()));`;
  const fallback = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { env: { ...process.env, COMMANDLENS_DATA_DIR: dir }, encoding: "utf8" }));
  assert.equal(fallback.ok, false);
  assert.ok(fallback.rules.some((r) => r.summary === "运行项目检查"));
});

test("archive updates refresh host configuration, preserve user data, and recover configuration failures", async (t) => {
  const root = await fixture(t), container = path.join(root, "source"), name = "command-lens-windows-1.1.0", stage = path.join(container, name), target = path.join(root, "installed");
  await mkdir(path.join(stage, "integrations"), { recursive: true }); await mkdir(target);
  const files = ["package.json", "release.json", "integrations/install.mjs"];
  await writeFile(path.join(stage, "package.json"), JSON.stringify({ version: "1.1.0", type: "module" }));
  await writeFile(path.join(stage, "release.json"), JSON.stringify({ version: "1.1.0", files }));
  await writeFile(path.join(stage, "integrations/install.mjs"), `import fs from 'node:fs/promises'; import path from 'node:path';const file=path.join(process.env.CODEX_HOME,'hooks.json');await fs.writeFile(file,JSON.stringify({fixture:'new'}));if(process.env.COMMANDLENS_FAIL_INSTALL==='1')process.exit(1);`);
  const archive = path.join(root, `${name}.zip`);
  execFileSync("tar", ["-a", "-cf", archive, "-C", container, name]);
  const bytes = await readFile(archive), sums = `${createHash("sha256").update(bytes).digest("hex")}  ${name}.zip\n`;
  const fetcher = async (url) => url.includes("api.github.com") ? Response.json(release()) : new Response(url.endsWith("SHA256SUMS.txt") ? sums : bytes);
  const previous = { CODEX_HOME: process.env.CODEX_HOME, COMMANDLENS_DATA_DIR: process.env.COMMANDLENS_DATA_DIR, COMMANDLENS_FAIL_INSTALL: process.env.COMMANDLENS_FAIL_INSTALL };
  t.after(() => { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  process.env.CODEX_HOME = path.join(root, "codex"); process.env.COMMANDLENS_DATA_DIR = path.join(root, "data");
  await mkdir(process.env.CODEX_HOME);
  const config = path.join(process.env.CODEX_HOME, "hooks.json");
  const old = JSON.stringify({ keep: "user hook" });
  await writeFile(config, old); await writeFile(path.join(target, "package.json"), JSON.stringify({ version: "1.0.0" }));
  await writeFile(path.join(target, "rules.md"), "user dictionary");
  process.env.COMMANDLENS_FAIL_INSTALL = "1";
  await assert.rejects(updateHost("codex", { destination: target, fetcher }), /配置已恢复.*程序文件已恢复/);
  assert.equal(await readFile(config, "utf8"), old);
  assert.equal(JSON.parse(await readFile(path.join(target, "package.json"), "utf8")).version, "1.0.0");
  delete process.env.COMMANDLENS_FAIL_INSTALL;
  assert.equal((await updateHost("codex", { destination: target, fetcher })).status, "restart_required");
  assert.equal(await readFile(path.join(target, "rules.md"), "utf8"), "user dictionary");
  assert.equal((await updateHost("codex", { destination: target, fetcher })).status, "up_to_date");
});
