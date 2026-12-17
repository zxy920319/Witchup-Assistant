import {DatabaseSync} from 'node:sqlite'
import {validReport} from './local.ts'

type Channel={
  online:()=>boolean
  review:(op:'take'|'result',body:object)=>Promise<any>
}
export function reviewWorker(path:string, infer:(snapshot:unknown)=>Promise<unknown>){
  const db=new DatabaseSync(path)
  db.exec('CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY, version TEXT NOT NULL, report TEXT, delivered INTEGER DEFAULT 0)')
  let pending:string[]=[]
  let busy=false
  async function reconcile(ids:string[]){
    pending=[...new Set(ids)]
    // A missing remote ID after a lost response means there is nothing to resubmit.
    for(const row of db.prepare('SELECT id FROM reviews WHERE delivered=0 AND report IS NOT NULL').all()){
      if(!pending.includes(String(row.id))) db.prepare('UPDATE reviews SET delivered=1,report=NULL WHERE id=?').run(row.id)
    }
  }
  async function run(channel:Channel){
    if(busy || !channel.online()) return
    busy=true
    try{
      for(const id of [...pending]){
        const row=db.prepare('SELECT report FROM reviews WHERE id=?').get(id)
        if(!row?.report) continue // Unknown receipt: never infer a second time.
        await deliver(channel,id,JSON.parse(String(row.report)))
      }
      const job=await channel.review('take',{})
      if(job.idle || !channel.online())return
      const {reviewId,version,snapshot}=job
      if(typeof reviewId!=='string'|| !reviewId || typeof version!=='string' || !version ||
        !snapshot?.Ticket || Object.keys(snapshot).some(k=>!['Ticket','Instruction','Specs'].includes(k))
        || Object.keys(job).some(k=>!['reviewId','version','snapshot'].includes(k)))throw Error('invalid_review')
      const added=db.prepare('INSERT OR IGNORE INTO reviews(id,version) VALUES(?,?)').run(reviewId,version)
      if(!added.changes)return
      let report:unknown
      try{
        report=await infer(snapshot)
        if(!validReport(report)) throw Error()
      }catch{
        throw Error('review_unverified')
      }
      db.prepare('UPDATE reviews SET report=? WHERE id=?').run(JSON.stringify(report),reviewId)
      if(!pending.includes(reviewId)) pending.push(reviewId)
      if(channel.online())await deliver(channel,reviewId,report)
    }finally{busy=false}
  }
  async function deliver(channel:Channel,id:string,report:unknown){
    const ack=await channel.review('result',{reviewId:id,report})
    if(ack?.ok!==true)throw Error('result_unconfirmed')
    db.prepare('UPDATE reviews SET delivered=1,report=NULL WHERE id=?').run(id)
    pending=pending.filter(other=>other!==id)
  }
  return {run,reconcile,close:()=>db.close()}
}
