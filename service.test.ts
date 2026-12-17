import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

test('Orca and CLI resolve the same dedicated Windows Codex home',{skip:process.platform!=='win32'},()=>{
  const profile=join(process.cwd(),'fixture-profile')
  const login=join(profile,'.codex')
  const result=spawnSync(process.execPath,['--input-type=module','-e',
    "import {env} from './service.ts';console.log(JSON.stringify([env.USERPROFILE,env.HOME,env.CODEX_HOME]))"],{
    encoding:'utf8',windowsHide:true,env:{...process.env,WITCHUP_REVIEW_CODEX_HOME:login,
      WITCHUP_DEVELOPMENT_RUN:'12345678-1234-1234-1234-123456789012'}
  })
  assert.equal(result.status,0)
  assert.deepEqual(JSON.parse(result.stdout),[profile,profile,login])
})

test('private runtime ownership and recovery', {skip:!process.env.ASSISTANT_TEST_PACKAGE},()=>{
  const home=process.env.ASSISTANT_TEST_HOME!
  assert.ok(home)
  const call=(cmd:string)=>JSON.parse(spawnSync(process.execPath,['assistant.ts',cmd],{
    env:{...process.env,WITCHUP_ASSISTANT_HOME:home},encoding:'utf8',windowsHide:true
  }).stdout)
  assert.equal(call('status').state,'stopped')
  const first=call('start')
  assert.equal(first.state,'ready')
  const state=join(home,'service.json')
  const original=readFileSync(state)
  try {
    assert.equal(call('start').pid,first.pid)
    assert.ok(first.agents.includes('codex'))
    assert.ok(!first.surfaces.terminal.includes('send'))
    writeFileSync(state,JSON.stringify({pid:process.pid,created:'wrong'}))
    assert.match(call('stop').error,/identity_unconfirmed/)
    writeFileSync(state,original)
    assert.equal(call('status').runtimeId,first.runtimeId)
    process.kill(first.pid)
    assert.equal(call('status').state,'stopped')
  } finally {
    writeFileSync(state,original)
    assert.equal(call('stop').state,'stopped')
  }
})
