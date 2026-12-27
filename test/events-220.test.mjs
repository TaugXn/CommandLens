import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fromHook } from "../integrations/hooks/events.mjs";
import { createEmptyState, mergeCommandEvent } from "../app/src/core/lifecycle.mjs";

import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { mkdtempSync, rmSync, readdirSync, utimesSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commandRecords, panelRecord } from "../integrations/records.mjs";
import { filePresentation } from "../app/src/core/file-ops.mjs";

const dir = mkdtempSync(join(tmpdir(),"lens-events-"));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
Object.assign(process.env,{HOME:dir,CODEX_HOME:dir,CLAUDE_CONFIG_DIR:dir,COMMANDLENS_DATA_DIR:join(dir,"data")});
const {saveEvent,recentCommands,clearRecords,recentCodexSessions} = await import("../integrations/hooks/store.mjs");
const base = {schemaVersion:1,sessionId:"s",rootSessionId:"s",type:"command.submitted",shell:"bash",rawCommand:"echo ok"};
const now = Date.now();
test("C02 C01 C05 fallback log, mixed events, late hooks",async()=>{
  const transcriptPath = join(dir,"rollout-s.jsonl");
  const rows = ["declined","failed","failed","completed","declined","in_progress"].map((status,i)=>JSON.stringify({
    type:"event_msg",payload:{thread_id:"s",type:i===5?"item_started":"item_completed",started_at_ms:now-100+i,completed_at_ms:now-50+i,
      item:{type:i===5?"FileChange":"CommandExecution",id:String(i),command:["bash","-lc","echo ok"],status,
        changes:{"a.txt":{type:"add",content:"x"}},exit_code:i===2?3:i===4?-1:null}}
  })).join("\n");
  writeFileSync(transcriptPath,rows);
  const hook=commandId=>saveEvent("codex",{...base,commandId,transcriptPath,startedAt:now});
  await hook("1"); await hook("5");
  const read=()=>recentCommands("codex","s",[]);
  const records=await read();
  assert.deepEqual(records.map(r=>[r.status,r.exitCode]),[["rejected",null],["failed",null],["failed",3],["unknown",null],["rejected",null],["running",null]]);
  assert.equal(records[1].endedAt,now-49);
  await saveEvent("codex",{...base,commandId:"5",kind:"file",transcriptPath,startedAt:now,
    rawCommand:"*** Begin Patch\n*** End Patch",fileActions:[]});
  const file = (await read()).find(r=>r.commandId==="5");
  assert.equal(file.status,"running");
  assert.equal(file.fullCommand,"*** Begin Patch\n*** End Patch");
  assert.equal(file.fileActions[0].path,"a.txt");
  await clearRecords("codex","s");
  await hook("new");
  assert.deepEqual((await read()).map(r=>r.commandId),["new"]);
  assert.equal(readFileSync(transcriptPath,"utf8"),rows);
});
test("W01 W02 L01 retention, complete text and missing start",async()=>{
  for(const n of [7999,8000,8001,8100]){
    const event={...base,commandId:String(n),rawCommand:"x".repeat(n),startedAt:now};
    assert.equal(panelRecord(commandRecords("s",[event],[])[0]).commandTruncated,false);
    await saveEvent("claude",event);
    const stored=(await recentCommands("claude","s",[])).find(r=>r.commandId===String(n));
    assert.equal(stored.fullCommand.length,Math.min(8000,n));
    assert.equal(stored.commandTruncated,n>8000);
  }
  const old={...base,commandId:"old",type:"command.unknown",endedAt:now-3000};
  const fresh={...base,commandId:"new",startedAt:now-1000};
  for(let i=0;i<2;i++){
    const rows=commandRecords("s",[fresh,old],[]);
    assert.equal(rows[0].endedAt,now-3000);
    assert.equal(rows.at(-1).commandId,"new");
  }
});
test("C04 relative paths use host directory",()=>{
  for(const cwd of ["/work","C:/work","//server/share/work"]){
    const view=filePresentation([{action:"move",path:"a.txt",targetPath:cwd+"/b.txt"}],false,cwd);
    assert.match(view.summary,/重命名/);
    assert.doesNotMatch(view.summary,/移动/);
  }
});
test("H01 H02 A04 delayed events and child polling",async t=>{
  registerHooks({resolve(s,c,n){return s.includes('sdk/app-contract')?{shortCircuit:true,url:'data:text/javascript,export const defineApp=x=>x'}:n(s,c)}})
  const routes={},set=(k,v)=>routes[k]=v;let emit,saved
  const sdk={dataDir:dir,storage:{global:{get:async()=>saved,set:async(k,v)=>saved=v}},capabilities:{get:async()=>({capabilities:[{capability:'app/sessions.read',status:'always'}]})},tasks:{list:async()=>[{type:'subagent',taskId:'task',parentSessionId:'A',parentSessionPath:'/A',metadata:{sessionId:'C',sessionPath:'/C'}}]},routes:{register:f=>f({get:set,post:set})},bus:{subscribe:f=>{emit=f;return {}},request:async(k,{sessionId})=>({session:{sessionId,path:'/'+sessionId}})},logger:{info(){},warn(){},error(){}}}
  await (await import('../app/index.js')).default(sdk)
  const req=(k,id='A')=>routes['/'+k]({json:x=>x,req:{json:async()=>({sessionId:id}),query:()=>undefined}})
  const send=(phase,p='A',id='one',exec={},args)=>emit({type:'tool_execution_'+phase,toolName:'exec_command',toolCallId:id,args:args??(phase==='start'?{cmd:'sample'}:undefined),[phase==='update'?'partialResult':'result']:{details:{execCommand:exec}}},'/'+p)
  const show=async(id='A')=>{await req('bind',id);return (await req('snapshot')).records}
  await req('bind');
  const listTasks = sdk.tasks.list;
  sdk.tasks.list = async()=>{ throw new Error("private task data"); };
  await req("bind");
  const notice = (await req("snapshot")).trackingNotice;
  assert.match(notice,/任务列表暂时无法读取/);
  assert.doesNotMatch(notice,/权限|private/);
  send("start","C","during-outage");
  sdk.tasks.list = listTasks;
  const now = Date.now;
  t.mock.method(Date,"now",()=>now()+15001);
  await req("bind");
  const recovered = await req("snapshot");
  assert.equal(recovered.trackingNotice,null);
  assert.equal(recovered.records[0].commandId,"during-outage");
  await req("clear");
  for (const clear of ["clear-session","clear"]) {
    send("start","C","reuse");
    await show();
    await req(clear);
    send("end","C","reuse",{exitCode:7,stdout:"old"});
    assert.deepEqual(await show(),[]);
    send("start","C","reuse",{}, {cmd:"fresh"});
    const [fresh]=await show();
    assert.deepEqual([fresh.command,fresh.status,fresh.output,fresh.exitCode],["fresh","pending","",null]);
    send("end","C","reuse",{exitCode:0,stdout:"new"});
    const [done]=await show();
    assert.deepEqual([done.status,done.output,done.exitCode],["succeeded","new",0]);
    await req("clear");
    await show();
  }
  for(const who of ['A','C']) send('start',who);
  send('end','C','one',{exitCode:2});
  assert.equal((await show()).length,2);
  for(const clear of ['clear-session','clear']){
    await req(clear);
    send('update','A','one',{processId:'17',stdout:'late'});
    send('end','A','one',{exitCode:0,stdout:'final'});
    assert.deepEqual(await show(),[]);
    assert.equal(saved.records.length,0);
    send('start','A','one',{}, {cmd:'new'});
    const fresh = (await show())[0];
    assert.deepEqual([fresh.command,fresh.status,fresh.output,fresh.exitCode],["new","pending","",null]);
    send("end","A","one",{exitCode:0,stdout:"current"});
    assert.equal((await show())[0].exitCode,0);
  }
  await show('B');
  send('start','A','other');
  send('update','A','other',{processId:'18'});
  assert.deepEqual(await show('B'),[]);
  assert.equal((await show()).length,1);
  await req('clear');await req('bind');send('start','C','direct');for(const [i,p] of [['one','7'],['two','8']]){
  send('start','C',i);send('end','C',i,{processId:p,stdout:'head'})
  emit({type:'tool_execution_start',toolName:'write_stdin',toolCallId:'stdin'+i,args:{process_id:p}},'/C')}
  await show()
  const finish=i=>emit({type:'tool_execution_end',toolName:'write_stdin',toolCallId:'stdin'+i,result:{details:{execCommand:{exitCode:4,stdout:'tail'}}}},'/C')
  finish('one');await show();sdk.tasks.list=async()=>[];await show();finish('two');finish('two');
  const row=(await show()).find(r=>r.commandId==='two');
  assert.equal(row.exitCode,4);
  assert.equal(row.output,'headtail');
});

