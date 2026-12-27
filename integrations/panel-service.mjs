import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout } from "node:timers/promises";

export async function readPanelConfig(file) {
  const { port, token } = JSON.parse(await readFile(file, "utf8"));
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^[a-f0-9]{48}$/.test(token)) {
    throw new Error("Codex 面板的本地地址配置无效。");
  }
  return { port, token };
}

export function panelAddress({ port, token }) {
  return `http://127.0.0.1:${port}/${token}/`;
}

async function ensurePanelConfig(file) {
  try {
    return await readPanelConfig(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const probe = createServer();
  const port = await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close((error) => error ? reject(error) : resolve(port));
    });
  });
  const config = { port, token: randomBytes(24).toString("hex") };
  await mkdir(path.dirname(file), { recursive: true });
  try {
    await writeFile(file, JSON.stringify(config), { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    return readPanelConfig(file);
  }
  return config;
}

function controlTask(action, configFile) {
  const literal = (value) => `'${value.replaceAll("'", "''")}'`;
  const panel = path.resolve(process.argv[1]);
  const command = `& ${literal(process.execPath)} ${literal(panel)} codex --serve ${literal(configFile)}\nexit $LASTEXITCODE`;
  const encoded = Buffer.from(command, "utf16le").toString("base64");
  const script = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$user = [Security.Principal.WindowsIdentity]::GetCurrent()
$name = 'CommandLens Codex Panel - ' + $user.User.Value
$task = Get-ScheduledTask -TaskName $name -TaskPath '\\' -ErrorAction SilentlyContinue
if ($task -and $task.State -eq 'Running') { Stop-ScheduledTask -InputObject $task }
if ($env:COMMANDLENS_PANEL_ACTION -eq 'install') {
  $arguments = '-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ' + $env:COMMANDLENS_PANEL_COMMAND
  $action = New-ScheduledTaskAction -Execute (Join-Path $PSHOME 'powershell.exe') -Argument $arguments
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user.Name
  $principal = New-ScheduledTaskPrincipal -UserId $user.Name -LogonType Interactive -RunLevel Limited
  $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
  Start-ScheduledTask -TaskName $name
} elseif ($task) {
  Unregister-ScheduledTask -InputObject $task -Confirm:$false
}
`;
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], {
    env: { ...process.env, COMMANDLENS_PANEL_ACTION: action, COMMANDLENS_PANEL_COMMAND: encoded },
    windowsHide: true, timeout: 15_000,
    stdio: ["ignore", "ignore", "inherit"],
  });
}

async function stopPanelService(configFile) {
  const config = await readPanelConfig(configFile).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!config) return;
  await fetch(`${panelAddress(config)}shutdown`, {
    method: "POST", headers: { Authorization: `Bearer ${config.token}` },
    signal: AbortSignal.timeout(1_000), redirect: "error",
  }).catch(() => {});
}

export async function installPanelService(configFile) {
  if (process.platform !== "win32") throw new Error("Codex 面板的登录自启动仅支持 Windows。");
  const config = await ensurePanelConfig(configFile);
  const address = panelAddress(config);
  if ((await fetch(`${address}health`, { signal: AbortSignal.timeout(300), redirect: "error" }).catch(() => null))?.status === 204) {
    return address;
  }
  try { controlTask("install", configFile); }
  catch (error) {
    if (error.code !== "ETIMEDOUT") throw error;
    const health = await fetch(address+"health",{signal:AbortSignal.timeout(1000),redirect:"error"}).catch(()=>null);
    if (health?.status === 204) return address;
    throw new Error("登录任务操作超时，面板未就绪，请检查任务状态后重试。");
  }
  for (let attempt = 0; attempt < 30; attempt++) {
    const result = await fetch(`${address}health`, { signal: AbortSignal.timeout(300), redirect: "error" }).catch(() => null);
    if (result?.status === 204) return address;
    await setTimeout(300);
  }
  throw new Error(`登录任务已注册，但面板暂未启动。请检查本地端口 ${config.port}，释放占用后重试安装命令。`);
}

export async function uninstallPanelService(configFile) {
  if (process.platform !== "win32") return;
  controlTask("uninstall", configFile);
  await stopPanelService(configFile);
}
