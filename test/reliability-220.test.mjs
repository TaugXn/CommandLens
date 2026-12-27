import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, utimesSync, renameSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { verifyClient, verifyBundle, dshClient, dshDictionary } from "../scripts/build-dsh.mjs";
import { codexTranscripts } from "../integrations/hooks/codex-transcript.mjs";
import { syncBuiltinESMExports } from "node:module";
import files from "node:fs";
import io from "node:fs/promises";
import child from "node:child_process";

const root = mkdtempSync(join(tmpdir(), "lens-reliability-"));
process.env.CODEX_HOME = root;
test.after(() => rmSync(root, { recursive:true, force:true }));

test("A03 reject missing and reordered functions", async () => {
  const code = await dshClient();
  assert.throws(() => verifyBundle(code, ["sidebarPlugin","titleParts"]), /顺序/);
  assert.throws(() => verifyBundle(code, ["missing"]), /缺失/);
  for (const name of ["scriptOperation","parseBash","mergeCommandEvent","mountProgramUpdates","renderCommandBox"])
    assert.throws(() => verifyClient(code.replace("function "+name+"(","function missing(")), /缺失/);
  assert.throws(() => verifyClient(code.replace("function parseBash(","function swapped(").replace("function tarToOutput(","function parseBash(").replace("function swapped(","function tarToOutput(")), /顺序/);
  assert.match(await dshDictionary(), /export function createRuleFiles/);
});

test("P02 A04 invalidation, partial writes and read recovery", async () => {
  const dir = join(root, "sessions");
  mkdirSync(dir);
  const file = join(dir, "rollout-a.jsonl");
  const line = (id, cwd) => JSON.stringify({type:"session_meta", payload:{id,cwd}}) + "\n";
  const time = new Date();
  const load = async () => (await codexTranscripts("a")).find(x => x.sessionId === "a")?.workdir;
  writeFileSync(file, line("a","one"));
  utimesSync(file,time,time);
  assert.equal(await load(),"one");
  renameSync(file,file+".old");
  writeFileSync(file,line("a","two"));
  utimesSync(file,time,time);
  assert.equal(await load(),"two");
  writeFileSync(file,line("a","abc").slice(0,-4));
  const issues = {};
  await codexTranscripts("a",issues);
  assert.deepEqual(issues,{unreadable:1});
  appendFileSync(file,line("a","abc").slice(-4));
  assert.equal(await load(),"abc");
  writeFileSync(join(dir,"rollout-b.jsonl"),line("b","good"));
  writeFileSync(file,"bad");
  const warnings = {};
  assert.deepEqual((await codexTranscripts("a",warnings)).map(s=>s.sessionId),["b"]);
  assert.deepEqual(warnings,{unreadable:1});
  rmSync(file);
  const recovered = {};
  await codexTranscripts("b",recovered);
  assert.deepEqual(recovered,{});
});

test("A05 reuse, timeout, delayed readiness and failed start", {skip:process.platform!=="win32"}, async t => {
  const config = join(root,"service.json");
  writeFileSync(config,JSON.stringify({port:22222,token:"a".repeat(48)}));
  let states = [204], calls = 0, code = "ETIMEDOUT";
  t.mock.method(globalThis,"fetch", async () => ({status:states.shift()}));
  const original = child.execFileSync;
  child.execFileSync = (_,args,options) => {
    calls++;
    assert.equal(options.timeout,15000);
    throw Object.assign(new Error(code),{code});
  };
  syncBuiltinESMExports();
  try {
    const {installPanelService} = await import("../integrations/panel-service.mjs");
    const address = await installPanelService(config);
    assert.equal(calls,0);
    states = [503,204];
    assert.equal(await installPanelService(config),address);
    await assert.rejects(installPanelService(config),/超时/);
    code = "EACCES";
    await assert.rejects(installPanelService(config),/EACCES/);
    assert.equal(calls,3);
  } finally {
    child.execFileSync = original;
    syncBuiltinESMExports();
  }
});

