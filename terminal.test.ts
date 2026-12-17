import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

test('live terminal retains workspace when end client disappears', {skip:!process.env.ASSISTANT_TEST_TERMINAL}, async()=>{
  const home=process.env.ASSISTANT_TERMINAL_HOME!
  assert.ok(home && home!==process.env.ASSISTANT_TEST_HOME)
  const opts={env:{...process.env,WITCHUP_ASSISTANT_HOME:home},windowsHide:true}
  function call(...args:string[]){
    const r=spawnSync(process.execPath,['assistant.ts',...args],{...opts,encoding:'utf8'})
    return JSON.parse(r.stdout)
  }
  assert.equal(call('status').state,'stopped')
  const {pid}=call('start')
  const args=[join(home,'workspace'),'codex','No tools. Reply TEST']
  const row=call('terminal',randomUUID(),...args)
  try {
    assert.equal(row.surface,'terminal')
    await delay(3000)
    assert.equal(call('read',row.id).terminal.handle,row.session)
    assert.match(call('send',row.id,'reject').error,/terminal_chat_unsupported/)
    const client=spawn(process.execPath,['assistant.ts','end',row.id],opts)
    await delay(100)
    assert.ok(client.kill())
    assert.match(call('terminal',randomUUID(),...args).error,/workspace_held/)
    assert.equal(call('end',row.id).phase,'closed')
    assert.equal(call('status').pid,pid)
  } finally {call('stop')}
})
