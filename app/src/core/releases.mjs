export const RELEASE_API = "https://api.github.com/repos/TaugXn/CommandLens/releases";
export const CURRENT_VERSION = "1.0.0";

export function compareVersions(left, right) {
  const parse = (v) => {
    const m = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\da-z.-]+))?(?:\+[\da-z.-]+)?$/i.exec(v);
    if (!m) throw new Error(`无效版本号：${v}`);
    return { numbers: m.slice(1, 4).map(Number), pre: m[4]?.split(".") };
  };
  const a = parse(left), b = parse(right);
  for (let i = 0; i < 3; i++) if (a.numbers[i] !== b.numbers[i]) return Math.sign(a.numbers[i] - b.numbers[i]);
  if (!a.pre || !b.pre) return a.pre ? -1 : b.pre ? 1 : 0;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i], y = b.pre[i];
    if (x === y) continue;
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    return nx && ny ? Math.sign(Number(x) - Number(y)) : nx !== ny ? nx ? -1 : 1 : x < y ? -1 : 1;
  }
  return 0;
}

export function releaseInfo(release, current = CURRENT_VERSION) {
  if (release.draft || release.prerelease || !/^v?\d+\.\d+\.\d+$/.test(release.tag_name ?? "")) throw new Error("目标不是正式 Release。");
  const version = release.tag_name.replace(/^v/, "");
  const asset = (name) => {
    const matches = (release.assets ?? []).filter((a) => a.name === name);
    if (matches.length !== 1) throw new Error(`Release 缺少或重复资产：${name}`);
    const url = new URL(matches[0].browser_download_url);
    if (url.origin !== "https://github.com" || !url.pathname.startsWith("/TaugXn/CommandLens/releases/download/")) throw new Error("安装包地址不属于 CommandLens Release。");
    return { name, url: url.href };
  };
  return { current, version, available: compareVersions(version, current) > 0,
    notes: String(release.body ?? "").slice(0, 2000), url: `https://github.com/TaugXn/CommandLens/releases/tag/${release.tag_name}`,
    windows: asset(`command-lens-windows-${version}.zip`), hana: asset(`app-command-lens-${version}.zip`), checksums: asset("SHA256SUMS.txt") };
}

export async function checkRelease({ version, current = CURRENT_VERSION, fetcher = fetch } = {}) {
  if (version && !/^v?\d+\.\d+\.\d+$/.test(version)) throw new Error("指定版本必须是正式版本号，例如 1.0.0。");
  const response = await fetcher(version ? `${RELEASE_API}/tags/v${version.replace(/^v/, "")}` : `${RELEASE_API}/latest`, {
    headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`GitHub 检查失败（HTTP ${response.status}）${response.status === 403 || response.status === 429 ? "，请稍后重试" : ""}。`);
  return releaseInfo(await response.json(), current);
}
