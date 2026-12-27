import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, appendFileSync, rmSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

const home = mkdtempSync(join(tmpdir(),"透镜 AG "));
const env = {...process.env,USERPROFILE:home,HOME:home,COMMANDLENS_DATA_DIR:join(home,"data")};
test.after(()=>rmSync(home,{recursive:true,force:true}));
const run = (entry,args,input) => spawnSync(process.execPath,[entry,...args],{env,input,windowsHide:true,encoding:"utf8",timeout:10000});
const install = (...args) => run("integrations/install.mjs",args);
const config = join(home,".gemini/config/mcp_config.json");
const json = p=>JSON.parse(readFileSync(p,"utf8"));
const save = (p,x)=>writeFileSync(p,JSON.stringify(x));
test("AG01 preserve foreign settings, reject conflicts and user edits",()=>{
  mkdirSync(join(home,".gemini/config"),{recursive:true});
  const old = {extra:1,mcpServers:{other:{command:"other"}}};
  save(config,old);
  const setup=()=>install("install","antigravity");
  const remove=()=>install("uninstall","antigravity");
  assert.equal(setup().status,0);
  const saved=json(config);
  assert.deepEqual(saved.mcpServers["command-lens"],{command:process.execPath,args:[resolve("integrations/codex-mcp.mjs"),"--antigravity"]});
  assert.equal(setup().status,0);
  assert.deepEqual(json(config),saved);
  assert.equal(remove().status,0);
  assert.deepEqual(json(config),old);
  save(config,{mcpServers:{"command-lens":{command:"other"}}});
  assert.notEqual(setup().status,0);
  assert.equal(json(config).mcpServers["command-lens"].command,"other");
  writeFileSync(config,"invalid");
  assert.notEqual(setup().status,0);
  assert.equal(readFileSync(config,"utf8"),"invalid");
  save(config,old);
  assert.equal(setup().status,0);
  saved.mcpServers["command-lens"].disabled=true;
  save(config,saved);
  assert.notEqual(remove().status,0);
  assert.deepEqual(json(config),saved);
});
function file(id) {
  const folder=join(home,".gemini/antigravity/brain",id,".system_generated/logs");
  mkdirSync(folder,{recursive:true});
  return join(folder,"transcript_full.jsonl");
}
const stamp=new Date().toISOString();
const line=x=>JSON.stringify({created_at:stamp,...x})+"\n";
const request=(step,...ids)=>line({step_index:step,type:"PLANNER_RESPONSE",content:"PRIVATE",tool_calls:ids.map(id=>({id,name:"run_command",args:{CommandLine:"Get-Process -Id 123",Shell:"powershell.exe"}}))});
const result=(id,code,status="DONE",error)=>line({type:"GENERIC",tool_call_id:id,status,exit_code:code,error});
function panel(sessionId) {
  const input=line({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"read_panel",arguments:{sessionId}}});
  const r=run("integrations/codex-mcp.mjs",["--antigravity"],input);
  assert.equal(r.status,0,r.stderr);
  assert.ok(!r.stdout.includes("PRIVATE"));
  return JSON.parse(r.stdout).result._meta;
}
test("AG05 empty root, unavailable log and retry",()=>{
  mkdirSync(join(home,".gemini/antigravity/brain"),{recursive:true});
  assert.equal(install("clear","antigravity","--all").status,0);
  const log=file("missing-log");
  writeFileSync(log,request(1,"one"));
  assert.equal(panel("missing-log").records.length,1);
  renameSync(log,log+".bak");
  try {
    for (const args of [["--session","missing-log"],["--all"]]) {
      const clear=install("clear","antigravity",...args);
      assert.notEqual(clear.status,0);
      assert.match(clear.stderr,/缺失.*重试/);
    }
  } finally { renameSync(log+".bak",log); }
  assert.equal(install("clear","antigravity","--session","missing-log").status,0);
  assert.deepEqual(panel("missing-log").records,[]);
});

