import { notes, files, fields, checkNotes, checkBullets } from "./panel-fixtures.mjs";
import { checkBrowser } from "./check-browser.mjs";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
await mkdir(path.join(root, ".local"), { recursive: true });
const work = await mkdtemp(path.join(root, ".local/hana-layout-"));
const html = (await readFile(path.join(root, "app/ui/panel.html"), "utf8"))
  .replace(/<link[^>]+>/g, "").replace(/<script[^>]*src=[^>]+><\/script>/g, "");
const css = await readFile(path.join(root, "app/ui/assets/panel.css"), "utf8");
const ui = (await readFile(path.join(root, "app/ui/assets/explanation.mjs"), "utf8")).replace(/^export /gm, "") + "\n" + (await readFile(path.join(root, "app/ui/assets/updates.mjs"), "utf8")).replace(/^export /gm, "") + "\n" + (await readFile(path.join(root, "app/ui/assets/polling.mjs"), "utf8")).replace(/^export /gm, "") + "\n" + (await readFile(path.join(root, "app/ui/assets/panel.js"), "utf8")).replace(/^import .*;\r?\n/gm, "");
const cases = [{ height: 90, actions: false }, { height: 180, actions: false }, { height: 300, actions: true }, { height: 220, actions: false }, { height: 400, interaction: true }];
const server = createServer((request, response) => {
  const index = Number(new URL(request.url, "http://127.0.0.1").pathname.slice(1));
  const fixture = cases[index];
  if (!fixture) { response.writeHead(404).end(); return; }
  if (fixture.interaction) {
    const script = `
      const fixtureSession = {sessionId:'fixture',sessionPath:'fixture.jsonl'};
      let fixtureRevision = 1, switchSession, finishInit;
      const bound = [];
      const fixtureRecords = [{id:'terminal',kind:'terminal',command:'Write-Output "first line"\\nWrite-Output "second line"',commandTruncated:true,output:'first output\\nsecond output',outputTruncated:true,status:'succeeded',exitCode:0,explanation:{label:'显示',title:'两行文本',summary:'显示 两行文本',summaryLines:['显示第一行','显示第二行'],effects:[]},startedAt:Date.now(),sequence:1,revision:1}];
      let chromeActions, chromeCallback;
      const opened = [];
      let allowOpen = true, latest = false;
      window.createHanaAppUiSdk = () => ({
        chrome: {set:async value=>{chromeActions=value.actions},onAction:fn=>{chromeCallback=fn;return ()=>{}}},
        resources:{open:async value=>{opened.push(value.resource.path);return {opened:allowOpen}}},
        ready(){}, theme:{subscribe:()=>()=>{}}, sessions:{getActive:()=>new Promise(resolve=>{finishInit=resolve;queueMicrotask(()=>switchSession({current:fixtureSession}))}),onActiveChanged:fn=>{switchSession=fn;return ()=>{}}}, api:{fetch:async(path,init)=>path==="/bind" ? (bound.push(JSON.parse(init.body).sessionId),Response.json({ok:true})) : Response.json(path==='/updates' ? (JSON.parse(init.body).action==='check'?latest?{type:'latest',current:'1.4.0',message:'当前已是最新正式版 v1.4.0。'}:{version:'1.3.1',current:'1.3.0',notes:${JSON.stringify(notes("hana")+"\n<b>提示</b>")}}:{}) : path.startsWith('/snapshot')?{session:fixtureSession,records:fixtureRecords,revision:fixtureRevision,recordFloorSequence:1,retentionDays:7,trackingNotice:"宿主缺少子会话关联信息"}: {ok:true,path:path.slice(12)+".md"})} });
      ${ui}
      setTimeout(async () => {
        const requireCondition = (value,message) => {if(!value)throw new Error(message);};
        const toggled = () => new Promise(resolve => setTimeout(resolve,0));
        try {
          finishInit({sessionId:"obsolete"});
          await toggled();
          requireCondition(activeSession.sessionId==="fixture" && !bound.includes("obsolete"),"过期初始化覆盖当前聊天");
          requireCondition(statusLabel("failed")[0]!==statusLabel("rejected")[0],"失败与拒绝应可区分");
          requireCondition(!notice.hidden && notice.textContent.includes("缺少子会话"), "关联提示出现");
          await new Promise(resolve => setTimeout(resolve, 3100));
          await loadSnapshot();
          requireCondition(notice.hidden, "相同的轮询结果不能让提示常驻或重新出现");
          const labels = "打开默认规则文件|打开自定义规则文件|重新加载|检查更新|清空记录|清空所有记录";
          requireCondition(chromeActions.map(item=>item.label).join("|")===labels, "卡片菜单顺序");
          requireCondition([...byId("fallback-actions").children].map(item=>item.textContent).join("|")===labels, "备用操作顺序");
          await chromeCallback({kind:"action",actionId:"check-update"});
          for(let i=0;i<30 && !byId("program-update").querySelector("button");i++) await toggled();
          const banner = byId("program-update");
          requireCondition(banner.textContent.includes("下载并校验") && banner.textContent.includes("<b>提示</b>") && !banner.querySelector("b"), "更新提示和纯文本");
          banner.style.fontSize = "18px";
          (${checkNotes})(banner);
          await new Promise(resolve => setTimeout(resolve, 30000));
          await loadSnapshot();
          requireCondition(!banner.hidden && banner.querySelectorAll("button").length === 3, "新版操作应等用户选择");
          await program.run("check");
          await banner.querySelectorAll("button")[1].onclick();
          requireCondition(banner.hidden, "稍后提醒收起提示 " + banner.textContent);
          const shell = document.querySelector(".app-shell");
          shell.style.width = "320px";
          shell.style.height = "90px";
          latest = true;
          await chromeCallback({kind:"action",actionId:"check-update"});
          for(let i=0;i<30 && feedback.hidden;i++) await toggled();
          requireCondition(banner.hidden && feedback.textContent === "当前已是最新正式版 v1.4.0。", "手动检查结果");
          requireCondition(feedback.scrollHeight <= feedback.clientHeight && list.clientHeight >= 20, "短卡片反馈及记录可见");
          await new Promise(resolve => setTimeout(resolve, 2999));
          requireCondition(!feedback.hidden, "结果提前消失");
          await new Promise(resolve => setTimeout(resolve, 1));
          requireCondition(feedback.hidden, "结果未按时消失");
          shell.style.height = "400px";
          byId("check-update").click();
          for(let i=0;i<30 && feedback.hidden;i++) await toggled();
          requireCondition(!feedback.hidden && feedback.scrollHeight <= feedback.clientHeight, "备用按钮结果可见");
          for(const item of chromeActions.slice(0,2)) await chromeCallback({kind:"action",actionId:item.id});
          requireCondition(opened.join("|")==="builtin.md|custom.md", "打开两份规则文件");
          requireCondition(feedback.hidden && !feedback.textContent, "成功打开规则后不应占用解释区");
          allowOpen = false;
          await openRules("custom");
          requireCondition(!feedback.hidden && feedback.textContent.includes("custom.md"), "无法打开时应显示实际路径");
          const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
          await wait(1500);
          await openRules("custom");
          await wait(2900);
          requireCondition(!feedback.hidden && feedback.textContent.includes("custom.md"), "重复失败要重新计时");
          await wait(200);
          requireCondition(feedback.hidden && !feedback.textContent, "失败提示应自动消失");
          await openRules("builtin");
          requireCondition(!feedback.hidden && feedback.textContent.includes("builtin.md"), "再次失败应重新提示");
          allowOpen = true;
          await openRules("builtin");
          requireCondition(feedback.hidden && !feedback.textContent, "重试成功后应清除错误提示");
          for (const code of [0,1,42,null]) {
            const badge = renderRecord({...fixtureRecords[0],status:code===0?"succeeded":"failed",exitCode:code}).querySelector(".status-badge");
            requireCondition(badge.textContent===(code===0?"✓":"×") && !/[0-9]|退出码/.test(badge.getAttribute("aria-label")), "状态隐藏数字");
          }
          const row = document.querySelector('.record-main');
          requireCondition(row.querySelector('.command-text strong').textContent === '显示' && row.querySelector('.command-text').textContent === '显示两行文本', '折叠行使用翻译');
          requireCondition(!row.querySelector('.record-summary') && !row.textContent.includes('Write-Output'), '折叠行不得显示原文和第二行');
          requireCondition(!row.closest('article').title && row.title === '显示第一行\\n显示第二行', '仅折叠标题显示完整中文说明');
          row.click();
          const translation = document.querySelector(".record-summary");
          const noTooltip = () => !list.querySelector("article").closest("[title]") && !list.querySelector("article [title]");
          requireCondition(noTooltip(), "展开时标题和详情没有悬浮提示");
          requireCondition(translation.querySelectorAll('[role="listitem"]').length === 2, "两步分别缩进");
          getSelection().selectAllChildren(translation);
          translation.click();
          requireCondition(getSelection().toString().includes("显示第一行") && row.isConnected === false && translation.isConnected, "选择说明不折叠");
          getSelection().removeAllRanges();
          requireCondition(!document.querySelector('.copy-button'), '原文复制按钮必须移除');
          let original = document.querySelector('[data-section="original"]'), output = document.querySelector('[data-section="result"]');
          requireCondition(original && output && !original.open && !output.open, '原文和输出必须默认收起');
          requireCondition(original.querySelector('summary').textContent === '命令原文（不完整）', '原文收起时只显示标题');
          requireCondition(output.querySelector('summary').textContent === '执行输出（不完整）', '输出收起时只显示标题');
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
          requireCondition(noTooltip(), "刷新时原文和输出仍无提示");
          requireCondition(document.activeElement.closest('[data-section]')?.dataset.section === 'result', '刷新保留输出上的焦点');
          original.querySelector('summary').click(); await toggled();
          fixtureRevision++; fixtureRecords[0].output='latest output';
          await loadSnapshot(true); await toggled();
          requireCondition(!document.querySelector('[data-section="original"]').open && document.querySelector('[data-section="result"]').open, '刷新保留独立开合状态');
          document.querySelector('[data-section="original"] summary').click();
          renderList(false);
          requireCondition(document.querySelector('[data-section="original"]').open,"同任务刷新丢失展开");
          function checkRefresh(id) {
            const result = () => list.querySelector('[data-record-id="' + id + '"] [data-section="result"]');
            for (let i=0;i<2;i++) {
              const open = !result().open;
              result().querySelector('summary').click();
              renderList(false);
              requireCondition(result().open === open,'同任务刷新丢失结果状态 ' + id);
              list.scrollTop = 20;
              const top = list.scrollTop;
              renderList(false);
              renderList(false);
              requireCondition(top > 0 && list.scrollTop === top && result().open === open,'连续刷新丢失滚动或结果状态 ' + id);
            }
          }
          for (let i=0;i<24;i++) records.set("extra"+i,{...fixtureRecords[0],id:"extra"+i});
          renderList(false);
          checkRefresh(fixtureRecords[0].id);
          list.querySelector('.record-main').click();
          requireCondition(list.querySelector('.record-main').title === row.title, "折叠后恢复悬浮提示");
          shell.style.height = "540px";
          const rowFile = renderRecord({...fixtureRecords[0],kind:"file",id:"file",fileView:${JSON.stringify(files)}});
          requireCondition(rowFile.title === ${JSON.stringify(files.items.map(item=>item.description).join("\n"))}, "保留文件操作原有提示");
          requireCondition(rowFile.querySelector(".command-text").textContent === "修改 2 个文件" && !rowFile.querySelector(".record-summary"),"文件操作只显示一行");
          records.set("file",{...fixtureRecords[0],kind:"file",id:"file",fileView:${JSON.stringify(files)}});
          expanded.add("file");
          renderList(false);
          const fileDetail = list.querySelector('[data-record-id="file"]');
          requireCondition(fileDetail.textContent.includes("文件工具") && !fileDetail.querySelector("[data-section]")
            && !fileDetail.textContent.includes(fixtureRecords[0].command), "文件明细不展示正文或输出");
          outputExpanded.add("file");
          expanded.add("fields");
          const rowFields = renderRecord({...fixtureRecords[0],id:"fields",explanation:${JSON.stringify(fields)}});
          list.replaceChildren(rowFile,rowFields);
          (${checkBullets})(rowFields.querySelector(".record-summary"));
          const fetchApi=hana.api.fetch;
          let release;
          hana.api.fetch=(path,init)=>path==="/bind" && JSON.parse(init.body).sessionId==="C" ? new Promise(resolve=>release=resolve) : fetchApi(path,init);
          const old=chooseSession({sessionId:"C"});
          requireCondition(!outputExpanded.has("file") && !originalExpanded.has(fixtureRecords[0].id),"跨会话同号继承展开状态");
          await chooseSession(fixtureSession);
          const before=feedback.textContent;
          release(Response.json({error:"C bind error"},{status:500}));
          await old;
          requireCondition(activeSession.sessionId==="fixture" && feedback.textContent===before,"旧绑定覆盖新会话");
          hana.api.fetch = (path,init) => path === "/bind"
            ? Response.json({error:"绑定失败"},{status:403}) : fetchApi(path,init);
          await chooseSession(fixtureSession, true);
          requireCondition(!retryBind.hidden, "失败后提供重绑按钮");
          hana.api.fetch = fetchApi;
          const countBeforeRetry = bound.length;
          retryBind.click();
          await new Promise(resolve => setTimeout(resolve, 10));
          requireCondition(retryBind.hidden && bound.length === countBeforeRetry + 1 && bound.at(-1) === "fixture", "同聊天重绑");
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
    const notice = document.getElementById('notice'); notice.hidden = false; notice.classList.add('error');
    notice.textContent = '读取本地接口失败（HTTP 404）。请检查当前聊天。'.repeat(12);
    const list = document.getElementById('record-list');
    list.innerHTML = Array.from({length:8}, () => '<div class="record-card"><button class="record-main"><span class="record-command-line"><code class="command-text">Get-CimInstance Win32_OperatingSystem</code></span><span class="record-summary">查询操作系统信息</span></button></div>').join('');
    const rect = notice.getBoundingClientRect(), section = document.querySelector('.records-section').getBoundingClientRect();
    const minimum = Math.min(notice.scrollHeight + 2, ${fixture.height} * 0.28);
    try {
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
    await checkBrowser({
      profile: path.join(work, String(index)), size: "400,600", budget: fixture.interaction ? 52000 : 1000,
      screenshot: path.join(work, `${index}.png`), url: `http://127.0.0.1:${server.address().port}/${index}`
    });
    console.log(fixture.interaction ? "Hana：原文／输出默认折叠、无预览、移除复制及刷新状态检查通过。" : `Hana ${fixture.height}px：提示完整占位、长提示滚动与记录区分离通过。`);
  }
  console.log(`截图：${work}`);
} finally { server.close(); }
