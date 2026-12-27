import {createHash} from 'node:crypto'
import fs from 'node:fs'
import f from 'node:fs/promises'
import {syncBuiltinESMExports} from 'node:module'
import {spawnSync} from 'node:child_process'
import {normalize} from 'node:path'
import {Readable} from 'node:stream'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {performance as p} from 'node:perf_hooks'
const [,,mode,N,L]=process.argv,n=+N,l=+L
const root=fs.mkdtempSync(tmpdir()+'/lens-')
Object.assign(process.env,{HOME:root,CLAUDE_CONFIG_DIR:root+'/claude',CODEX_HOME:root,COMMANDLENS_DATA_DIR:root+'/data'})
process.on('exit',()=>fs.rmSync(root,{recursive:true,force:true}))
const now=Number(process.env.BENCH_NOW)||Date.now(), log=console.error, ms=x=>+x.toFixed(2)
if(!mode){
 log(process.version,process.platform,process.arch)
 for(const a of [['base',0,1],...[399,400,401,800].map(i=>['base',i,1]),['base',2000,1],['base',2,1500],['extra',0,0]]){
 const r=spawnSync(process.execPath,['--max-old-space-size=192',process.argv[1],...a],{stdio:'inherit',timeout:120000})
 assert.equal(r.status,0)
 }
}else if(mode==='extra'){
 const {fromDsh}=await import('../integrations/dsh/events.mjs')
 const {commandRecords}=await import('../integrations/records.mjs')
 const rules=[]
 for(const count of [100,400,800]){
 const entries=Array.from({length:count},(_,i)=>[{type:'tool/call',data:{callId:String(i),name:'bash',arguments:'{"command":"echo ok"}'}},{type:'tool/result',data:{message:{source:{callId:String(i)},content:[]}}}].map(event=>({event:{...event,time:now-count+i}}))).flat()
 const times=[]
 for(let j=0;j<6;j++){
 const t=p.now(),ev=fromDsh('s',entries),u=p.now(),rows=commandRecords('s',ev,rules)
 times.push([ms(u-t),ms(p.now()-t)])
 assert.equal(rows.length,Math.min(400,count))
 }
 log('DSH',count,JSON.stringify(times))
 }
 const {createEmptyState,mergeCommandEvent}=await import('../app/src/core/lifecycle.mjs')
 const code=fs.readFileSync('app/index.js','utf8')
 const extract=name=>code.match(new RegExp('  (?:async )?function '+name+'[(][^]*?\\n  }'))[0]
 const make=Function('state','storage','mergeCommandEvent','let persistQueue=Promise.resolve(),persistenceWarning,identityByPath=new Map(),identityById=new Map();'+['schedulePersist','pruneBindings','applyNormalized'].map(extract).join('\n')+';return applyNormalized')
 for(const count of [10,400])for(const delay of [0,5]){
 const times=[]
 for(let j=0;j<6;j++){
 const state=createEmptyState(),ev={schemaVersion:1,sessionId:'s',rootSessionId:'s',rawCommand:'echo ok',startedAt:now}
 for(let i=0;i<count;i++)mergeCommandEvent(state,{...ev,type:'command.submitted',commandId:String(i)})
 let writes=0,bytes=0
 const apply=make(state,{async set(k,v){writes++;bytes+=Buffer.byteLength(JSON.stringify(v));if(delay)await new Promise(r=>setTimeout(r,delay))}},mergeCommandEvent)
 const t=p.now()
 for(let i=0;i<20;i++)await apply({...ev,type:'command.output',commandId:'0',output:'x',outputMode:'append'})
 times.push(ms(p.now()-t));assert.equal(writes,20)
 if(j===5)log('Hana',count,delay,bytes,JSON.stringify(times))
 }
 }
}else{
 const dir=root+'/sessions'
 fs.mkdirSync(dir)
 function line(i){return JSON.stringify({type:'event_msg',payload:{thread_id:'s0',type:'item_completed',started_at_ms:now-2000+i,completed_at_ms:now-1999+i,item:{type:'CommandExecution',id:'c'+i,command:['pwsh.exe','-Command','echo ok'],status:'completed',exit_code:0,aggregated_output:'x'.repeat(l>1?1024:32)}}})+'\n'}
 const body=Array.from({length:l},(_,i)=>line(i)).join('')
 for(let i=0;i<n;i++)fs.writeFileSync(dir+'/rollout-s'+i+'.jsonl',JSON.stringify({type:'session_meta',payload:{id:'s'+i}})+'\n'+body.replaceAll('"thread_id":"s0"','"thread_id":"s'+i+'"'))
 let scans=0,stats=0,markers=0,opens=0,bytes=0
 for(const key of ['stat','readdir']){
 const orig=f[key];f[key]=(path,...a)=>{if(normalize(path)===normalize(dir))scans++;else if(String(path).endsWith('.jsonl'))stats++;else if(String(path).endsWith('.cleared'))markers++;return orig(path,...a)}
 }
 const read=fs.createReadStream
 fs.createReadStream=(path,...a)=>{const s=read(path,...a);if(String(path).endsWith('.jsonl')){opens++;s.on('end',()=>bytes+=s.bytesRead)}return s}
 syncBuiltinESMExports()
 let resume,t,cpu,id=0,prev
 const steps=['cold','prime','warm','warm','warm','warm','warm','list',...(n>0?['append']:[])]
 Object.defineProperty(process,'stdin',{value:Readable.from((async function*(){
 for(const step of steps){
 if(step==='append')fs.appendFileSync(dir+'/rollout-s0.jsonl',line(l))
 scans=stats=markers=opens=bytes=0
 cpu=process.cpuUsage();t=p.now()
 const done=new Promise(r=>resume=r)
 yield JSON.stringify({jsonrpc:'2.0',id:id++,method:'tools/call',params:{name:'read_panel',arguments:step==='list'?{}:{sessionId:'s0'}}})+'\n'
 await done
 }
 })(),{objectMode:false})})
 process.stdout.write=str=>{
 const dt=ms(p.now()-t),u=process.cpuUsage(cpu),o=JSON.parse(str),step=steps[o.id]
 const {sessions,records}=o.result._meta
 log(mode,n,l,step,scans,stats,markers,opens,bytes,dt,ms((u.user+u.system)/1000),process.resourceUsage().maxRSS,sessions.length,records.length)
 assert.equal(sessions.length,n);assert.equal(records.length,step==='list'||!n?0:Math.min(l+Number(step==='append'),400))
 if(l===1500 && step!=='list')assert.ok(records.every(record=>record.output==='x'.repeat(500)))
 const fingerprint=createHash('sha256').update(JSON.stringify({sessions,records})).digest('hex')
 log('sha256',step,fingerprint)
 if(step==='warm')assert.deepEqual({sessions,records},prev)
 prev={sessions,records};resume();return true}
 await import('../integrations/codex-mcp.mjs')
}