test("AG05 reject incomplete tails before clearing any records",()=>{
  const log=file("tail"), other=file("unaffected");
  writeFileSync(other,request(1,"other"));
  const second=Buffer.from(request(2,"second").replace("123","中文"));
  const prefix=Buffer.from(request(1,"first"));
  writeFileSync(log,Buffer.concat([prefix,second]));
  assert.equal(panel("tail").records.length,2);
  for (const split of [second.length-1,second.indexOf("中")+1]) {
    writeFileSync(log,Buffer.concat([prefix,second.subarray(0,split)]));
    for (const args of [["--session","tail"],["--all"]]) {
      const clear=install("clear","antigravity",...args);
      assert.notEqual(clear.status,0);
      assert.match(clear.stderr,/未完整.*重试/);
    }
    appendFileSync(log,second.subarray(split));
    assert.equal(panel("tail").records.length,2);
    assert.equal(panel("unaffected").records.length,1);
  }
  assert.equal(install("clear","antigravity","--session","tail").status,0);
  assert.deepEqual(panel("tail").records,[]);
  appendFileSync(log,request(3,"third"));
  assert.equal(panel("tail").records.length,1);
});

test("AG02–05 replay, concurrent results, clear and restart",async()=>{
  const a=file("a"),b=file("b");
  writeFileSync(a,request(0,"x","y")+result("y",7)+result("x",0)+request(3,"z")+result("z",undefined,"ERROR","User denied permission")+request(5,"u")+result("u",undefined)+request(7,"v"));
  writeFileSync(b,request(0,"x"));
  const rows=panel("a").records;
  assert.deepEqual(rows.map(r=>[r.status,r.exitCode]),[["成功",0],["失败",7],["已拒绝",null],["结果未知",null],["待确认",null]]);
  assert.match(rows[0].title,/123/);
  assert.equal(panel("b").records.length,1);
  const before=readFileSync(a,"utf8");
  assert.equal(install("clear","antigravity","--session","a").status,0);
  assert.equal(panel("a").records.length,0);
  assert.equal(readFileSync(a,"utf8"),before);
  appendFileSync(a,request(8,"next"));
  assert.equal(panel("a").records.length,1);
  assert.equal(panel("b").records.length,1);
  assert.equal(install("clear","antigravity","--all").status,0);
  assert.equal(panel("b").records.length,0);
});
test("AG02 incremental UTF-8, rotation, concurrent readers and ambiguous input",async()=>{
  const {createObserver}=await import("../integrations/hooks/antigravity.mjs");
  const observer=createObserver(join(home,".gemini/antigravity/brain"));
  const c=file("c");
  const row=request(1,"c","d").replace("123","中文");
  writeFileSync(c,row.slice(0,-4));
  const rows=async()=> (await observer.scan()).events.filter(e=>e.sessionId==="c");
  assert.equal((await rows()).length,0);
  appendFileSync(c,row.slice(-4)+result(undefined,0));
  const [one,two]=await Promise.all([rows(),rows()]);
  assert.deepEqual(one,two);
  assert.equal(one.length,2);
  assert.ok(one.every(r=>r.type==="command.unknown"));
  assert.ok(one[0].rawCommand.includes("中文"));
  writeFileSync(c,request(4,"e")+result("e",null,"CANCELED"));
  assert.equal((await rows())[0].type,"command.unknown");
  renameSync(c,c+".old");
  writeFileSync(c,request(7,"f")+result("f",0));
  assert.equal((await rows())[0].exitCode,0);
  observer.close();
});

test("AG03 unlinked result is inconclusive, later explicit link resolves it", async () => {
  const {createObserver} = await import("../integrations/hooks/antigravity.mjs");
  const observer = createObserver(join(home,".gemini/antigravity/brain"));
  const log = file("isolated");
  const current = async () => (await observer.scan()).events.find(row => row.sessionId === "isolated");
  writeFileSync(log, request(1,"solo") + result(undefined,0));
  assert.equal((await current()).type,"command.unknown");
  appendFileSync(log,result("solo",7));
  assert.equal((await current()).exitCode,7);
  observer.start();
  observer.close();
  assert.deepEqual((await observer.scan()).events,[]);
});

