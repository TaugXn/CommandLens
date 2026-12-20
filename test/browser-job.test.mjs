import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

test("Windows browser job reaps a detached descendant after its launcher exits", { skip: process.platform !== "win32" }, async () => {
  const job = fileURLToPath(new URL("../scripts/browser-job.ps1", import.meta.url));
  // Model a launcher that reports success while a replacement process keeps running.
  const launcher = `
    const child = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(()=>{},15000)'],
      { detached: true, stdio: 'ignore' });
    process.kill(child.pid, 0);
    console.log(child.pid);
    child.unref();
  `;
  const helper = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "RemoteSigned",
    "-File", job, process.execPath, "-e", launcher], { windowsHide: true, timeout: 10000 });
  let output = "", errors = "";
  helper.stdout.on("data", chunk => { output += chunk; });
  helper.stderr.on("data", chunk => { errors += chunk; });
  const [status] = await once(helper, "close");
  assert.equal(status, 0, errors);
  assert.match(output.trim(), /^[1-9]\d*$/);
  const pid = Number(output);
  for (let i = 0; i < 20; i++) {
    try { process.kill(pid, 0); }
    catch (error) { assert.equal(error.code, "ESRCH"); return; }
    await delay(50);
  }
  assert.fail("测试启动器已退出，派生进程仍在运行");
});
