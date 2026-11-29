import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
await mkdir(path.join(root, ".local"), { recursive: true });
const work = await mkdtemp(path.join(root, ".local/hana-layout-"));
const browser = process.env.COMMANDLENS_BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const html = (await readFile(path.join(root, "app/ui/panel.html"), "utf8"))
  .replace(/<link[^>]+>/g, "").replace(/<script[^>]*src=[^>]+><\/script>/g, "");
const css = await readFile(path.join(root, "app/ui/assets/panel.css"), "utf8");
const ui = (await readFile(path.join(root, "app/ui/assets/panel.js"), "utf8")).replace(/^import .*;\r?\n/gm, "");
const cases = [{ height: 90, actions: false, update: false }, { height: 180, actions: false, update: false }, { height: 300, actions: true, update: true }, { height: 220, actions: false, update: true }, { height: 400, interaction: true }];
const server = createServer((request, response) => {
  const index = Number(new URL(request.url, "http://127.0.0.1").pathname.slice(1));
  const fixture = cases[index];
  if (!fixture) { response.writeHead(404).end(); return; }
  if (fixture.interaction) {
    const script = `
      const fixtureSession = {sessionId:'fixture',sessionPath:'fixture.jsonl'};
      let fixtureRevision = 1;
      const fixtureRecords = [{id:'terminal',kind:'terminal',command:'Write-Output "first line"\\nWrite-Output "second line"',commandTruncated:true,output:'first output\\nsecond output',outputTruncated:true,status:'succeeded',exitCode:0,explanation:{summary:'输出两行文本',summaryLines:['输出两行文本'],effects:[]},startedAt:Date.now(),sequence:1,revision:1}];
      window.createHanaAppUiSdk = () => ({ ready(){}, theme:{subscribe:()=>()=>{}}, sessions:{getActive:async()=>fixtureSession,onActiveChanged:()=>()=>{}}, api:{fetch:async(path)=>Response.json(path.startsWith('/snapshot')?{session:fixtureSession,records:fixtureRecords,revision:fixtureRevision,recordFloorSequence:1,retentionDays:7}: {ok:true})} });
      ${ui}
      setTimeout(async () => {
        const requireCondition = (value,message) => {if(!value)throw new Error(message);};
        const toggled = () => new Promise(resolve => setTimeout(resolve,0));
        try {
          document.querySelector('.record-main').click();
          requireCondition(!document.querySelector('.copy-button'), '原文复制按钮必须移除');
          let original = document.querySelector('[data-section="original"]'), output = document.querySelector('[data-section="result"]');
          requireCondition(original && output && !original.open && !output.open, '原文和输出必须默认收起');
          requireCondition(original.querySelector('summary').textContent === '命令原文（不完整）', '原文收起时只显示标题');
          requireCondition(output.querySelector('summary').textContent === '输出（不完整）', '输出收起时只显示标题');
          requireCondition(!original.querySelector('pre').checkVisibility() && !output.querySelector('pre').checkVisibility(), '收起时原文和输出不可见');
          original.querySelector('summary').click(); await toggled();
          requireCondition(original.open && !output.open, '原文独立展开');
          requireCondition(original.querySelector('pre').textContent.includes(fixtureRecords[0].command), '原文换行保留');
          requireCondition(original.querySelector('pre').getBoundingClientRect().top >= original.querySelector('summary').getBoundingClientRect().bottom, '展开的原文必须另起一行');
          output.querySelector('summary').click(); await toggled();
          output.querySelector('summary').focus();
          fixtureRevision++; fixtureRecords[0].output='new output';
          await loadSnapshot(true); await toggled();
          original=document.querySelector('[data-section="original"]'); output=document.querySelector('[data-section="result"]');
          requireCondition(original.open && output.open, '刷新保留两个展开状态');
          requireCondition(document.activeElement.closest('[data-section]')?.dataset.section === 'result', '刷新保留输出上的焦点');
          original.querySelector('summary').click(); await toggled();
          fixtureRevision++; fixtureRecords[0].output='latest output';
          await loadSnapshot(true); await toggled();
          requireCondition(!document.querySelector('[data-section="original"]').open && document.querySelector('[data-section="result"]').open, '刷新保留独立开合状态');
          document.body.dataset.qa='PASS';
        } catch(error) {document.body.dataset.qa='FAIL:'+error.message;}
      },100);
    `;
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html.replace("</head>", `<style>${css}</style></head>`).replace("</body>", `<script>${script}</script></body>`));
    return;
  }
  const script = `
    const shell = document.querySelector('.app-shell'); shell.style.height = '${fixture.height}px'; shell.style.width = '320px';
    document.getElementById('fallback-actions').hidden = ${!fixture.actions};
    document.getElementById('rule-upgrade').hidden = ${!fixture.update};
    const notice = document.getElementById('notice'); notice.hidden = false; notice.classList.add('error');
    notice.textContent = '读取本地接口失败（HTTP 404）。请检查当前聊天。'.repeat(12);
    const list = document.getElementById('record-list');
    list.innerHTML = Array.from({length:8}, () => '<div class="record-card"><button class="record-main"><span class="record-command-line"><code class="command-text">Get-CimInstance Win32_OperatingSystem</code></span><span class="record-summary">查询操作系统信息</span></button></div>').join('');
    const rect = notice.getBoundingClientRect(), section = document.querySelector('.records-section').getBoundingClientRect();
    const minimum = Math.min(notice.scrollHeight + 2, ${fixture.height} * 0.28);
    try {
      const updates = Array.from(document.querySelectorAll('button')).filter(button => button.textContent === '保留自增规则并更新词典');
      if (updates.length !== 1 || updates[0].id !== 'replace-defaults') throw new Error('词典更新必须沿用原来的按钮');
      if (rect.height + 1 < minimum) throw new Error('提示区域被压缩：' + rect.height + ' < ' + minimum);
      const style = getComputedStyle(notice);
      const readableLine = parseFloat(style.lineHeight) + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + 2;
      if (rect.height + 1 < readableLine) throw new Error('提示至少需要一整行可读空间');
      if (rect.bottom > section.top + 1) throw new Error('命令列表覆盖提示');
      if (list.clientHeight < 20) throw new Error('没有为记录列表保留空间');
      if (notice.scrollHeight > notice.clientHeight) { notice.scrollTop = notice.scrollHeight; if (!notice.scrollTop) throw new Error('长提示不能滚动阅读'); }
      document.body.dataset.qa = 'PASS';
    } catch (error) { document.body.dataset.qa = 'FAIL:' + error.message; }
  `;
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html.replace("</head>", `<style>${css}</style></head>`).replace("</body>", `<script>${script}</script></body>`));
});
server.listen(0, "127.0.0.1"); await once(server, "listening");
try {
  for (const [index, fixture] of cases.entries()) {
    const profile = path.join(work, String(index)); await mkdir(profile);
    const child = spawn(browser, ["--headless=new", "--disable-gpu", "--in-process-gpu", "--use-angle=swiftshader", "--disable-extensions", "--disable-background-networking", "--no-first-run", "--no-default-browser-check", "--window-size=400,600", "--virtual-time-budget=1000", `--user-data-dir=${profile}`, `--screenshot=${path.join(work, `${index}.png`)}`, "--dump-dom", `http://127.0.0.1:${server.address().port}/${index}`], { windowsHide: true, timeout: 20_000 });
    let output = "", errors = ""; child.stdout.on("data", (c) => { output += c; }); child.stderr.on("data", (c) => { errors += c; });
    const [status] = await once(child, "close");
    assert.ok(/data-qa="PASS"/.test(output), `Hana ${fixture.height}px：${output.match(/data-qa="([^"]+)/)?.[1] ?? `浏览器退出 ${status} ${errors.slice(-300)}`}`);
    console.log(fixture.interaction ? "Hana：原文／输出默认折叠、无预览、移除复制及刷新状态检查通过。" : `Hana ${fixture.height}px：提示完整占位、长提示滚动与记录区分离通过。`);
  }
  console.log(`截图：${work}`);
} finally { server.close(); }