test("AG04 AG05 browser fallback, refresh, session separation, recovery", async t => {
  const log = file("browser");
  writeFileSync(log,request(1,"first"));
  const child = spawn(process.execPath,["integrations/panel.mjs","antigravity"],{env,windowsHide:true});
  t.after(() => child.kill());
  const [chunk] = await once(child.stdout,"data",{signal:AbortSignal.timeout(10000)});
  const url = String(chunk).trim();
  const index = async () => (await fetch(url)).text();
  const records = async id => (await fetch(url+"records?session="+id)).json();
  assert.match(await index(),/session=browser/);
  assert.equal((await records("browser"))[0].status,"待确认");
  appendFileSync(log,result("first",0));
  assert.equal((await records("browser"))[0].status,"成功");
  assert.equal((await records("isolated"))[0].exitCode,7);
  appendFileSync(log,"bad\n");
  assert.match(await index(),/日志读取异常 1 项/);
  writeFileSync(log,request(2,"second"));
  assert.doesNotMatch(await index(),/日志读取异常 1 项/);
  assert.equal(install("clear","antigravity","--session","browser").status,0);
  assert.deepEqual(await records("browser"),[]);
});

test("AG01 U08 rollback when replacing config fails after sidecar creation", () => {
  const target = join(home,"恢复 配置.json");
  save(target,{other:true});
  const stub = "data:text/javascript,"+encodeURIComponent(`
    import io from "node:fs/promises";
    import {syncBuiltinESMExports} from "node:module";
    const rename = io.rename;
    io.rename = (from,to) => {
      if (to === process.argv.at(-1)) throw new Error("test interruption");
      return rename(from,to);
    };
    syncBuiltinESMExports();
  `);
  const args = ["integrations/install.mjs","install","antigravity",target];
  const fail = run("--import",[stub,...args]);
  assert.notEqual(fail.status,0);
  assert.match(fail.stderr,/test interruption/);
  assert.deepEqual(json(target),{other:true});
  assert.throws(()=>json(target+".commandlens.json"),{code:"ENOENT"});
  assert.equal(install(...args.slice(1)).status,0);
  assert.equal(install("uninstall","antigravity",target).status,0);
  assert.deepEqual(json(target),{other:true});
});

for (const action of ["install","uninstall"]) test("AG01 preserve concurrent edits during "+action, () => {
  const target = join(home,action+" concurrent.json");
  save(target,{mcpServers:{keep:{command:"keep"}}});
  if (action==="uninstall") assert.equal(install("install","antigravity",target).status,0);
  const stub = "data:text/javascript,"+encodeURIComponent(`
    import io from "node:fs/promises";
    import {syncBuiltinESMExports} from "node:module";
    const write = io.writeFile;
    const file = process.argv.at(-1);
    io.writeFile = async (path,...args) => {
      await write(path,...args);
      if (path.startsWith(file+".") && path.endsWith(".tmp") && !path.includes(".commandlens.")) {
        const data=JSON.parse(await io.readFile(file,"utf8"));
        delete data.mcpServers.keep;
        data.mcpServers.newuser={command:"new"};
        if(data.mcpServers["command-lens"]) data.mcpServers["command-lens"].disabled=true;
        await write(file,JSON.stringify(data));
      }
    };
    syncBuiltinESMExports();
  `);
  const result=run("--import",[stub,"integrations/install.mjs",action,"antigravity",target]);
  assert.notEqual(result.status,0);
  const servers=json(target).mcpServers;
  assert.equal(servers.newuser.command,"new");
  assert.ok(!servers.keep);
  if(action==="uninstall") assert.equal(servers["command-lens"].disabled,true);
  else assert.throws(()=>json(target+".commandlens.json"),{code:"ENOENT"});
});

