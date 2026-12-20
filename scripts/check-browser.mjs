import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const browser = process.env.COMMANDLENS_BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const job = fileURLToPath(new URL("./browser-job.ps1", import.meta.url));

export async function checkBrowser({ profile, size, budget, screenshot, url }) {
  await mkdir(profile);
  const windows = process.platform === "win32";
  const args = ["--headless=new", "--disable-gpu", "--in-process-gpu", "--use-angle=swiftshader",
    "--disable-extensions", "--disable-background-networking", "--no-first-run", "--no-default-browser-check",
    `--window-size=${size}`, `--virtual-time-budget=${budget}`, `--user-data-dir=${profile}`];
  // Keep Edge attached to the pipes used for --dump-dom on Windows.
  if (windows && /^msedge(?:\.exe)?$/i.test(path.basename(browser))) args.push("--edge-skip-compat-layer-relaunch");
  if (screenshot) args.push(`--screenshot=${screenshot}`);
  args.push("--dump-dom", url);
  const child = spawn(windows ? "powershell.exe" : browser, windows
    ? ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "RemoteSigned", "-File", job, browser, ...args]
    : args, { windowsHide: true, timeout: 20_000 });
  let output = "", errors = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
  child.stderr.setEncoding("utf8").on("data", (chunk) => { errors += chunk; });
  const [status, signal] = await once(child, "close");
  const qa = output.match(/<body\b[^>]*\sdata-qa="([^"]*)"/i)?.[1];
  const reason = child.killed ? "20 秒超时" : `exit ${signal ?? status}`;
  assert.ok(status === 0 && qa === "PASS",
    `${size} DOM 验证失败（${reason}）：${qa ?? "未收到页面验收标记"}\n${errors.slice(0, 600)}\n${errors.slice(600).slice(-600)}`);
  if (screenshot) assert.ok((await stat(screenshot)).size > 0, "截图为空");
}
