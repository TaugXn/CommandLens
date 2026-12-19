import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { API, compareVersions, releaseInfo, requestBytes, stable, verifyChecksum } from "./releases.mjs";
import { unpack, validateFiles } from "./archive.mjs";

export function validAction(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const count = Object.keys(input).length;
  return ["auto", "check", "status"].includes(input.action) ? count === 1
    : ["later", "install"].includes(input.action) && count === 2 && stable(input.version);
}

export async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return fallback; throw error; }
}

export async function saveJson(file, value, flush = true) {
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, JSON.stringify(value), { flag: "wx", flush });
    for (let attempt = 0; ; attempt++) {
      try { await rename(temp, file); break; }
      catch (error) {
        if (attempt === 4 || !["EBUSY", "EPERM", "EACCES"].includes(error.code)) throw error;
        await delay(15 * (attempt + 1));
      }
    }
  } finally { await rm(temp, { force: true }); }
}

export async function safeDir(dir) {
  await mkdir(dir, { recursive: true });
  if (!(await lstat(dir)).isDirectory()) throw new Error("更新目录不能是链接。");
}

export const localDay = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()].join("-");

// Keep existing local date keys. Compare calendar days even across DST changes.
export function autoCheckDue(lastDay, now) {
  if (typeof lastDay !== "string") return true;
  const [year, month, day] = lastDay.split("-").map(Number);
  const last = new Date(year, month - 1, day);
  if (localDay(last) !== lastDay || last > now) return true;
  last.setDate(last.getDate() + 7);
  return now >= last;
}

// Publish the owner before any work. A dead owner never commits a partial tree.
async function acquire(dir) {
  const lock = path.join(dir, "busy");
  try { await mkdir(lock); }
  catch (error) {
    if (error.code !== "EEXIST") throw error;
    return false;
  }
  try { await writeFile(path.join(lock, String(process.pid)), "", { flag: "wx" }); }
  catch (error) { await rmdir(lock).catch(() => {}); throw error; }
  return true;
}

async function release(lock, pid) {
  // Only the process that removed this specific owner can clear its directory.
  if (pid) await unlink(path.join(lock, String(pid)));
  await rmdir(lock);
}

export async function running(dir) {
  const lock = path.join(dir, "busy");
  try {
    if (!(await lstat(lock)).isDirectory()) throw new Error("更新锁目录异常。");
    const entries = await readdir(lock);
    const pid = Number(entries[0]);
    if (!entries.length) {
      if (Date.now() - (await lstat(lock)).mtimeMs < 5000) return true;
    } else {
      if (!Number.isSafeInteger(pid) || pid <= 0 || entries.length !== 1) throw new Error("更新锁无效。");
      if (pid === process.pid) return true;
      try { process.kill(pid, 0); return true; }
      catch (error) { if (error.code !== "ESRCH" && error.code !== "ERR_ACCESS_DENIED") return true; }
    }
    await release(lock, pid);
    return false;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    if (error.code === "ENOTEMPTY") return true;
    throw error;
  }
}