test("W02 hide expired hooks immediately and remove them on the next write", async () => {
  const folder = join(dir, "data", "claude");
  const event = {...base, sessionId:"expiry", rootSessionId:"expiry", commandId:"old", startedAt:now};
  await saveEvent("claude", event);
  const old = readdirSync(folder).find(name => name.endsWith(".json") &&
    JSON.parse(readFileSync(join(folder,name))).sessionId === event.sessionId);
  const expired = new Date(now - 8*86400000);
  utimesSync(join(folder,old), expired, expired);
  assert.equal((await recentCommands("claude",event.sessionId,[])).length,0);
  assert.ok(readdirSync(folder).includes(old));
  await saveEvent("claude", {...event,commandId:"new"});
  assert.ok(!readdirSync(folder).includes(old));
  assert.equal((await recentCommands("claude",event.sessionId,[])).length,1);
});

test("C02 unavailable external log restored under default discovery", async () => {
  const sessionId = "restored";
  const row = {...base,sessionId,rootSessionId:sessionId,commandId:"old",startedAt:now-1000};
  await saveEvent("codex",{...row,transcriptPath:join(dir,"rollout-restored.jsonl")});
  await clearRecords("codex",sessionId);
  const discover = async () => [{sessionId,events:[row]}];
  assert.deepEqual(await recentCommands("codex",sessionId,[],discover),[]);
  assert.ok(!(await recentCodexSessions(discover)).some(s => s.id === sessionId));
});

