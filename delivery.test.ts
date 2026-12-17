import test from 'node:test'
import assert from 'node:assert/strict'
import {gate} from './delivery.ts'
const input={testResult:'passed' as const,project:'p',device:'d',ticket:'t',execution:'e',snapshot:'s',target:'main',branch:'codex/feature',
  repo:'repo',remote:'https://github.com/x/y.git',head:'1'.repeat(40),pr:9,request:'r',validation:'tests',evidence:{A:'test'}}
const task={type:'general',project_id:'p',completion_gate:'work_completed',definition:{acceptance:[{id:'A'}]}}
const c={ticket_id:'t',execution_id:'e',snapshot_id:'s',device_id:'d',assigned_to_caller:true,state:'in_progress',
  context:{ticket:task,ready:true,leaf:true,repository:{canonical_url:input.remote,integration_branch:'main'}}}
const fixture={state:'MERGED',baseRefName:'main',headRefOid:input.head,headRefName:input.branch,
  mergeCommit:{oid:'2'.repeat(40)},statusCheckRollup:[],url:'https://github.com/x/y/pull/9'}
const verify=(pr:typeof fixture)=>gate(input,c,pr)
test('only the authorized execution with evidence and matching head may deliver',()=>{
  assert.equal(verify(fixture).result,fixture.mergeCommit.oid)
  assert.throws(()=>verify({...fixture,headRefOid:'3'.repeat(40)}))
  assert.throws(()=>gate({...input,evidence:{}},c,fixture))
  assert.throws(()=>gate({...input,testResult:'failed'},c,fixture))
  assert.throws(()=>gate({...input,testResult:'unknown'},c,fixture))
  assert.throws(()=>gate(input,c,{...fixture,statusCheckRollup:[{conclusion:'FAILURE'}]}))
  assert.throws(()=>gate(input,{...c,context:{...c.context,ticket:{...task,completion_gate:'manual'}}},fixture))
})
test("ASSISTANT-040: reject open PRs and incorrect target branches", () => {
  assert.throws(() => verify({ ...fixture, state: "OPEN" }));
  assert.throws(() => verify({ ...fixture, baseRefName: "develop" }));
});
