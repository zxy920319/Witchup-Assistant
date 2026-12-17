import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewWorker} from './worker.ts'
const job={reviewId:'r',version:'v',snapshot:{Ticket:{title:'sample'}}}
const report={issues:[],impact:[],suggestions:[],evidence:['sample'],unverified:[]}
test('interrupted result reconciles without second inference',async()=>{
  let count=0,send=0
  const w=reviewWorker(':memory:',async()=>{count++;return report})
  const channel={online:()=>true,review:async(op:string)=>{
    if(op==='take') return job
    if(++send===1)throw Error('offline')
    return {ok:true}
  }}
  await assert.rejects(w.run(channel),/offline/)
  await w.reconcile(['r'])
  await w.run(channel)
  assert.equal(count,1)
  assert.equal(send,2)
  w.close()
})
test('untrusted action or failed inference cannot trigger a result',async()=>{
  let count=0
  const w=reviewWorker(':memory:',async()=>{count++;return {}})
  await assert.rejects(w.run({online:()=>true,review:async()=>({...job,action:'start'})}),/invalid_review/)
  assert.equal(count,0)
  await assert.rejects(w.run({online:()=>true,review:async()=>job}),/review_unverified/)
  await w.run({online:()=>true,review:async()=>job})
  assert.equal(count,1)
  w.close()
})
