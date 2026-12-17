import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {control,locked,service,current} from './service.ts'
import {session} from './sessions.ts'
import {createTree,verifyTree,edit,git,digest,type Job} from './development.ts'
import type {Execution} from './ledger.ts'

const key=process.env.WITCHUP_DEVELOPMENT_RUN
if(!key)throw Error('execution_required')
const path=join(control,'job.json')
const command=process.argv[2]
const input=()=>JSON.parse(readFileSync(0,'utf8'))
const save=(file:string,data:unknown)=>writeFileSync(file,JSON.stringify(data),{flag:'wx'})
async function run(){
  if(command==='launch'){
    const job:Job=input()
    if(key!==job.execution||existsSync(path))throw Error('reconcile_required')
    const {prompt,...identity}=job
    save(path,{...identity,promptHash:digest(prompt)})
    const tree=job.branch?verifyTree(job):createTree(job)
    save(path+'.tree',tree)
    await service('start')
    if(Date.now()>=job.expires)throw Error('expired')
    const result=await session('chat',[key,tree.directory,'codex',
      'Read-only planning session. Do not execute commands, edit, or request permissions. Return proposed code as text for local review. '+prompt],tree.directory)
    save(path+'.receipt',result)
  }
  const job=JSON.parse(readFileSync(path,'utf8'))
  if(job.execution!==key)throw Error('wrong_execution')
  if(command==='stop'&&!existsSync(path+'.receipt')){
    await service('stop')
    return {state:'reconcile_required'}
  }
  const receipt:Execution=JSON.parse(readFileSync(path+'.receipt','utf8'))
  const row=await session('inspect',[receipt.id]) as Execution
  if(row.session!==receipt.session||row.directory!==receipt.directory)throw Error('wrong_session')
  if(command==='stop'&&row.phase==='active')return session('end',[row.id])
  if(command==='read'||command==='edit'){
    if(row.phase!=='active'||Date.now()>=job.expires||!current())throw Error('inactive')
    const result=await session('read',[row.id])
    if(command==='read')return result
    const {relative,before,after,approve}=input()
    if(approve!==digest(JSON.stringify([key,relative,before,after])))throw Error('approval_required')
    return edit(row.directory,relative,before,after,job.expires,()=>!!current()&&
      git(row.directory,'branch','--show-current')===(job.branch??'codex/wa-'+key)&&git(row.directory,'remote','get-url','origin')===job.remote)
  }
  return {...job,...row,host:current()?.pid}
}
try{console.log(JSON.stringify(await locked(run)))}catch(e){console.error(String(e));process.exitCode=1}