test("P02 400 to 401, reverse order, selected session and transient read failure", async () => {
  const dir = join(root, "sessions");
  mkdirSync(dir,{recursive:true});
  rmSync(join(dir,"rollout-b.jsonl"),{force:true});
  const add = id => writeFileSync(join(dir,"rollout-"+id+".jsonl"),
    JSON.stringify({type:"session_meta",payload:{id}})+"\n");
  for (let i=0;i<400;i++) add("s"+i);
  const original = files.createReadStream;
  const list = io.readdir;
  let opens = 0, reverse = false, deny = false;
  io.readdir = async (...args) => {
    const entries = await list(...args);
    return reverse ? entries.reverse() : entries;
  };
  files.createReadStream = (file,...args) => {
    opens++;
    if (deny && file.endsWith("-other.jsonl")) throw Object.assign(new Error("fixture"),{code:"EACCES"});
    return original(file,...args);
  };
  syncBuiltinESMExports();
  try {
    const scan = async (id,count,expected) => {
      opens = 0;
      const issues = {};
      assert.equal((await codexTranscripts(id,issues)).length,count);
      assert.equal(opens,expected);
      return issues;
    };
    await scan("s0",400,400);
    await scan("s0",400,0);
    add("other");
    deny = true;
    assert.deepEqual(await scan("other",400,1),{denied:1});
    deny = false;
    assert.deepEqual(await scan("other",401,1),{});
    reverse = true;
    await scan("other",401,1);
    await scan("s0",401,1);
    await scan("s0",401,1);
  } finally {
    files.createReadStream = original;
    io.readdir = list;
    syncBuiltinESMExports();
  }
});

test("P02 cancelled stream never publishes partial data and can recover",async ()=>{
  const { Readable } = await import("node:stream");
  const dir = mkdtempSync(join(root,"abort-"));
  const previous = process.env.CODEX_HOME;
  process.env.CODEX_HOME = dir;
  mkdirSync(join(dir,"sessions"));
  const line = JSON.stringify({type:"session_meta",payload:{id:"a",cwd:"complete"}})+"\n";
  writeFileSync(join(dir,"sessions","rollout-a.jsonl"),line);
  const original = files.createReadStream;
  files.createReadStream = ()=>Readable.from((async function*(){
    yield line.replace("complete","partial");
    throw Object.assign(new Error("cancelled"),{code:"ABORT_ERR"});
  })());
  syncBuiltinESMExports();
  try {
    const issues = {};
    assert.deepEqual(await codexTranscripts("a",issues),[]);
    assert.deepEqual(issues,{unreadable:1});
  } finally {
    files.createReadStream = original;
    syncBuiltinESMExports();
    process.env.CODEX_HOME = previous;
  }
  process.env.CODEX_HOME = dir;
  try { assert.equal((await codexTranscripts("a"))[0].workdir,"complete"); }
  finally { process.env.CODEX_HOME = previous; }
});

test("P02 32 MiB cache budget bypasses oversize and evicts for selection",async ()=>{
  const dir = mkdtempSync(join(root,"budget-"));
  const previous = process.env.CODEX_HOME;
  process.env.CODEX_HOME = dir;
  mkdirSync(join(dir,"sessions"));
  const add = (id,mib)=>writeFileSync(join(dir,"sessions","rollout-"+id+".jsonl"),
    JSON.stringify({type:"session_meta",payload:{id,cwd:"a".repeat(mib*1024*1024)}})+"\n");
  const original = files.createReadStream;
  let opens = [];
  files.createReadStream = (file,...args)=>{
    opens.push(file.split("rollout-").at(-1));
    return original(file,...args);
  };
  syncBuiltinESMExports();
  try {
    add("a",8);
    add("b",8);
    await codexTranscripts("a");
    opens = [];
    await codexTranscripts("a");
    assert.deepEqual(opens,["b.jsonl"]);
    await codexTranscripts("b");
    add("huge",17);
    for(let i=0;i<2;i++){
      opens = [];
      assert.equal((await codexTranscripts("huge")).length,3);
      assert.deepEqual(opens.sort(),["a.jsonl","huge.jsonl"]);
    }
  } finally {
    files.createReadStream = original;
    syncBuiltinESMExports();
    process.env.CODEX_HOME = previous;
  }
});