test("H03 prefer unique active process and reject ambiguous reuse", async () => {
  const {findProcessRecord} = await import("../app/src/core/lifecycle.mjs");
  const old = {sessionId:"s",processId:"17",status:"succeeded"};
  const live = {...old,status:"running"};
  assert.equal(findProcessRecord([old,live],"s","17"),live);
  assert.equal(findProcessRecord([live,{...live}],"s","17"),null);
});

test("T01 preserve evidence for DSH result ordering and early or late exit", async () => {
  const {fromDsh} = await import("../integrations/dsh/events.mjs");
  const call = {type:"tool/call",data:{name:"bash",callId:"x",arguments:'{"command":"echo ok"}'}};
  const result = {type:"tool/result",data:{message:{source:{callId:"x"},content:[]}}};
  const exit = {type:"plugin:command-lens/exit",data:{callId:"x",exitCode:7}};
  const read = (...events) => fromDsh("s",events.map(event=>({event})));
  assert.equal(read(result,call)[0].type,"command.submitted");
  for (const items of [[exit,call,result],[call,result,exit]]) {
    assert.equal(read(...items).at(-1).exitCode,7);
  }
  assert.equal(read(call,result).at(-1).type,"command.unknown");
});

function freshPanel(id) {
  const input = JSON.stringify({jsonrpc:"2.0", id:1, method:"tools/call",
    params:{name:"read_panel",arguments:{sessionId:id}}}) + "\n";
  const run = spawnSync(process.execPath,["integrations/codex-mcp.mjs"],{input,encoding:"utf8",windowsHide:true,timeout:10000});
  assert.equal(run.status,0,run.stderr);
  return JSON.parse(run.stdout).result._meta;
}

