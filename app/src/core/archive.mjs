import { compareVersions } from "./releases.mjs";
import { crc32, inflateRawSync } from "node:zlib";

// Both publishers emit small, flat lists of regular files. Never ask an external
// extractor to reinterpret an entry name, symlink or extra field as a path.
export function unpack(zip, prefix = "") {
  const invalid = () => { throw new Error("ZIP 结构、文件路径或链接异常。"); };
  const end = zip.length - 22;
  if (end < 0 || zip.readUInt32LE(end) !== 0x06054b50 || zip.readUInt32LE(end + 4) || zip.readUInt16LE(end + 20)) invalid();
  const count = zip.readUInt16LE(end + 10), central = zip.readUInt32LE(end + 16);
  if (!count || count > 512 || zip.readUInt16LE(end + 8) !== count || central + zip.readUInt32LE(end + 12) !== end) invalid();
  // Reject alternate filenames, link targets and ZIP64 overrides. Our builders
  // use only Unix owner and timestamp metadata.
  function checkExtra(start, length) {
    const end = start + length;
    while (start < end) {
      if (start + 4 > end || ![0x7875, 0x5455].includes(zip.readUInt16LE(start))) invalid();
      start += 4 + zip.readUInt16LE(start + 2);
    }
    if (start !== end) invalid();
  }
  const files = new Map(), seen = new Set();
  let cursor = central, total = 0;
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(cursor) !== 0x02014b50) invalid();
    const flags = zip.readUInt16LE(cursor + 8), method = zip.readUInt16LE(cursor + 10);
    const packed = zip.readUInt32LE(cursor + 20), size = zip.readUInt32LE(cursor + 24);
    const length = zip.readUInt16LE(cursor + 28), local = zip.readUInt32LE(cursor + 42);
    const attrs = zip.readUInt32LE(cursor + 38), type = attrs >>> 28;
    total += size;
    if ((flags & ~0x808) || ![0, 8].includes(method) || (type && type !== 8) || (attrs & 0x410)
      || size > 8 * 1024 ** 2 || total > 32 * 1024 ** 2 || !length || length > 220) invalid();
    const raw = zip.subarray(cursor + 46, cursor + 46 + length);
    const name = raw.toString("latin1");
    const file = name.slice(prefix.length);
    if (!name.startsWith(prefix) || seen.has(file.toLowerCase()) || file.split("/").some(part =>
      !/^[a-z0-9_-][a-z0-9_.-]*$/i.test(part) || part.endsWith(".") || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part))) invalid();
    seen.add(file.toLowerCase());
    if (zip.readUInt32LE(local) !== 0x04034b50 || zip.readUInt16LE(local + 6) !== flags
      || zip.readUInt16LE(local + 8) !== method || zip.readUInt16LE(local + 26) !== length
      || !raw.equals(zip.subarray(local + 30, local + 30 + length))) invalid();
    checkExtra(cursor + 46 + length, zip.readUInt16LE(cursor + 30));
    checkExtra(local + 30 + length, zip.readUInt16LE(local + 28));
    const start = local + 30 + length + zip.readUInt16LE(local + 28);
    if (start + packed > central) invalid();
    const bytes = zip.subarray(start, start + packed);
    const content = method === 8 ? inflateRawSync(bytes, { maxOutputLength: size || 1 }) : bytes;
    if (content.length !== size || crc32(content) !== zip.readUInt32LE(cursor + 16)) invalid();
    files.set(file, content);
    cursor += 46 + length + zip.readUInt16LE(cursor + 30) + zip.readUInt16LE(cursor + 32);
  }
  if (cursor !== end) invalid();
  return files;
}

export const launchers = ["install", "panel", "codex-mcp", "hooks/capture", "hooks/statusline"];
const dshEntries = ["package.json", "index.mjs", "client.js", "rules.mjs", "rules-service.mjs", "dictionary.mjs",
  "cordis.patch.yml", "update.mjs", "updates.mjs", "archive.mjs", "releases.mjs"];

export function validateFiles(files, kind, version) {
  const hana = kind === "hana";
  const required = hana ? ["index.js", "manifest.json", "ui/panel.html", "ui/assets/panel.js", "rules/builtin.md", "sdk/app-contract/server-client.js"]
    : ["package.json", "integrations/boot.mjs", "app/rules/builtin.md", "integrations/update.mjs",
      "integrations/panel-service.mjs", "integrations/hooks/store.mjs", "integrations/hooks/events.mjs",
      ...["panel.html", "panel.js", "panel.css", "codex.html", "codex.js", "rule-controls.mjs", "command-box.mjs", "record-list.mjs"]
        .map(file => "integrations/panel/" + file),
      ...launchers.flatMap(entry => ["integrations/" + entry + ".mjs", "integrations/" + entry + ".main.mjs"]),
      ...dshEntries.map(entry => "integrations/dsh/" + entry)];
  if (compareVersions(version, "2.2.0") >= 0) {
    if (hana) required.push("src/adapters/hana.mjs", "ui/assets/sdk.js", "ui/assets/panel.css", "ui/assets/app-ui.css",
      ...["bus-requests", "model-stream", "rpc-error", "sdk-error"].map(name => "sdk/app-contract/" + name + ".js"));
    else required.push("integrations/hooks/antigravity.mjs", "integrations/hooks/codex-transcript.mjs",
      "integrations/records.mjs", "integrations/rule-actions.mjs");
    for (const name of ["bash", "command-specific", "file-ops", "lifecycle", "operations", "powershell", "script-input"])
      required.push((hana ? "" : "app/") + "src/core/" + name + ".mjs");
  }
  const base = hana ? "" : "app/";
  for (const file of ["ui/assets/explanation.mjs", "ui/assets/updates.mjs", "ui/assets/polling.mjs", "src/core/explain.mjs", "src/core/rule-files.mjs",
    "src/core/releases.mjs", "src/core/updates.mjs", "src/core/archive.mjs"]) required.push(base + file);
  const json = name => JSON.parse(files.get(name));
  const metadata = json("release.json");
  if (metadata.version !== version || !Array.isArray(metadata.files) || new Set(metadata.files).size !== files.size ||
      metadata.files.length !== files.size || metadata.files.some(file => !files.has(file)) || required.some(file => !files.get(file)?.length))
    throw new Error("包内版本、入口或文件清单不符。");
  if (hana) {
    const app = json("manifest.json");
    if (app.id !== "command-lens" || app.version !== version || app.entry !== "index.js" || app.manifestVersion !== 2)
      throw new Error("Hana 应用 ID 或版本不符。");
  } else {
    for (const name of ["package.json", "integrations/dsh/package.json"]) {
      const pkg = json(name);
      if (pkg.version !== version || pkg.name !== "command-lens-dsh" || pkg.scripts && name.startsWith("integrations/"))
        throw new Error("插件 ID 或版本不符。");
    }
    const plugin = json("integrations/dsh/package.json");
    if (plugin.exports?.["."] !== "./index.mjs" || plugin.exports?.["./client"] !== "./client.js"
      || plugin.dsh?.bundle?.patch !== "./cordis.patch.yml" || plugin.dependencies || plugin.optionalDependencies ||
      !/^\s*- insert:\s+- id: command-lens\s+name: command-lens-dsh\s*$/.test(files.get("integrations/dsh/cordis.patch.yml")))
      throw new Error("DSH 插件入口不符。");
  }
}
