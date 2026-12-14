import { createHash } from "node:crypto";

export const API = "https://api.github.com/repos/TaugXn/CommandLens/releases";
const downloads = "https://github.com/TaugXn/CommandLens/releases/download/";
export const stable = value => typeof value === "string" && /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.test(value);

export function compareVersions(left, right) {
  if (!stable(left) || !stable(right)) throw new Error("无效的正式版本号。");
  const a = left.split("."), b = right.split(".");
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return Math.sign(Number(a[i]) - Number(b[i]));
  return 0;
}

export function releaseInfo(data, current, kind) {
  const tag = data?.tag_name;
  const version = typeof tag === "string" && tag.replace(/^v/, "");
  if (data?.draft || data?.prerelease || !stable(version)) throw new Error("没有有效的正式版本。");
  if (compareVersions(version, current) <= 0) return null;
  const name = (kind === "hana" ? "app-command-lens-" : "command-lens-windows-") + version + ".zip";
  const asset = file => {
    const matches = data.assets?.filter(item => item.name === file) ?? [];
    const url = downloads + tag + "/" + file;
    if (matches.length !== 1 || matches[0].browser_download_url !== url || (matches[0].state && matches[0].state !== "uploaded"))
      throw new Error("发布资源尚未就绪、重复或地址不符：" + file);
    return url;
  };
  const notes = String(data.body ?? "").replace(/\r\n?/g,"\n")
    .replace(/[\x00-\x09\x0b-\x1f\u202a-\u202e\u2066-\u2069]+/g," ")
    .split("\n").map(line=>line.trim().replace(/^[-*+]\s+/,"• ").replace(/[#*]+/g,"").trim())
    .join("\n").trim().slice(0,4096);
  return { version, tag, name, notes, archive: asset(name), sums: asset("SHA256SUMS.txt") };
}

export async function requestBytes(fetcher, url, limit, timeout = 12000) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer;
  async function download() {
    const get = target => fetcher(target, { redirect: "manual", signal, headers: { "User-Agent": "CommandLens" } });
    let response = await get(url);
    if (response.status >= 300 && response.status < 400 && url.startsWith(downloads)) {
      const target = new URL(response.headers.get("location"), url);
      if (target.origin !== "https://release-assets.githubusercontent.com" || target.username || target.password ||
          !target.pathname.startsWith("/github-production-release-asset/")) throw new Error("拒绝未知的下载跳转。");
      response = await get(target.href);
    }
    if (response.status !== 200 || response.redirected) {
      const reason = [403, 429].includes(response.status) ? "，访问受限，请稍后重试" : "";
      throw new Error("GitHub 请求失败（HTTP " + response.status + reason + "）。");
    }
    const chunks = [];
    let size = 0;
    if (Number(response.headers.get("content-length")) > limit) {
      await response.body?.cancel();
      throw new Error("下载超过大小限制。");
    }
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > limit) throw new Error("下载超过大小限制。");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  try {
    // Some host bridges do not settle the fetch promise on abort.
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("访问 GitHub 超时。"));
      }, timeout);
    });
    return await Promise.race([download(), deadline]);
  } catch (error) {
    if (signal.aborted || error.name === "TimeoutError") throw new Error("访问 GitHub 超时。");
    if (error instanceof TypeError) throw new Error("无法连接 GitHub 或下载中断。");
    throw error;
  } finally { clearTimeout(timer); }
}

export function verifyChecksum(bytes, name, sums) {
  const entries = sums.trim().split(/\r?\n/).map(line => /^([a-f\d]{64})\s+\*?([\w.-]+)$/i.exec(line));
  if (entries.some(entry => !entry)) throw new Error("SHA256SUMS.txt 格式无效。");
  const matches = entries.filter(entry => entry[2] === name);
  if (matches.length !== 1 || createHash("sha256").update(bytes).digest("hex") !== matches[0][1].toLowerCase())
    throw new Error("SHA-256 校验失败：" + name);
}
