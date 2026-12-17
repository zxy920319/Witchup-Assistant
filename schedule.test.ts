import test from 'node:test'
import assert from 'node:assert/strict'
import {pool,accepted,acceptedHandoff} from './schedule.ts'
import {handoff} from './dispatch.ts'
test('two independent slots, no third, shutdown waits',async()=>{
  const queue=pool(2)
  let count=0
  const barrier=Promise.withResolvers<void>()
  const run=async()=>{count++;await barrier.promise}
  assert.ok(queue.poll(run))
  assert.ok(queue.poll(run))
  assert.equal(queue.poll(run),false)
  await Promise.resolve()
  assert.equal(count,2)
  barrier.resolve()
  await queue.drain()
})
test('dependency results, not order alone',()=>{
  const input={ticket_id:'a',completion_id:'v1',state:'done'}
  const c={ready:true,ticket:{definition:{depends_on_ids:['a']}},dependencies:[input]}
  assert.equal(accepted(c)[0].result,'v1')
  for(const dependencies of [[],[{...input,state:'failed'}],[{...input,completion_id:null}]])
    assert.throws(()=>accepted({...c,dependencies}))
})
test('handoff requires actual stop, distinct recipient, ownership and identical snapshot',async()=>{
  const sender={ticket_id:'t',execution_id:'e',assigned_to_caller:true,state:'in_progress',snapshot_id:'s',row_version:3,session_id:'a'}
  const receiver={...sender,execution_id:null,state:'todo',row_version:4,session_id:'b'}
  const input={ticket:'t',execution:'e',snapshot:'s',recipient:'b',recipientDevice:'y',summary:'transfer',request:'r',
    device:'x',repo:'repo',project:'p',remote:'remote',target:'main'}
  let sent=false
  const cli=async(config:any,action:string)=>{
    if(action==='handoff')sent=true
    return config.device==='x'?sender:sent?receiver:{...sender,session_id:'b',assigned_to_caller:false}
  }
  await assert.rejects(handoff(input,cli,async()=>({phase:'unknown'})))
  assert.equal(sent,false)
  assert.equal((await handoff(input,cli,async()=>({phase:'closed'}))).recipient,'b')
  for(const change of [{snapshot_id:'new'},{row_version:5},{assigned_to_caller:false},{session_id:'a'}])
    assert.throws(()=>acceptedHandoff(sender,{...receiver,...change},'b'))
})
