import test from 'node:test'
import assert from 'node:assert/strict'
import {conversation,evidence} from './analysis.ts'
const now=Math.floor(Date.now()/1000)
const row={source:'Home',project:'h',captured:now,updated:now,when:now,peak:65,latest:12,median:10,count:100,private:'SECRET'}
const action='home.cpu'
const response={choices:[{message:{content:JSON.stringify({decision:'ok',next:'check',evidence:'12',limits:'unknown'})}}]}
test('stale or foreign sources are denied',()=>{
 for(const bad of [{source:'Vault'},{count:1},{updated:1},{captured:1}])
   assert.throws(()=>evidence(action,{...row,...bad}))
})
test('follow up uses first snapshot, no unrelated fields',async()=>{
 let i=0
 const ask=conversation(action,'local',async()=>({data:{...row,latest:12+i++}}),async(_,body:any)=>{
   assert.equal(JSON.parse(body.messages[1].content).latest,12)
   assert.ok(!JSON.stringify(body).includes('SECRET'))
   if(i>1)assert.equal(body.messages.length,5)
   return response
 })
 await ask('');await ask('why')
})
test('revocation discards reply',async()=>{
 let live=true
 const ask=conversation(action,'local',async()=>live?{data:row}:{},async()=>{live=false;return response})
 await assert.rejects(ask(''),/denied/)
})
