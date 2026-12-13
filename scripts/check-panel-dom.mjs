import { explainCommand, parseRuleMarkdown } from "../app/src/core/explain.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const work = await mkdtemp(path.join(root, ".local", "dom-100-"));
const browser = process.env.COMMANDLENS_BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const sources = await Promise.all(["command-box.mjs", "record-list.mjs", "rule-controls.mjs"].map((file) => readFile(path.join(root, "integrations/panel", file), "utf8")));
sources.push(await readFile(path.join(root, "app/ui/assets/updates.mjs"), "utf8"));
const code = sources.join("\n").replace(/^import .*;\r?\n|^export (?=function )/gm, "");
const css = await readFile(path.join(root, "integrations/panel/panel.css"), "utf8");
const records = Array.from({ length: 30 }, (_, i) => ({ id: `record-${i}`, kind: "terminal", command: "Get-Content AGENTS.md; " + "x".repeat(8000 - 22), summary: "读取文件文本内容，路径「AGENTS.md」", summaryLines: ["读取文件文本内容，路径「AGENTS.md」"], effects: [], output: "最后一行输出…" + "a".repeat(490), commandTruncated: true, outputTruncated: true, status: "成功", exitCode: 0 }));
const rules = parseRuleMarkdown(await readFile(path.join(root, "app/rules/builtin.md"), "utf8"), "built-in");
const sample = "Get-Content -LiteralPath 'app/src/core/powershell.mjs' | Select-Object -First 95";
Object.assign(records[1], { command: sample, ...explainCommand(sample, "pwsh", rules), status: "失败", exitCode: 1 });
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
    return allowOpen ? {ok:true,path:action+".md"} : {ok:false,error:"无法启动编辑器"};
  }, () => {});
  sync({paths:{builtin:"builtin.md",custom:"custom.md"}});
  const banner = document.getElementById("program-update");
  let installs = 0;
  const updates = mountProgramUpdates(banner, async input => {
    if (input.action === "install") { installs++; return {message:"请重新连接 MCP"}; }
    return { current:"1.3.0", version:"1.3.1", notes:"<b>更新</b>" };
  });
  await Promise.resolve();
  requireCondition(banner.textContent.includes("立即更新") && !banner.querySelector("b"), "更新提示必须显示纯文本");
  const install = banner.querySelector("button");
  install.click(); install.click(); await Promise.resolve();
  requireCondition(installs === 1 && banner.textContent.includes("请重新连接 MCP"), "锁定更新操作");
  banner.querySelector("button").click();
  updates.stop();
  const feedback = document.querySelector('#rule-controls [role="status"]');
  const rulesMenu = document.querySelector("#rule-controls button");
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
  requireCondition(feedback.textContent.includes("custom.md"), "打开失败时保留可复制的路径");
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  await wait(1500);
  rulesMenu.click();
  document.querySelector('[data-action="custom"]').click();
  await wait(9900);
  requireCondition(feedback.textContent.includes("custom.md"), "重复失败应重置倒计时");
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
  requireCondition(spans.length === 3 && spans[0].textContent === "读取" && spans[1].textContent === "powershell.mjs 前 95 行" && spans[2].textContent === "失败", "动作、对象、状态");
  requireCondition(row.parentElement.title.includes("app/src/core/powershell.mjs 前 95 行") && !row.parentElement.title.includes("Get-Content"), "悬浮完整翻译");
  requireCondition(row.offsetHeight < 50 && spans[2].getBoundingClientRect().right <= document.documentElement.clientWidth, "折叠记录单行且状态可见");
  const outer = list.querySelector('li > details'); outer.open = true;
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
  refreshed.querySelector('[data-section="original"] > summary').click();
  requireCondition(!refreshed.querySelector('[data-section="original"]').open && refreshed.querySelector('[data-section="result"]').open, '独立收起');
  requireCondition(document.documentElement.scrollWidth <= document.documentElement.clientWidth, '窄侧栏不能水平溢出');
  replaceRecordList(list, [{...records[0], command:'Get-Content AGENTS.md',commandTruncated:false,output:'第一行输出内容…',outputTruncated:false,status:'成功',exitCode:0}]);
  list.querySelector('li > details').open = true;
  for (const section of list.querySelectorAll('[data-section]')) section.open=false;
  document.scrollingElement.scrollTop=0;
  document.body.dataset.qa = 'PASS';
} catch (error) { document.body.dataset.qa = 'FAIL:' + error.message; }
})();
`;
const server = createServer((_request, response) => {
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>命令透镜</title><style>${css}</style><main><div id="rule-controls"></div><ol id="records"></ol></main><script>${code}\n${verify}</script></html>`);
});
server.listen(0, "127.0.0.1"); await once(server, "listening");
try {
  for (const width of [320, 600]) {
    const profile = path.join(work, String(width)); await mkdir(profile);
    const args = ["--headless=new", "--disable-gpu", "--in-process-gpu", "--use-angle=swiftshader", "--disable-extensions", "--disable-background-networking", "--no-first-run", "--no-default-browser-check", `--window-size=${width},700`, "--virtual-time-budget=13000", `--user-data-dir=${profile}`, "--dump-dom"];
    if (process.argv.includes("--screenshot") && width === 600) { await mkdir(path.join(root, "docs/images"), { recursive: true }); args.push(`--screenshot=${path.join(root, "docs/images/codex-panel.png")}`); }
    args.push(`http://127.0.0.1:${server.address().port}/`);
    const child = spawn(browser, args, { windowsHide: true, timeout: 20_000 });
    let output = "", errors = ""; child.stdout.on("data", (c) => { output += c; }); child.stderr.on("data", (c) => { errors += c; });
    const [status] = await once(child, "close");
    assert.ok(/data-qa="PASS"/.test(output), `DOM 验证失败（exit ${status}）：${output.match(/data-qa="([^"]+)/)?.[1] ?? errors.slice(-500)}`);
    console.log(`Codex DOM ${width}px：顺序、折叠、字符数、刷新状态及滚动检查通过。`);
  }
} finally { server.close(); }
