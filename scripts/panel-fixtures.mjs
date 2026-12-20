import { readFile } from "node:fs/promises";
import { releaseInfo } from "../app/src/core/releases.mjs";
import { filePresentation } from "../app/src/core/file-ops.mjs";
import { explainCommand,parseRuleMarkdown } from "../app/src/core/explain.mjs";

const body = await readFile(new URL("../test/fixtures/RELEASE-1.5.0.md",import.meta.url),"utf8");
const rules = parseRuleMarkdown(await readFile(new URL("../app/rules/builtin.md",import.meta.url),"utf8"),"built-in");
const names = ["command-lens-windows-1.5.0.zip","app-command-lens-1.5.0.zip","SHA256SUMS.txt"];
const assets = names.map(name=>({name,browser_download_url:"https://github.com/TaugXn/CommandLens/releases/download/v1.5.0/" + name}));
export function notes(kind) {
  return releaseInfo({tag_name:"v1.5.0",body,assets},"1.3.0",kind).notes;
}

export const files = filePresentation(["first.md","second.md"].map(path=>({action:"modify",path})));
export const fields = explainCommand([
  "$path='C:\\fixture\\data\\command-lens\\storage\\global.json'",
  "$data=Get-Content $path -Raw | ConvertFrom-Json -AsHashtable",
  "$state=$data.entries['commandlens.state.v1']",
  '"文件修改时间: $((Get-Item $path).LastWriteTime)"',
  '"来源: $((@($state.records.source) | Sort-Object -Unique) -join \', \')"',
  '"绑定: $($state.bindings.Count)"','"提示: $($state.trackingNotice)"',
  '"当前: $($state.activeRootId)"','"受限: $($state.blockedSessionIds)"',
].join("; "),"pwsh",rules);

// The following checks run inside the browser.
export function checkNotes(banner) {
  const box = banner.querySelector(".update-notes");
  const rows = [...box.children];
  const lines = ["发现新版本","从 1.4.0","CommandLens 1.5.0","• 窄面板","• PowerShell"].map(prefix=>rows.find(r=>r.textContent.startsWith(prefix)));
  if (!lines.every((r,i)=>r && (!i || r.getBoundingClientRect().top >= lines[i-1].getBoundingClientRect().bottom))) throw Error("更新说明的段落或列表位置错误");
  if (box.scrollWidth > box.clientWidth || banner.scrollWidth > banner.clientWidth || banner.querySelectorAll("button").length !== 3) throw Error("更新说明溢出或操作缺失");
  if (box.scrollHeight > box.clientHeight) {
    box.scrollTop = box.scrollHeight;
    if (!box.scrollTop) throw Error("说明无法滚动");
  }
}

export function checkBullets(container) {
  const items = container.querySelectorAll('[role="listitem"]');
  if (items.length !== 4) throw Error("字段说明未合并为四项");
  for (const width of [260,320,600]) for (const font of [11,18]) for (const theme of ["light","dark"]) {
    container.style.width = width + "px";
    container.style.fontSize = font + "px";
    container.style.colorScheme = theme;
    for (const item of items) {
      const [marker,body] = item.children;
      const dot = marker.getBoundingClientRect();
      const expected = body.getBoundingClientRect().top + parseFloat(getComputedStyle(body).lineHeight)/2;
      if (marker.textContent || dot.width < 3 || Math.abs(dot.top + dot.height/2 - expected)>1 ||
          dot.right >= body.getBoundingClientRect().left || body.scrollWidth > body.clientWidth+1)
        throw Error("圆点或正文布局异常 " + width + "/" + font + "/" + theme);
    }
    getSelection().selectAllChildren(container);
    if (/[·•]/.test(getSelection().toString())) throw Error("复制包含圆点");
    getSelection().removeAllRanges();
  }
}