for (const mode of ["half","missing","empty"]) test("C02 restored external log and late Post " + mode,async () => {
  const id = "restore-" + mode;
  const transcriptPath = join(dir,"rollout-"+id+".jsonl");
  const event = {...base,sessionId:id,rootSessionId:id,transcriptPath,startedAt:now-10000};
  const log = JSON.stringify({type:"event_msg",payload:{type:"item_completed",thread_id:id,
    started_at_ms:now-9000,completed_at_ms:now-8000,
    item:{id:"native",type:"CommandExecution",command:["bash","-lc","echo old"],status:"completed",exit_code:0}}})+"\n";
  writeFileSync(transcriptPath,log);
  await saveEvent("codex",{...event,commandId:"pointer"});
  assert.equal(freshPanel(id).records.length,2);
  if (mode==="missing") rmSync(transcriptPath);
  else writeFileSync(transcriptPath,mode==="half" ? log.slice(0,-9) : "");
  await clearRecords("codex",mode==="half" ? undefined : id);
  writeFileSync(transcriptPath,log);
  await saveEvent("codex",{...event,commandId:"native",type:"command.exited",startedAt:undefined,endedAt:Date.now(),exitCode:0});
  const hidden = freshPanel(id);
  assert.ok(!hidden.sessions.some(s=>s.id===id));
  assert.deepEqual(hidden.records,[]);
  const next = {...event,commandId:"new",rawCommand:"echo new",startedAt:Date.now()+1};
  await saveEvent("codex",next);
  await saveEvent("codex",{...next,startedAt:undefined,type:"command.exited",exitCode:7,endedAt:Date.now()+2});
  assert.deepEqual(freshPanel(id).records.map(r=>[r.command,r.exitCode]),[["echo new",7]]);
  assert.equal(readFileSync(transcriptPath,"utf8"),log);
});

test("C02 clearing one session ignores damage elsewhere",async t=>{
  const folder = join(dir,"sessions");
  mkdirSync(folder,{recursive:true});
  const bad = join(folder,"rollout-unrelated.jsonl");
  writeFileSync(bad,"broken\n");
  t.after(()=>rmSync(bad));
  await saveEvent("codex",{...base,commandId:"healthy",startedAt:now});
  await clearRecords("codex","s");
  assert.deepEqual(await recentCommands("codex","s",[]),[]);
});

test("H01 same child and invocation IDs remain independent across roots", () => {
  const state = createEmptyState();
  for (const rootSessionId of ["A","B"]) {
    mergeCommandEvent(state,{...base,rootSessionId,commandId:"shared",rawCommand:rootSessionId});
  }
  mergeCommandEvent(state,{...base,rootSessionId:"B",commandId:"shared",type:"command.exited",exitCode:3});
  assert.deepEqual(state.records.map(r=>[r.command,r.exitCode]),[["A",null],["B",3]]);
});

test("W01 historical output cleanup preserves command across processes",async () => {
  const id="historic", folder=join(dir,"data","codex");
  const event={...base,sessionId:id,rootSessionId:id,commandId:"long",startedAt:now};
  await saveEvent("codex",event);
  const file=join(folder,readdirSync(folder).find(name=>name.endsWith(".start.json") &&
    JSON.parse(readFileSync(join(folder,name))).sessionId===id));
  const original={...event,rawCommand:"echo "+"a".repeat(8095),output:"z".repeat(501)};
  writeFileSync(file,JSON.stringify(original));
  for (let i=0;i<2;i++) {
    const [record]=freshPanel(id).records;
    assert.equal(record.command.length,8100);
    assert.equal(record.commandTruncated,false);
    const saved=JSON.parse(readFileSync(file));
    assert.equal(saved.rawCommand,original.rawCommand);
    assert.equal(saved.output.length,500);
    assert.equal(saved.startedAt,now);
  }
});

test("W01 long Claude input has an explicit title and safe Unicode boundary",async () => {
  const command="x".repeat(7999)+"🌟";
  const event=fromHook("claude",{session_id:"long",tool_use_id:"cl",hook_event_name:"PreToolUse",
    tool_name:"Bash",tool_input:{command}});
  await saveEvent("claude",event);
  const row=panelRecord((await recentCommands("claude","long",[]))[0]);
  assert.ok(row.commandTruncated && row.command.isWellFormed());
  assert.match(row.title,/不完整|截断/);
  assert.ok(row.summary);
  const state=createEmptyState();
  mergeCommandEvent(state,event);
  assert.ok(state.records[0].command.isWellFormed());
  assert.ok(state.records[0].commandTruncated);
});

