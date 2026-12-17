import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { home } from './runtime.ts'

export type Surface = 'chat' | 'terminal'
export type Receipt = {operationId:string, session:string, runtime:string}
export type Execution = Receipt & {
  id:string, directory:string, surface:Surface, phase:'unknown'|'active'|'closed'
}
const hash=(text:string)=>createHash('sha256').update(text).digest('hex')

export class Ledger {
  db:DatabaseSync
  owner=hash(userInfo().homedir)
  constructor(path=join(home,'executions.sqlite')){
    this.db=new DatabaseSync(path)
    this.db.exec(`PRAGMA busy_timeout=10000;
      CREATE TABLE IF NOT EXISTS executions (
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, request TEXT NOT NULL,
        digest TEXT NOT NULL, directory TEXT NOT NULL COLLATE NOCASE,
        surface TEXT NOT NULL, phase TEXT NOT NULL,
        operationId TEXT, session TEXT, runtime TEXT,
        UNIQUE(owner,request)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS held ON executions(directory)
        WHERE phase!='closed';`)
  }
  get(id:string):Execution{
    const row=this.db.prepare('SELECT id,directory,surface,phase,operationId,session,runtime FROM executions WHERE id=? AND owner=?').get(id,this.owner)
    if(!row) throw Error('unknown_execution')
    return row as Execution
  }
  launch(key:string, directory:string, surface:Surface, prompt:string, submit:()=>Receipt){
    if(!key) throw Error('request_id_required')
    const request=hash(key)
    const digest=hash(JSON.stringify([directory,surface,prompt]))
    const id=randomUUID()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const existing=this.db.prepare('SELECT id,digest FROM executions WHERE owner=? AND request=?').get(this.owner,request)
      if(existing){
        if(existing.digest!==digest) throw Error('request_conflict')
        const result=this.get(String(existing.id))
        this.db.exec('COMMIT')
        return result
      }
      if(this.db.prepare("SELECT 1 FROM executions WHERE directory=? AND phase!='closed'").get(directory)) throw Error('workspace_held')
      this.db.prepare("INSERT INTO executions(id,owner,request,digest,directory,surface,phase) VALUES(?,?,?,?,?,?,'unknown')").run(id,this.owner,request,digest,directory,surface)
      this.db.exec('COMMIT')
    } catch(e){this.db.exec('ROLLBACK');throw e}
    // Commit the reservation before crossing the process boundary.
    try {
      const {operationId,session,runtime}=submit()
      if(!operationId || !session || !runtime) throw Error('incomplete_receipt')
      this.db.prepare("UPDATE executions SET phase='active',operationId=?,session=?,runtime=? WHERE id=?").run(operationId,session,runtime,id)
    } catch {throw Error('reconcile_required: '+id)}
    return this.get(id)
  }
  confirmClosed(id:string){
    this.db.prepare("UPDATE executions SET phase='closed' WHERE owner=? AND id=? AND phase='active'").run(this.owner,id)
    return this.get(id)
  }
  close(){this.db.close()}
}