export function createUpdater({ dir, current, kind, fetcher = fetch, now = () => new Date(), install, installed, restart }) {
  const file = path.join(dir, "state.json"), lock = path.join(dir, "busy");
  const state = () => readJson(file, {});
  // Hana AppHost disables fsync. Keep the atomic rename without requesting a flush there.
  const save = value => saveJson(file, value, kind !== "hana");
  const day = () => localDay(now());
  const view = (data, manual) => {
    if (data.error) return manual ? { message: data.error } : {};
    const offer = data.offer;
    if (!offer || compareVersions(offer.version, current) <= 0)
      return manual && data.checked === current ? { type: "latest", current, message: "当前已是最新正式版 v" + current + "。" } : {};
    if (!manual && data.later === day() + "/" + offer.version) return {};
    return { current, version: offer.version, notes: offer.notes };
  };
  const failure = error => ({ message: (error.message || "无法访问更新服务。") +
    " 当前运行 v" + current + "，可继续使用。请重试检查更新或按发布说明手动安装。" });

  async function perform(action, data) {
    const updating = action === "install";
    const progress = async message => {
      data.progress = message;
      await save(data);
    };
    let work;
    try {
      if (!updating) {
        const json = JSON.parse(await requestBytes(fetcher, API + "/latest", 1024 ** 2));
        const info = releaseInfo(json, current, kind);
        data.checked = current;
        if (kind !== "hana" || !info || info.version !== data.pending) delete data.result;
        if (!info) delete data.offer;
        else data.offer = { tag: info.tag, version: info.version, notes: info.notes };
      } else {
        data.manual = true;
        const { tag, version } = data.offer;
        if (![version, "v" + version].includes(tag) || compareVersions(version, current) <= 0)
          throw new Error("请重新检查版本。");
        await progress("正在下载 v" + version + "…");
        const pinned = JSON.parse(await requestBytes(fetcher, API + "/tags/" + tag, 1024 ** 2));
        if (pinned.tag_name !== tag) throw new Error("发布版本已变化。");
        const info = releaseInfo(pinned, current, kind);
        const sums = await requestBytes(fetcher, info.sums, 65536);
        const bytes = await requestBytes(fetcher, info.archive, 8 * 1024 ** 2, 60000);
        work = await mkdtemp(path.join(dir, "stage-"));
        const archive = path.join(work, info.name);
        await writeFile(archive, bytes, { flag: "wx" });
        await progress("正在校验 v" + version + "…");
        const saved = await readFile(archive);
        verifyChecksum(saved, info.name, sums.toString("utf8"));
        const files = unpack(saved, kind === "hana" ? "" : info.name.slice(0, -4) + "/");
        validateFiles(files, kind, version);
        if (kind !== "hana") await progress("正在安装 v" + version + "…");
        data.result = await install({ files, archive, version, name: info.name });
        data.pending = version;
      }
    } catch (error) {
      data.error = failure(error).message;
    } finally {
      if (work) await rm(work, { recursive: true, force: true }).catch(() => {});
      delete data.progress;
      await save(data);
    }
  }

  async function run(action, version) {
    if (!validAction(version === undefined ? { action } : { action, version })) throw new Error("无效的更新操作。");
    await safeDir(dir);
    if (await running(dir)) return { busy: true, message: (await state()).progress };
    const data = await state();
    if (action === "status") {
      if (data.progress) return failure(new Error("上次更新已中断，请核对当前版本。"));
      if (data.error) return view(data, data.manual);
      return data.result ?? view(data, data.manual);
    }
    const active = installed && await installed();
    if (active && active !== current) return { message: restart(active) };
    if (action === "auto" && data.pending === current) {
      if (await acquire(dir)) {
        try { const latest = await state(); delete latest.pending; delete latest.result; await save(latest); }
        finally { await release(lock, process.pid); }
        return { message: "已更新至 v" + current + "。" };
      }
    }
    if (action === "auto" && data.progress && data.manual && data.day === day())
      return failure(new Error("上次操作中断，请核对宿主版本。"));
    if (action === "auto" && !autoCheckDue(data.day, now())) return view(data, false);
    if (version && data.offer?.version !== version) return { message: "版本提示已过期，请重新检查更新。" };
    if (!await acquire(dir)) return { busy: true };
    let started = false;
    try {
      const fresh = await state();
      if (action === "auto" && !autoCheckDue(fresh.day, now())) return view(fresh, false);
      if (version && fresh.offer?.version !== version) return { message: "请重新检查更新。" };
      if (action === "later") {
        fresh.later = day() + "/" + version;
        await save(fresh);
        return {};
      }
      if (action === "install" && installed) {
        const selected = await installed();
        if (selected !== current) return { message: restart(selected) };
      }
      delete fresh.error;
      if (action !== "install") {
        fresh.manual = action === "check";
        fresh.day = day();
        delete fresh.checked;
        fresh.progress = "正在检查更新…";
        // Fail the initiating request if the progress file cannot be published.
        await save(fresh);
      } else delete fresh.result;
      // Keep the host's event and RPC loops free while the job runs.
      started = true;
      void perform(action, fresh).catch(() => {}).finally(() => release(lock, process.pid)).catch(() => {});
      return { busy: true };
    } finally {
      if (!started) await release(lock, process.pid);
    }
  }
  return async (action, version) => {
    try { return await run(action, version); }
    catch (error) { return action === "auto" ? {} : failure(error); }
  };
}
