import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verify } from './runtime.ts'

test('reject incomplete, altered, unexpected and linked entries', t => {
  const dir = fs.mkdtempSync(join(tmpdir(),'assistant-test-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  assert.throws(()=>verify(dir),/missing/)
  fs.mkdirSync(join(dir,'orcad'))
  const file = join(dir,'orcad','.version')
  fs.writeFileSync(file,'wrong')
  assert.throws(()=>verify(dir),/invalid_hash/)
  fs.unlinkSync(file)
  fs.writeFileSync(join(dir,'extra'),'')
  assert.throws(()=>verify(dir),/unexpected_entry/)
  fs.unlinkSync(join(dir,'extra'))
  fs.symlinkSync(dir,join(dir,'link'),'junction')
  assert.throws(()=>verify(dir),/unexpected_entry/)
})
