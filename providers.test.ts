import test from 'node:test'
import assert from 'node:assert/strict'
import {endpoint,ticketOnly,configuredModel} from './providers.ts'
const ticket={Ticket:{Title:'Export preview',Definition:{Description:'预览导出',Acceptance:[{Text:'导出应该很快',secret:'private'}]},internal:'private'}}
test('only approved ticket fields cross provider boundary',()=>{
 assert.ok(!ticketOnly(ticket).includes('private'))
 assert.throws(()=>ticketOnly({...ticket,Specs:[]}))
 assert.throws(()=>endpoint('http://example.org/v1'))
 assert.throws(()=>endpoint('https://user:pass@example.org/v1'))
 assert.equal(endpoint('http://localhost:8080/v1/'),'http://localhost:8080/v1')
})
test('new isolated Codex review',{skip:!process.env.WA_CODEX_TEST},async()=>{
 const llm=configuredModel(()=>{throw Error()})
 assert.equal(llm.provider,'codex')
 assert.ok((await llm.health()).ready)
 const report=await llm.review(ticket)
 assert.ok(report.evidence.length)
 console.log(report.issues[0]?.slice(0,100))
})
import {createServer} from 'node:http'
import {execFile} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
test('OpenAI loopback discovery and scoped review',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'wa-test-'))
 const server=createServer(async(req,res)=>{
   let data=''
   for await(const chunk of req)data+=chunk
   if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'demo'}]}))
   assert.equal(req.url,'/v1/chat/completions')
   assert.equal(JSON.parse(data).model,'demo')
   assert.ok(!data.includes('private'))
   const content=JSON.stringify({issues:[],impact:[],evidence:['预览导出'],suggestions:[],unverified:[]})
   res.end(JSON.stringify({choices:[{message:{content}}]}))
 })
 t.after(()=>{server.close();rmSync(dir,{recursive:true,force:true})})
 await new Promise<void>(ok=>server.listen(0,'127.0.0.1',ok))
 const base='http://127.0.0.1:'+server.address().port+'/v1'
 const env={...process.env,WITCHUP_ASSISTANT_HOME:dir}
 const run=(args:string[])=>new Promise<any>((ok,fail)=>{
   const child=execFile(process.execPath,args,{env},(err,out)=>err?fail(err):ok(JSON.parse(out)))
   child.stdin.end(JSON.stringify({base,model:'demo',provider:'openai'}))
 })
 assert.deepEqual(await run(['assistant.ts','models']),{models:['demo']})
 assert.deepEqual(await run(['assistant.ts','configure']),{saved:true})
 const out=await run(['--input-type=module','-e',"import {configuredModel} from './providers.ts';const llm=configuredModel(()=>{});console.log(JSON.stringify(await llm.review("+JSON.stringify(ticket)+")))"])
 assert.deepEqual(out.evidence,['预览导出'])
})
