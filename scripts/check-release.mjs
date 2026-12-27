import { releaseInfo } from "../app/src/core/releases.mjs";
import { unpack, validateFiles } from "../app/src/core/archive.mjs";
import { hanaToolEnv } from "./hana-toolchain.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Script } from "node:vm";
import { dshClient, dshDictionary } from "./build-dsh.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { version: CURRENT_VERSION } = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const windowsOnly = process.argv.includes("--windows-only");
const report = { version: CURRENT_VERSION, checks: [], manual: "Codex、DSH、Hana 桌面验收和匿名 GitHub 安装需另外记录。Claude 使用隔离回归验收。" };
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", windowsHide: true, ...options });
  assert.equal(result.status, 0, result.error?.message ?? `${result.stderr}\n${result.stdout}`);
  return result.stdout;
}
async function check(label, fn) { await fn(); report.checks.push(label); console.log(`通过：${label}`); }
async function json(file) { return JSON.parse(await readFile(file, "utf8")); }
const notesFile = `RELEASE-${CURRENT_VERSION}.md`;
const downloads = `https://github.com/TaugXn/CommandLens/releases/download/v${CURRENT_VERSION}/`;
const assets = [`command-lens-windows-${CURRENT_VERSION}.zip`, `app-command-lens-${CURRENT_VERSION}.zip`, "SHA256SUMS.txt"];
const entryName = `app-command-lens-${CURRENT_VERSION}.entry.json`;
const blob = `https://github.com/TaugXn/CommandLens/blob/v${CURRENT_VERSION}/`;
async function checkDocs(base, hana = false) {
  const files = ["README.md"];
  if (!hana) files.push("integrations/dsh/README.md");
  if (base === root) files.push("CHANGELOG.md", notesFile, "docs/DEVELOPMENT.md", "docs/DICTIONARY.md", "SECURITY.md");
  for (const file of files) {
    const source = path.join(base, file);
    const markdown = await readFile(source, "utf8");
    assert.doesNotMatch(markdown, /migrate-rules|旧词典迁移|更新默认词典|保留自增规则|builtin-.*\.bak|备份词典|另存词典|词典.*请先备份/);
    if (file === "README.md") {
      for (const name of assets) assert.ok(markdown.includes("(" + downloads + name + ")"), name);
      assert.ok(markdown.replaceAll("\r\n", "\n").length <= 2440, "README 超过精简目标");
      assert.ok(markdown.includes("(" + blob + "docs/DICTIONARY.md)"));
    }
    for (const [, href] of markdown.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^https?:/.test(href) && !href.startsWith(blob)) continue;
      const [relative, anchor] = decodeURIComponent(href.replace(blob, "")).split("#");
      const target = relative ? path.resolve(href.startsWith(blob) ? root : path.dirname(source), relative) : source;
      const text = await readFile(target, "utf8");
      if (anchor) {
        const headings = [...text.matchAll(/^#+\s+(.+)$/gm)].map(m => m[1].trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replaceAll(" ", "-"));
        assert.ok(headings.includes(anchor), file + " " + href);
      }
    }
  }
  const builtin = await readFile(path.join(base, hana ? "rules/builtin.md" : "app/rules/builtin.md"), "utf8");
  assert.match(builtin.split("```json")[0], /程序更新时会覆盖这份默认词典。.*同 ID 的自定义规则会整条覆盖默认规则。/);
  if (!hana) assert.ok((await readFile(path.join(base, "integrations/panel/codex.js"), "utf8")).includes(`version: "${CURRENT_VERSION}"`));
}
const dir = await mkdtemp(path.join(tmpdir(), "commandlens-release-"));
try {
  await check("源码版本、标签和生成客户端一致", async () => {
    for (const file of ["package.json", "app/manifest.json", "integrations/dsh/package.json"]) assert.equal((await json(path.join(root, file))).version, CURRENT_VERSION);
    assert.match(await readFile(path.join(root, "integrations/codex-mcp.mjs"), "utf8"), new RegExp(`const version = "${CURRENT_VERSION.replaceAll(".", "\\.")}"`));
    const tag = process.env.RELEASE_TAG ?? (process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME : `v${CURRENT_VERSION}`);
    assert.equal(tag, `v${CURRENT_VERSION}`);
    assert.equal((await readFile(path.join(root, "integrations/dsh/client.js"), "utf8")).replaceAll("\r\n", "\n"), await dshClient());
    assert.equal((await readFile(path.join(root, "integrations/dsh/dictionary.mjs"), "utf8")).replaceAll("\r\n", "\n"), await dshDictionary());
  });
  const names = assets.slice(0, windowsOnly ? 1 : 2);
  await check("安装包完整性与 SHA-256", async () => {
    const sumsFile = path.join(root, "artifacts/SHA256SUMS.txt");
    const digests = [];
    for (const name of names) digests.push(`${createHash("sha256").update(await readFile(path.join(root, "artifacts", name))).digest("hex")}  ${name}`);
    if (process.argv.includes("--write-checksums")) await writeFile(sumsFile, digests.join("\n") + "\n");
    const sums = await readFile(sumsFile, "utf8");
    if (!windowsOnly) assert.equal(sums.trim().split(/\r?\n/).length, names.length, "校验文件含旧包或漏项");
    for (const name of names) {
      const zip = path.join(root, "artifacts", name);
      const bytes = await readFile(zip);
      const digest = createHash("sha256").update(bytes).digest("hex");
      assert.deepEqual(sums.trim().split(/\r?\n/).filter((line) => line.endsWith(`  ${name}`)), [`${digest}  ${name}`], `SHA-256 校验失败：${name}`);
      const hana = name.startsWith("app-");
      const kind = hana ? "hana" : "windows";
      const files = unpack(bytes, hana ? "" : name.slice(0, -4) + "/");
      validateFiles(files, kind, CURRENT_VERSION);
      for (const missing of files.keys()) {
        if (!/\.(?:js|mjs|css|html)$/.test(missing)) continue;
        const damaged = new Map(files);
        damaged.delete(missing);
        const metadata = JSON.parse(files.get("release.json"));
        metadata.files = metadata.files.filter(file => file !== missing);
        damaged.set("release.json", Buffer.from(JSON.stringify(metadata)));
        assert.throws(() => validateFiles(damaged, kind, CURRENT_VERSION), /文件清单/, missing);
      }
      const expected = await readFile(new URL(`./${kind}-files.txt`, import.meta.url), "utf8");
      assert.deepEqual([...files.keys()].sort(), expected.trim().split(/\r?\n/), name + " 文件清单发生变化");
      assert.deepEqual(files.get("LICENSE"), await readFile(path.join(root, "LICENSE")));
      assert.deepEqual(files.get("README.md"), await readFile(path.join(root, "README.md")));
      const baseline = hana ? 230456 : 320156;
      const unpacked = [...files.values()].reduce((total, file) => total + file.length, 0);
      console.log(`${name}：${files.size} 个文件，${bytes.length} 字节，解压后 ${unpacked} 字节`);
      if (bytes.length > baseline) console.warn(`请复核 ${name} 较 1.6.0 增长的 ${bytes.length - baseline} 字节`);
      if (hana) {
        const entry = await json(path.join(root, "artifacts", entryName));
        assert.equal(entry.kind, "app");
        assert.equal(entry.id, "command-lens");
        assert.equal(entry.publisher, "TaugXn");
        assert.equal(entry.version, CURRENT_VERSION);
        const manifest = JSON.parse(files.get("manifest.json"));
        assert.equal(entry.name, manifest.name);
        assert.equal(entry.compatibility.minAppVersion, manifest.minAppVersion);
        assert.deepEqual(entry.permissions.map(p => p.capability).sort(), [...manifest.capabilities].sort());
        assert.equal(entry.archive.url, "{{BASE_URL}}/" + name);
        assert.equal(entry.archive.format, "zip");
        assert.equal(entry.archive.size, bytes.length);
        assert.equal(entry.archive.sha256, digest);
        assert.match(entry.icon, /^data:image\/png;base64,/);
        assert.deepEqual(files.get("assets/icon.webp"), await readFile(path.join(root, "app/assets/icon.webp")));
        assert.deepEqual(files.get("sdk/LICENSE-APACHE-2.0.txt"), await readFile(path.join(root, "licenses/HANA-SDK-APACHE-2.0.txt")));
        for (const file of ["ui/assets/THIRD_PARTY_NOTICES.txt", "ui/assets/app-ui.js.LEGAL.txt"]) assert.ok(files.get(file).length, file);
      } else {
        assert.deepEqual(files.get("integrations/dsh/LICENSE"), files.get("LICENSE"));
      }
      const entries = run("tar", ["-tf", zip]).trim().split(/\r?\n/);
      assert.ok(entries.every((entry) => !entry.includes("\\") && !entry.split("/").includes("..") && !entry.startsWith("/") && !entry.includes(":")));
      const destination = path.join(dir, name, ...name.startsWith("app-") ? ["command-lens"] : []); await mkdir(destination, { recursive: true });
      run("tar", ["-xf", zip, "-C", destination]);
      await checkDocs(hana ? destination : path.join(destination, name.slice(0, -4)), hana);
    }
  });
  await check("Windows 包内版本、入口与 DSH 工厂可加载", async () => {
    const stage = path.join(dir, names[0], `command-lens-windows-${CURRENT_VERSION}`);
    assert.equal((await json(path.join(stage, "package.json"))).version, CURRENT_VERSION);
    const metadata = await json(path.join(stage, "release.json")); assert.equal(metadata.version, CURRENT_VERSION);
    for (const file of metadata.files) await readFile(path.join(stage, file));
    const mcp = run(process.execPath, [path.join(stage, "integrations/codex-mcp.mjs")], { input: '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n' });
    assert.equal(JSON.parse(mcp).result.serverInfo.version, CURRENT_VERSION);
    const client = await readFile(path.join(stage, "integrations/dsh/client.js"), "utf8");
    let plugin;
    new Script(client).runInNewContext({ window: { __ModuleLoader__: { load: ({ factory }) => { plugin = factory((name) => { assert.equal(name, "react"); return {}; }); } } } });
    assert.equal(typeof plugin.apply, "function");
    assert.ok(plugin.inject.includes("sessions"));
    const standaloneDsh = path.join(dir, "standalone-dsh");
    await cp(path.join(stage, "integrations/dsh"), standaloneDsh, { recursive: true });
    const { createDshRuleLoader } = await import(pathToFileURL(path.join(standaloneDsh, "rules.mjs")));
    const dshRules = await createDshRuleLoader(path.join(dir, "dsh-profile"))();
    assert.equal(dshRules.ok, true, dshRules.error);
    assert.equal(dshRules.customCount, 0);
    assert.ok(dshRules.rules.length > 200);
    const env = { ...process.env, COMMANDLENS_DATA_DIR: path.join(dir, "isolated-data") };
    const config = path.join(dir, "claude-settings.json");
    await writeFile(config, JSON.stringify({ unrelated: true, statusLine: { type: "command", command: "echo preserved" } }));
    for (const action of ["install", "install", "uninstall"]) run(process.execPath, [path.join(stage, "integrations/install.mjs"), action, "claude", config], { env });
    assert.deepEqual(await json(config), { unrelated: true, statusLine: { type: "command", command: "echo preserved" } });
  });
  if (!windowsOnly) await check("Hana 官方目录／归档校验与两包解释器一致", async () => {
    const server = process.env.HANA_SERVER_ROOT || process.env.HANA_ROOT;
    assert.ok(server, "缺少 HANA_SERVER_ROOT；Hana 官方验证未运行。");
    const validation = path.join(server, "scripts/validate-app.mjs");
    const archive = path.join(root, "artifacts", names[1]);
    run(process.env.NODE_EXE || process.execPath, [validation, "--archive", archive, "--json"], { env: hanaToolEnv(server) });
    const hanaDir = path.join(dir, names[1], "command-lens");
    run(process.env.NODE_EXE || process.execPath, [validation, "--dir", hanaDir, "--json"], { env: hanaToolEnv(server) });
    assert.equal((await json(path.join(hanaDir, "manifest.json"))).version, CURRENT_VERSION);
    for (const file of ["explain.mjs", "rule-files.mjs", "powershell.mjs", "bash.mjs", "script-input.mjs", "operations.mjs", "command-specific.mjs"]) {
      assert.deepEqual(await readFile(path.join(hanaDir, "src/core", file)), await readFile(path.join(root, "app/src/core", file)));
      assert.deepEqual(await readFile(path.join(hanaDir, "src/core", file)), await readFile(path.join(dir, names[0], `command-lens-windows-${CURRENT_VERSION}`, "app/src/core", file)));
    }
  });
  if (!windowsOnly) await check("Hana 后端隔离规则／事件回归", async () => {
    run(process.env.NODE_EXE || process.execPath, ["--permission", "--allow-fs-read=*", "--allow-fs-write=" + path.join(root, ".local"),
      path.join(root, "scripts/check-hana.mjs")], { cwd: root });
  });
  await check("仓库和安装包文档、下载目标、升级预览", async () => {
    await checkDocs(root);
    const tracked = new Set(run("git", ["ls-files", "--", "RELEASE-*.md"], { cwd: root }).trim().split(/\r?\n/));
    const releases = (await readdir(root)).filter(file => file === notesFile || tracked.has(file));
    assert.deepEqual(releases, [notesFile]);
    const body = await readFile(path.join(root, notesFile), "utf8");
    for (const name of [...assets, entryName]) assert.ok(body.includes(name), name);
    const preview = releaseInfo({ tag_name: "v" + CURRENT_VERSION, body,
      assets: assets.map(name => ({ name, browser_download_url: downloads + name })) }, "1.3.0", "hana");
    assert.match(preview.notes, /升级会替换默认词典，已有自定义词典保持原样。.*保留相同的 ID。/);
    assert.ok(preview.notes.includes("CommandLens " + CURRENT_VERSION));
  });
  report.ok = true;
} catch (error) { report.ok = false; report.error = error.message; process.exitCode = 1; console.error(error.message); }
finally {
  // This directory is allocated by mkdtemp under the system temporary directory.
  await rm(dir, { recursive: true, force: true });
  await mkdir(path.join(root, "artifacts"), { recursive: true });
  await writeFile(path.join(root, "artifacts/release-check.json"), JSON.stringify(report, null, 2) + "\n");
}
