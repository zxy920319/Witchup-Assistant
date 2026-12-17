import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {recover} from './dispatch.ts'
for(const mode of ['held','stale','exit','lostAck','replacedLease']){
  test('recovery '+mode,async t=>{
    const root=mkdtempSync(join(tmpdir(),'wa-recover-'))
    t.after(()=>rmSync(root,{recursive:true,force:true}))
    const request=randomUUID(),dir=join(root,'dispatch-'+request)
    mkdirSync(dir)
    const config={repo:'repo',project:'p',device:'d',remote:'remote',target:'main'}
    const receipt={id:'local',session:'session',execution:'e',directory:'tree',request}
    writeFileSync(join(dir,'offer.json'),JSON.stringify({...config,request,ticket:'t',snapshot:'s'}))
    writeFileSync(join(dir,'receipt.json'),JSON.stringify(receipt))
    const actions:string[]=[]
    const hub={development:async(op:string)=>{
      actions.push(op)
      return {currentLease:mode!=='replacedLease',sequence:1,execution:'e',phase:mode==='lostAck'?'review':'running'}
    }}
    const cli=async()=>({assigned_to_caller:mode!=='stale',execution_id:'e',device_id:'d',ticket_id:'t',
      state:'in_progress',snapshot_id:'s',context:{leaf:true,ready:true,ticket:{},repository:{canonical_url:'remote',integration_branch:'main'}}})
    const worker=async(_:string,op:string)=>{
      actions.push(op)
      return {...receipt,phase:op==='stop'||mode==='lostAck'?'closed':'active',host:['exit','lostAck'].includes(mode)?undefined:1}
    }
    const pending=await recover(hub,config,cli,worker,root)
    assert.equal(pending.length,['held','lostAck'].includes(mode)?0:1)
    assert.equal(actions[0],'dispatchStatus')
    assert.equal(actions.includes('launch'),false)
    assert.equal(actions.includes('stop'),mode==='held'||mode==='replacedLease')
    assert.equal(actions.includes('progress'),mode==='held')
  })
}
