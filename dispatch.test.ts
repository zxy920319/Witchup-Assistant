import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdtempSync,rmSync} from 'node:fs'
import {processOffer,replaceCode} from './dispatch.ts'
test('ordinary edits can remove obsolete code without removing the file',()=>{
  const proposal=JSON.stringify({find:'old()',replace:''})
  assert.equal(replaceCode('old()\nkeep()',proposal),'\nkeep()')
  assert.throws(()=>replaceCode('old()',proposal))
  assert.throws(()=>replaceCode('old()old()',proposal))
})
for(const mode of ['ok','lost','stop','changed','failure','entryError']){
  test('dispatch '+mode,async t=>{
    const dir=mkdtempSync(join(tmpdir(),'wa-dispatch-'))
    t.after(()=>rmSync(dir,{recursive:true,force:true}))
    const control=new AbortController()
    const config={project:'p',device:'d',repo:'repo',remote:'remote',target:'main'}
    const offer={request:randomUUID(),ticket:'t',snapshot:'s',version:3}
    const events:any[]=[]
    const hub={development:async(op:string,data?:object)=>{
      if(op==='reserve')return offer
      events.push(data)
      return {ok:true}
    }}
    let started=false,launches=0
    const cli=async(_:any,action:string)=>{
      if(action==='start')started=true
      return {context:{ready:true,leaf:true,ticket:{title:'private'},repository:{canonical_url:'remote',integration_branch:'main'}},
        execution_id:started?'e':undefined,assigned_to_caller:true,state:started?'in_progress':'todo',
        snapshot_id:mode==='changed'?'other':'s',row_version:3,device_id:'d',ticket_id:'t'}
    }
    const worker=async(_:string,action:string)=>{
      if(action==='launch'){launches++;if(mode==='stop')control.abort();return {session:'id'}}
      if(mode==='lost'||action==='read'&&mode==='failure')throw Error('private')
      if(action==='read'&&mode==='entryError')return {orcaSessionId:'id',entries:[{kind:'error',text:'private'}]}
      return action==='stop'?{phase:'closed'}:{state:'done',orcaSessionId:'id',entries:[{role:'assistant',text:'private'}]}
    }
    const run=()=>processOffer(hub,config,control.signal,cli,worker,dir,()=>'commit')
    await run()
    await assert.rejects(run(),/EEXIST/)
    assert.equal(launches,mode==='changed'?0:1)
    assert.equal(events.at(-1).phase,mode==='ok'?'review':mode==='lost'?'unknown':mode==='stop'?'stopped':'failed')
    assert.ok(!JSON.stringify(events).includes('private'))
  })
}
