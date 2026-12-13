import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import plugin from "./package.json" with { type: "json" };

const local = new URL("./updates.mjs", import.meta.url);
const { createUpdater, readJson, validAction } = await import(existsSync(local) ? local : "../../app/src/core/updates.mjs");
export { validAction };
const id = "command-lens-dsh";

export function dshUpdater(profile) {
  const dir = path.join(profile, "command-lens-updates");
  const name = path.basename(profile);
  const home = path.dirname(path.dirname(profile));
  const modules = path.join(profile, "node_modules", id);
  const installed = async () => {
    const pkg = await readJson(path.join(modules, "package.json"));
    if (pkg?.name !== id || plugin.name !== id) throw new Error("无法核对 DSH 插件 ID。");
    return pkg.version;
  };
  const restart = version => "请重启 DSH 后核对 v" + version + "。当前进程仍运行 v" + plugin.version + "。";
  async function install({ files, version }) {
    const config = await readJson(path.join(profile, "package.json"));
    const source = config.dependencies?.[id];
    if (!/^[\w.-]+$/.test(name) || path.basename(path.dirname(profile)) !== "profiles" ||
        !config.dsh?.profile?.bundles?.includes(id) || typeof source !== "string" || !source ||
        await installed() !== plugin.version) throw new Error("当前 profile 或安装来源已改变，请重启 DSH 再检查。");
    const folder = await mkdtemp(path.join(dir, "plugin-"));
    const prefix = "integrations/dsh/";
    const entries = [...files].filter(([file]) => file.startsWith(prefix)).map(([file, bytes]) => [file.slice(prefix.length), bytes]);
    for (const [file, bytes] of entries) {
      const target = path.join(folder, file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, bytes, { flag: "wx" });
    }
    const backup = await mkdtemp(path.join(dir, "backup-"));
    for (const file of ["package.json", "pnpm-lock.yaml", "cordis.patch.yml", "pnpm-workspace.yaml"]) {
      if (existsSync(path.join(profile, file))) await copyFile(path.join(profile, file), path.join(backup, file));
    }
    const cli = path.join(path.dirname(process.execPath), "resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js");
    const spec = "file:" + folder.replaceAll("\\", "/");
    try {
      if (!existsSync(cli)) throw new Error("找不到当前 DSH 的插件管理器。");
      await promisify(execFile)(process.execPath, ["--expose-internals", cli, "plugin", "--profile", name, "add", "--offline", "--ignore-scripts", spec], {
        cwd: home, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", DSH_HOME: home }, windowsHide: true, timeout: 90000,
      });
      if (await installed() !== version) throw new Error("插件版本不符。");
      for (const [file, bytes] of entries) {
        if (!(await readFile(path.join(modules, file))).equals(bytes)) throw new Error("宿主安装的内容不符。");
      }
      return { message: restart(version) };
    } catch (error) {
      const actual = await installed().catch(() => "未知");
      const unchanged = actual === plugin.version && (await readJson(path.join(profile, "package.json"), {})).dependencies?.[id] === source;
      throw new Error("DSH 未确认安装，磁盘版本 " + actual + "。" + (unchanged ? "原安装仍在。" : "请退出 DSH，核对并从备份恢复配置后按原来源重装。") +
        "配置备份：" + backup + "。可在「添加插件」中选择已校验目录 " + folder + "。" + (error.code || error.message).toString().slice(0, 100));
    }
  }
  return createUpdater({ dir, current: plugin.version, kind: "dsh", installed, restart, install });
}