test("C01 completed unknown, strong failures and coherent Post evidence",async()=>{
  const sessionId="conflict", transcriptPath=join(dir,"rollout-conflict.jsonl");
  const row=(id,status,exit_code,type="item_completed")=>JSON.stringify({
    type:"event_msg",payload:{thread_id:sessionId,type,started_at_ms:now-100,completed_at_ms:now-50,
      item:{id,type:"CommandExecution",command:["bash","-lc","echo old"],status,exit_code,aggregated_output:"native"}}});
  writeFileSync(transcriptPath,[row("a","completed",null),row("a","in_progress",null,"item_started"),
    row("b","failed",0),row("c","failed",7),row("d","completed",0),row("d","in_progress",-1)].join("\n"));
  await saveEvent("codex",{...base,sessionId,rootSessionId:sessionId,transcriptPath,commandId:"c",
    type:"command.exited",exitCode:0,endedAt:now,output:"post"});
  const rows=await recentCommands("codex",sessionId,[]);
  const find=id=>rows.find(e=>e.commandId===id);
  assert.equal(find("a").status,"unknown");
  assert.equal(find("a").endedAt,now-50);
  assert.equal(find("b").status,"failed");
  assert.equal(find("b").exitCode,null);
  assert.deepEqual([find("c").status,find("c").output,find("c").endedAt],["succeeded","post",now]);
  assert.equal(find("d").status,"succeeded");
});

test("C04 ambiguous folders do not imply a move or a rename",()=>{
  for(const [path,targetPath,cwd] of [["a","/work/b",""],["a","C:/work/b",""],["a","/work/b","C:/work"]]){
    const view=filePresentation([{action:"move",path,targetPath}],false,cwd);
    assert.doesNotMatch(view.summary,/移动|重命名/);
    assert.ok(view.items[0].description.includes(targetPath));
  }
});

test("H03 ended unknown process and T01 missing call data",async()=>{
  const {findProcessRecord}=await import("../app/src/core/lifecycle.mjs");
  const live={sessionId:"s",processId:"1",status:"running"};
  assert.equal(findProcessRecord([{...live,status:"unknown",endedAt:now},live],"s","1"),live);
  const {fromDsh}=await import("../integrations/dsh/events.mjs");
  assert.deepEqual(fromDsh("s",[{event:{type:"tool/call",data:null}}]),[]);
});

test("C05 file Post survives a weaker native record",async()=>{
  const session_id="post-file", transcript_path=join(dir,"rollout-post-file.jsonl");
  const patch="*** Begin Patch\n*** Add File: a.txt\n+x\n*** End Patch";
  const rows=[];
  for (const [tool_use_id,status] of [["a","failed"],["b","declined"],["c","completed"]]) {
    const input={session_id,tool_use_id,transcript_path,tool_name:"apply_patch",tool_input:{input:patch}};
    await saveEvent("codex",fromHook("codex",{...input,hook_event_name:"PreToolUse"},now-100));
    await saveEvent("codex",fromHook("codex",{...input,hook_event_name:"PostToolUse",tool_response:{status,output:"post "+status}},now));
    rows.push(JSON.stringify({type:"event_msg",payload:{thread_id:session_id,type:"item_started",started_at_ms:now-100,
      item:{type:"FileChange",id:tool_use_id,status:"in_progress",changes:{"a.txt":{type:"add",content:"x"}}}}}));
  }
  writeFileSync(transcript_path,rows.join("\n")+"\n");
  const records=await recentCommands("codex",session_id,[]);
  assert.equal(records.length,3);
  for (const [id,state,output] of [["a","failed","failed"],["b","rejected","declined"],["c","succeeded","completed"]]) {
    const row=records.find(r=>r.commandId===id);
    assert.deepEqual([row.status,row.output,row.endedAt,row.fullCommand,row.fileActions[0].path],[state,"post "+output,now,patch,"a.txt"]);
  }
});

test("W01 native completion retains host truncation",async()=>{
  const sessionId="partial-native", transcriptPath=join(dir,"rollout-partial-native.jsonl");
  const rawCommand="echo "+"x".repeat(8095);
  await saveEvent("codex",{...base,sessionId,rootSessionId:sessionId,transcriptPath,commandId:"clip",rawCommand,startedAt:now});
  writeFileSync(transcriptPath,JSON.stringify({type:"event_msg",payload:{thread_id:sessionId,type:"item_completed",started_at_ms:now,
    item:{type:"CommandExecution",id:"clip",command:["bash","-lc",rawCommand],command_truncated:true,status:"completed",exit_code:0}}})+"\n");
  const row=panelRecord((await recentCommands("codex",sessionId,[]))[0]);
  assert.equal(row.command.length,8100);
  assert.equal(row.commandTruncated,true);
  assert.match(row.summary,/不完整/);
});