test("AG01 concurrent installers preserve the same entry",async()=>{
  const target=join(home,"parallel.json");
  save(target,{extra:true});
  save(target+".commandlens.lock",{pid:2000000000});
  const setup = async () => {
    const child = spawn(process.execPath,["integrations/install.mjs","install","antigravity",target],{env,windowsHide:true});
    let diagnostic = "";
    child.stderr.on("data", chunk => diagnostic += chunk);
    const [code]=await once(child,"close");
    assert.equal(code,0,diagnostic);
  };
  await Promise.all([setup(),setup()]);
  assert.deepEqual(json(target).mcpServers["command-lens"],json(target+".commandlens.json").entry);
  assert.equal(install("uninstall","antigravity",target).status,0);
  assert.deepEqual(json(target),{extra:true});
});

test("AG02 AG05 in-place growth, second observer and independent clear",async t=>{
  const {createObserver}=await import("../integrations/hooks/antigravity.mjs");
  const root=join(home,".gemini/antigravity/brain");
  const observers=[createObserver(root),createObserver(root)];
  t.after(()=>observers.forEach(o=>o.close()));
  const target=file("rewrite");
  const rows=async o=>(await o.scan()).events.filter(e=>e.sessionId==="rewrite");
  writeFileSync(target,request(1,"old"));
  for(const o of observers) assert.equal((await rows(o)).length,1);
  writeFileSync(target,request(2,"new-longer")+result("new-longer",0));
  for(const o of observers) assert.deepEqual((await rows(o)).map(e=>[e.commandId,e.exitCode]),[["2/0/"+stamp,0]]);
  const broken=file("unrelated");
  writeFileSync(broken,"invalid\n");
  t.after(()=>rmSync(broken,{force:true}));
  assert.equal(install("clear","antigravity","--session","rewrite").status,0);
  const previous=process.env.COMMANDLENS_DATA_DIR;
  process.env.COMMANDLENS_DATA_DIR=env.COMMANDLENS_DATA_DIR;
  const {antigravityView}=await import("../integrations/hooks/store.mjs");
  if(previous==null) delete process.env.COMMANDLENS_DATA_DIR;
  else process.env.COMMANDLENS_DATA_DIR=previous;
  for(const o of observers) assert.deepEqual((await antigravityView(o,"rewrite",[])).records,[]);
  appendFileSync(target,request(3,"added"));
  for(const o of observers) assert.equal((await antigravityView(o,"rewrite",[])).records.length,1);
  writeFileSync(target,line({type:"CHANGED_SCHEMA",tool_calls:[{name:"run_command"}]}));
  assert.equal((await observers[0].scan()).issues.unreadable,2);
});

test("AG03 ambiguous step, out-of-order result, late evidence and ordinary access errors", async t => {
  const {createObserver} = await import("../integrations/hooks/antigravity.mjs");
  const observer = createObserver(join(home,".gemini/antigravity/brain"),"pair");
  t.after(()=>observer.close());
  const log = file("pair");
  const rows = async () => (await observer.scan()).events;
  writeFileSync(log,request(1,"a","b")+result("a",0)+line({type:"GENERIC",planner_step_index:1,status:"DONE",exit_code:0}));
  let [a,b] = await rows();
  assert.equal(a.exitCode,0);
  assert.equal(b.exitCode,undefined);
  appendFileSync(log,result("early",7)+request(2,"early")+request(3,"late")+result("late",undefined));
  assert.equal((await rows())[2].exitCode,7);
  appendFileSync(log,result("late",0)+result("late",undefined)+request(4,"file")+result("file",1,"ERROR","Permission denied opening file"));
  const latest=await rows();
  assert.equal(latest[3].exitCode,0);
  assert.equal(latest[4].exitCode,1);
  assert.notEqual(latest[4].toolStatus,"rejected");
  appendFileSync(log,request(5,"wait")+line({type:"GENERIC",name:"read_file",status:"DONE",exit_code:0}));
  assert.equal((await rows()).at(-1).type,"command.submitted");
  appendFileSync(log,line({type:"GENERIC",planner_step_index:1,tool_call_index:1,status:"DONE",exit_code:3}));
  assert.equal((await rows())[1].exitCode,3);
});
