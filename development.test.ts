import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,symlinkSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {edit,digest,plan,type Job} from './development.ts'
test('task-scoped reversible edit rejects escapes, junctions, conflicts and expired grants',t=>{
  const dir=mkdtempSync(join(tmpdir(),'wa-edit-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const root=join(dir,'repo')
  mkdirSync(root)
  symlinkSync(dir,join(root,'link'),'junction')
  const until=Date.now()+60000
  const hash=digest('original')
  writeFileSync(join(dir,'outside.ts'),'original')
  for(const name of ['../outside.ts','link/outside.ts','C:/outside.ts','.git/config.ts','*.ts','a\\b.ts']){
    assert.throws(()=>edit(root,name,hash,null,until,()=>true),/unsafe/)
  }
  assert.equal(readFileSync(join(dir,'outside.ts'),'utf8'),'original')
  edit(root,'code.ts','new','original',until,()=>true)
  assert.throws(()=>edit(root,'code.ts','new',null,until,()=>true),/changed/)
  assert.throws(()=>edit(root,'code.ts',hash,null,until,()=>false),/inactive/)
  assert.throws(()=>edit(root,'code.ts',hash,null,0,()=>true),/inactive/)
  edit(root,'code.ts',hash,null,until,()=>true)
  assert.equal(existsSync(join(root,'code.ts')),false)
  assert.equal(readFileSync(join(dir,'recovery-'+digest('code.ts'+hash)),'utf8'),'original')
  writeFileSync(join(root,'other.ts'),'original')
  assert.throws(()=>edit(root,'other.ts',hash,'proposed',until,()=>{
    writeFileSync(join(root,'other.ts'),'concurrent')
    return true
  }),/changed/)
  assert.equal(readFileSync(join(root,'other.ts'),'utf8'),'concurrent')
})
test('unbound requests never reach git',()=>assert.throws(()=>plan({} as Job),/invalid_grant/))
