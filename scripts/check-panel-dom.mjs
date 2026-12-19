import { notes, files, fields, checkNotes, checkBullets } from "./panel-fixtures.mjs";
import { Script } from "node:vm";
import { explainCommand, parseRuleMarkdown } from "../app/src/core/explain.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
await mkdir(path.join(root, ".local"), { recursive: true });
const work = await mkdtemp(path.join(root, ".local", "dom-100-"));
const browser = process.env.COMMANDLENS_BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const sources = await Promise.all(["command-box.mjs", "record-list.mjs", "rule-controls.mjs"].map((file) => readFile(path.join(root, "integrations/panel", file), "utf8")));
sources.push(await readFile(path.join(root, "app/ui/assets/explanation.mjs"), "utf8"));
sources.push(await readFile(path.join(root, "app/ui/assets/updates.mjs"), "utf8"));
const code = sources.join("\n").replace(/^import .*;\r?\n|^export (?=function )/gm, "");
const css = await readFile(path.join(root, "integrations/panel/panel.css"), "utf8");
const records = Array.from({ length: 30 }, (_, i) => ({ id: `record-${i}`, kind: "terminal", command: "Get-Content AGENTS.md; " + "x".repeat(8000 - 22), summary: "读取文件文本内容，路径「AGENTS.md」", summaryLines: ["读取文件文本内容，路径「AGENTS.md」"], effects: [], output: "最后一行输出…" + "a".repeat(490), commandTruncated: true, outputTruncated: true, status: "成功", exitCode: 0 }));
const rules = parseRuleMarkdown(await readFile(path.join(root, "app/rules/builtin.md"), "utf8"), "built-in");
const sample = "Get-Content -LiteralPath 'app/src/core/powershell.mjs' | Select-Object -First 95";
Object.assign(records[1], { command: sample, ...explainCommand(sample, "pwsh", rules), status: "失败", exitCode: 1 });
// Render the generated DSH client's actual controls with an empty session.
const react = {
  createElement: (tag, props, ...children) => ({ tag, style: props?.style, children }),
  useMemo: fn => fn(), useLayoutEffect() {}, useEffect() {}, useRef: current => ({ current }),
  useState: initial => [initial], useSyncExternalStore: (_, get) => get(),
};
let dsh;
new Script(await readFile(path.join(root, "integrations/dsh/client.js"), "utf8")).runInNewContext({
  window: { __ModuleLoader__: { load: ({ factory }) => { dsh = factory(() => react); } } },
});
let controls;
dsh.apply({ sidebarRightTabs: { register() {} }, slots: {
  inject: (_, fn) => fn(), register: (_, Panel) => { controls = Panel({}).children[0]; },
} });
const pattern = "PENDING_EVENT_TTL_MS\\s*=|nextTaskRefreshAt\\s*=|MAX_PENDING_EVENTS\\s*=";
const file = "C:\\项目 目录\\" + "segment".repeat(15) + "\\index.js";
const search = explainCommand("Get-Location; Select-String -Path '" + file + "' -Pattern '" + pattern + "' | Select-Object LineNumber,Line", "pwsh", rules);
const verify = `
(async () => {
const records = ${JSON.stringify(records)};
const list = document.getElementById('records');
function requireCondition(value, message) { if (!value) throw new Error(message); }
try {
  const actions = [];
  let allowOpen = true;
  const sync = mountRuleControls(async action => {
    actions.push(action);
    return allowOpen ? {ok:true,path:action+".md"} : {ok:false,error:"无法启动编辑器",path:"resolved/"+action+".md"};
  }, () => {});
  sync({paths:{builtin:"builtin.md",custom:"custom.md"}});
  const banner = document.getElementById("program-update");
  let installs = 0;
  const updates = mountProgramUpdates(banner, async input => {
    if (input.action === "install") { installs++; return {message:"请重新连接 MCP"}; }
    return { current:"1.3.0", version:"1.3.1", notes:${JSON.stringify(notes("windows")+"\n<b>更新</b>")} };
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  requireCondition(banner.textContent.includes("立即更新") && !banner.querySelector("b"), "更新提示必须显示纯文本");
  banner.style.fontSize = "18px";
  (${checkNotes})(banner);
  await new Promise(resolve => setTimeout(resolve, 30001));
  if (banner.hidden) throw Error("新版选择提前关闭");
  const install = banner.querySelector("button");
  install.click(); install.click(); await new Promise(resolve => setTimeout(resolve, 0));
  requireCondition(installs === 1 && banner.textContent.includes("请重新连接 MCP"), "锁定更新操作");
  await new Promise(resolve => setTimeout(resolve, 3100));
  requireCondition(banner.hidden && !banner.childElementCount, "更新操作结果自动消失");
  updates.stop();
  const feedback = document.querySelector('#rule-controls [role="status"]');
  sync({error:"格式错误"});
  await new Promise(resolve => setTimeout(resolve, 1800));
  sync({error:"格式错误"});
  await new Promise(resolve => setTimeout(resolve, 1200));
  sync({error:"格式错误"});
  requireCondition(!feedback.textContent, "重复的词典错误不能让提示常驻");
  const rulesMenu = document.querySelector("#rule-controls button");
  const buttons = [...document.querySelectorAll(".rule-row button")];
  requireCondition(buttons.map(b => b.textContent).join("|") === "打开规则文件|重新加载|检查更新", "常驻按钮顺序");
  requireCondition(buttons.every(b => b.offsetTop === rulesMenu.offsetTop && b.scrollWidth <= b.clientWidth &&
    getComputedStyle(b).whiteSpace === "nowrap"), "操作按钮必须单行完整显示");
  const dshControls = ${JSON.stringify(controls)};
  const mount = ({ tag, style, children }) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(style || {}))
      node.style[key] = typeof value === "number" && /^(gap|height|fontSize)$/.test(key) ? value + "px" : value;
    for (const item of children.filter(Boolean)) node.append(typeof item === "string" ? item : mount(item));
    return node;
  };
  const sidebar = mount(dshControls);
  sidebar.style.font = "14px system-ui";
  sidebar.style.boxSizing = "border-box";
  document.body.append(sidebar);
  for (const width of [260, 320, 600]) {
    sidebar.style.width = width + "px";
    const row = sidebar.firstElementChild;
    const items = [...row.children];
    requireCondition(items.map(b => b.textContent).join("|") === "打开规则文件|重新加载|检查更新" &&
      row.scrollWidth <= row.clientWidth && items.every(b => b.offsetTop === items[0].offsetTop &&
      b.scrollWidth <= b.clientWidth && getComputedStyle(b).whiteSpace === "nowrap"), "DSH 按钮布局 " + width);
  }
  sidebar.remove();
  rulesMenu.focus();
  requireCondition(document.activeElement === rulesMenu, "菜单可通过键盘聚焦");
  rulesMenu.click();
  requireCondition(!document.querySelector(".rule-menu").hidden && document.documentElement.scrollWidth <= document.documentElement.clientWidth, '空记录时可展开规则菜单');
  document.querySelector('[data-action="builtin"]').click();
  document.querySelector('[data-action="builtin"]').click();
  requireCondition(actions.join()==="builtin" && document.querySelector(".rule-menu").hidden, "重复打开只执行一次");
  await Promise.resolve();
  requireCondition(!feedback.textContent && feedback.offsetHeight === 0, "成功打开默认规则后不应占用解释区");
  allowOpen = false;
  rulesMenu.click();
  document.querySelector('[data-action="custom"]').click();
  await Promise.resolve();
  requireCondition(feedback.textContent.includes("resolved/custom.md"), "打开失败时保留可复制的路径");
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  await wait(1500);
  rulesMenu.click();
  document.querySelector('[data-action="custom"]').click();
  await wait(2900);
  requireCondition(feedback.textContent.includes("resolved/custom.md"), "重复失败应重置倒计时");
  await wait(200);
  requireCondition(!feedback.textContent && feedback.offsetHeight === 0, "失败提示应自动消失");
  rulesMenu.click();
  document.querySelector('[data-action="builtin"]').click();
  await Promise.resolve();
  requireCondition(feedback.textContent.includes("builtin.md"), "再次失败应重新提示");
  allowOpen = true;
  rulesMenu.click();
  document.querySelector('[data-action="custom"]').click();
  await Promise.resolve();
  requireCondition(!feedback.textContent && feedback.offsetHeight === 0, "重试成功后应清除错误提示");
  records[2].exitCode = null;
  replaceRecordList(list, records);
  requireCondition(list.children[2].querySelector("summary span > span > span:last-child").textContent === "成功", "无退出码保持状态");
  const row = list.children[1].querySelector("summary");
  const spans = row.querySelectorAll("span > span > span");
  requireCondition(spans.length === 2 && spans[0].querySelector("strong").textContent === "读取" && spans[0].textContent === "读取 powershell.mjs 前 95 行" && spans[1].textContent === "失败", "动作、对象、状态");
  requireCondition(!row.parentElement.title && row.title.includes("app/src/core/powershell.mjs 前 95 行") && !row.title.includes("Get-Content"), "仅折叠标题悬浮完整翻译");
  requireCondition(row.offsetHeight < 50 && spans[1].getBoundingClientRect().right <= document.documentElement.clientWidth, "折叠记录单行且状态可见");
  const outer = list.querySelector('li > details');
  const tooltip = outer.querySelector('summary').title;
  const toggle = async box => {
    const changed = new Promise(resolve => box.addEventListener("toggle", resolve, {once:true}));
    box.querySelector("summary").click();
    await changed;
  };
  const noTooltip = box => !box.closest("[title]") && !box.querySelector("[title]");
  await toggle(outer);
  requireCondition(tooltip && noTooltip(outer) && row.title, "展开整条命令不显示提示，相邻折叠行保留提示");
  requireCondition(outer.querySelector("summary span > span > span:last-child").textContent === "成功", "成功状态无数字");
  const body = outer.children[1];
  requireCondition(body.children[0].getAttribute('aria-label') === '命令翻译', '说明必须在最前');
  const command = body.querySelector('[data-section="original"]'), output = body.querySelector('[data-section="result"]');
  requireCondition(command && output && !command.open && !output.open, '默认必须分别收起');
  requireCondition(body.children[1] === command && body.children[2] === output, '说明、命令、输出的顺序');
  requireCondition(command.querySelector('summary').textContent.includes('不完整') && output.querySelector('summary').textContent.includes('不完整'), '截断标题');
  requireCondition(command.querySelector('pre').textContent.includes(records[0].command), '原文保存上限未进一步缩短');
  requireCondition(output.querySelector('pre').textContent.includes(records[0].output), '输出保留');
  requireCondition(command.querySelector('summary').textContent === '命令原文（不完整）', '收起时只显示命令标题');
  requireCondition(output.querySelector('summary').textContent === '执行输出（不完整）', '收起时只显示输出标题');
  requireCondition(!command.querySelector('pre').checkVisibility() && !output.querySelector('pre').checkVisibility(), '收起时正文不可见');
  command.querySelector('summary').click();
  requireCondition(command.open && !output.open, '命令独立展开');
  requireCondition(command.querySelector('pre').getBoundingClientRect().top >= command.querySelector('summary').getBoundingClientRect().bottom, '命令原文必须另起一行');
  output.querySelector('summary').click();
  requireCondition(output.open, '输出独立展开');
  document.scrollingElement.scrollTop = 100;
  const previousTop = document.scrollingElement.scrollTop;
  records[0].status = '失败'; records[0].exitCode = 42;
  replaceRecordList(list, records);
  const refreshed = list.querySelector('li > details');
  requireCondition(refreshed.querySelector("summary span > span > span:last-child").textContent === "失败", "非零退出状态无数字");
  requireCondition(refreshed.open && refreshed.querySelector('[data-section="original"]').open && refreshed.querySelector('[data-section="result"]').open, '刷新保留折叠状态');
  requireCondition(Math.abs(document.scrollingElement.scrollTop - previousTop) < 2, '刷新保留阅读位置');
  await new Promise(resolve => setTimeout(resolve, 0));
  requireCondition(noTooltip(refreshed), "刷新展开记录时原文、输出和标题均无提示");
  await toggle(refreshed);
  requireCondition(refreshed.querySelector('summary').title === tooltip, "再次折叠恢复原提示");
  await toggle(refreshed);
  refreshed.querySelector('[data-section="original"] > summary').click();
  requireCondition(!refreshed.querySelector('[data-section="original"]').open && refreshed.querySelector('[data-section="result"]').open, '独立收起');
  requireCondition(document.documentElement.scrollWidth <= document.documentElement.clientWidth, '窄侧栏不能水平溢出');
  replaceRecordList(list, [{...records[0], command:'Get-Content AGENTS.md',commandTruncated:false,output:'第一行输出内容…',outputTruncated:false,status:'成功',exitCode:0}]);
  list.querySelector('li > details').open = true;
  for (const section of list.querySelectorAll('[data-section]')) section.open=false;
  document.scrollingElement.scrollTop=0;
  const search = ${JSON.stringify(search)};
  replaceRecordList(list, [{...records[0],...search}]);
  const box = list.querySelector('details');
  box.open = true;
  box.querySelector('summary').focus();
  await wait(60);
  const explanation = box.querySelector('[aria-label="命令翻译"]');
  getSelection().selectAllChildren(explanation);
  requireCondition(getSelection().toString().includes(${JSON.stringify(file)}), "路径完整可复制");
  getSelection().removeAllRanges();
  requireCondition(!/上方条件|步骤|PENDING_EVENT/.test(explanation.textContent) && !explanation.querySelector('[aria-label="搜索条件"]'), "按顺序列出操作");
  requireCondition(explanation.querySelectorAll('[role="listitem"]').length === 2, "按逻辑步骤分项");
  requireCondition(list.scrollWidth <= list.clientWidth, "长路径不溢出");
  replaceRecordList(list, [{...records[0],...search}]);
  requireCondition(document.activeElement === list.querySelector('summary'), "刷新保留键盘焦点");
  const filename = '2026-12-13T135701-814a-84fa-81e74d.jsonl';
  const suffix = '（同名时覆盖）';
  const long = {...records[0],id:'long',label:'写入',title:filename+suffix,display:{name:filename,suffix}};
  replaceRecordList(list,[long]);
  const target = list.querySelector('summary span > span > span:first-child');
  list.style.width = '230px';
  await wait(100);
  requireCondition(/^写入 2.*….*\\.jsonl.*覆盖/.test(target.textContent) && target.scrollWidth<=target.clientWidth+1,'扩展名及覆盖限定 '+target.textContent);
  list.style.width = '570px';
  target.closest('details').open = true;
  await wait(30);
  target.closest('details').open = false;
  await wait(30);
  requireCondition(target.textContent === "写入 " + long.title,'加宽恢复完整标题');
  list.style.width = '230px';
  const multiple = ${JSON.stringify(explainCommand("rg -e veryLongCondition -e anotherLongCondition -e thirdCondition x","bash",rules))};
  replaceRecordList(list,[{...long,...multiple,id:'many'}]);
  await wait(100);
  requireCondition(!list.querySelector('summary').textContent.includes('匹配条件'),'缩略不拼接条件数量');
  list.style.width = '';
  replaceRecordList(list,[{...records[0],id:"file",kind:"file",status:"成功",fileView:${JSON.stringify(files)}}]);
  requireCondition(list.querySelector("details").title === ${JSON.stringify(files.items.map(item=>item.description).join("\n"))}, "保留文件操作原有提示");
  const fileSummary = list.querySelector("summary");
  requireCondition(fileSummary.querySelector("strong")?.textContent === "修改" && fileSummary.textContent === "修改 2 个文件成功","文件行统计");
  replaceRecordList(list,[{...records[0],id:"fields",...${JSON.stringify(fields)}}]);
  list.querySelector("details").open = true;
  (${checkBullets})(list.querySelector('[aria-label="命令翻译"]'));
  document.body.dataset.qa = 'PASS';
} catch (error) { document.body.dataset.qa = 'FAIL:' + error.message; }
})();
`;
new Script(code + "\n" + verify);
const server = createServer((_request, response) => {
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>命令透镜</title><style>${css}</style><main><div id="rule-controls"></div><ol id="records"></ol></main><script>${code}\n${verify}</script></html>`);
});
server.listen(0, "127.0.0.1"); await once(server, "listening");
try {
  for (const width of [260, 320, 600]) {
    const profile = path.join(work, String(width)); await mkdir(profile);
    const args = ["--headless=new", "--disable-gpu", "--in-process-gpu", "--use-angle=swiftshader", "--disable-extensions", "--disable-background-networking", "--no-first-run", "--no-default-browser-check", `--window-size=${width},700`, "--virtual-time-budget=45000", `--user-data-dir=${profile}`, "--dump-dom"];
    args.push(`http://127.0.0.1:${server.address().port}/`);
    const child = spawn(browser, args, { windowsHide: true, timeout: 20_000 });
    let output = "", errors = ""; child.stdout.on("data", (c) => { output += c; }); child.stderr.on("data", (c) => { errors += c; });
    const [status] = await once(child, "close");
    assert.ok(/data-qa="PASS"/.test(output), `DOM 验证失败（exit ${status}）：${output.match(/data-qa="([^"]+)/)?.[1] ?? errors.slice(-500)}`);
    console.log(`Codex DOM ${width}px：顺序、折叠、字符数、刷新状态及滚动检查通过。`);
  }
} finally { server.close(); }
