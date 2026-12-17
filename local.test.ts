import test from 'node:test'
import assert from 'node:assert/strict'
import {localModel,validReport} from './local.ts'

test('never send data to cloud aliases, missing weights or redirects',async()=>{
  for(const entry of [{name:'qwen3:4b-cloud'},{name:'qwen3:4b',remote_host:'cloud'},null]){
    const calls:string[]=[]
    const llm=localModel(async(url,init)=>{
      calls.push(String(url))
      assert.equal(init?.redirect,'error')
      return entry?Response.json({models:[entry]}):Response.redirect('https://invalid.invalid')
    })
    await assert.rejects(llm.review({ticket:'test'}),/local_unavailable/)
    assert.deepEqual(calls,['http://127.0.0.1:11485/api/tags'])
  }
})
test('unstructured and empty results are invalid',()=>{
  const report={issues:[],impact:[],suggestions:[],unverified:[],evidence:['原文']}
  assert.ok(validReport(report))
  for(const bad of [{...report,command:'start'},{...report,evidence:[]},null,'ok',{}])
    assert.equal(validReport(bad),false)
})
test('real local review',{skip:!process.env.WA_LOCAL},async()=>{
  const result=await localModel().review({title:'测试导出',acceptance:['导出应该很快']})
  assert.ok(validReport(result))
  console.log(result.evidence)
})
