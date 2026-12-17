import { Ledger } from './ledger.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('two connections, re-entry during dispatch and restart produce one execution',t=>{
  const dir=mkdtempSync(join(tmpdir(),'ledger-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path=join(dir,'db')
  const a=new Ledger(path),b=new Ledger(path)
  const args=['request-secret','C:/project','chat','private-prompt'] as const
  let calls=0
  const send=()=>{
    calls++
    assert.equal(b.launch(...args,send).phase,'unknown')
    return {operationId:'op',session:'session',runtime:'host'}
  }
  const first=a.launch(...args,send)
  assert.deepEqual(b.launch(...args,send),first)
  a.close();b.close()
  const c=new Ledger(path)
  assert.deepEqual(c.launch(...args,send),first)
  assert.throws(()=>c.launch(args[0],args[1],'terminal',args[3],send),/request_conflict/)
  assert.equal(calls,1)
  c.close()
  assert.doesNotMatch(readFileSync(path,'latin1'),/request-secret|private-prompt/)
})
test('lost response retains the workspace and refuses redispatch',()=>{
  const db=new Ledger(':memory:')
  const send=()=>{throw Error('lost')}
  assert.throws(()=>db.launch('key','dir','chat','a',send),/reconcile_required/)
  const row=db.launch('key','dir','chat','a',send)
  assert.equal(db.confirmClosed(row.id).phase,'unknown')
  assert.throws(()=>db.launch('second','DIR','chat','a',send),/workspace_held/)
  db.close()
})
