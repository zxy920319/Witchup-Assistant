import {execFile} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {writeFileSync,mkdirSync,readFileSync,realpathSync,readdirSync,existsSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {home} from './runtime.ts'
import {git,createTree,digest,type Job} from './development.ts'
import type {hubConnection} from './hub.ts'
import {accepted,acceptedHandoff} from './schedule.ts'

type Hub=Pick<ReturnType<typeof hubConnection>,'development'>
type Config={project:string;device:string;repo:string;remote:string;target:string;parallelism?:number;edits?:Record<string,{path:string;before:string}>}
export function replaceCode(source:string,text:string){
  const {find,replace}=JSON.parse(text)
  if(typeof find!=='string'||!find.trim()||typeof replace!=='string'||source.split(find).length!==2)throw Error('ambiguous_change')
  const next=source.replace(find,()=>replace)
  if(!next.trim()||next===source)throw Error('empty_change')
  return next
}
export function localConfig(project:string){
  const raw=process.env.WITCHUP_DEVELOPMENT
  if(!raw)return
  const config:Config=JSON.parse(raw)
  if(config.project!==project||!config.device||!process.env.WITCHUP_CODEX||
    git(config.repo,'remote','get-url','origin')!==config.remote||
    !/^[\w][\w./-]*$/.test(config.target))throw Error('wrong_binding')
  return config
}
function invoke(program:string,args:string[],input:object,env=process.env){
  return new Promise<any>((ok,fail)=>{
    const child=execFile(program,args,{env,windowsHide:true,timeout:140000,maxBuffer:4194304},(err,out)=>{
      try{if(!err)return ok(JSON.parse(out))}catch{}
      fail(Error('unconfirmed'))
    })
    child.stdin!.on('error',()=>{}).end(JSON.stringify(input))
  })
}
export const developer=(execution:string,action:string,input:object={})=>
  invoke(process.execPath,[fileURLToPath(new URL('./developer.ts',import.meta.url)),action],input,
    {...process.env,WITCHUP_DEVELOPMENT_RUN:execution})
export const witch=(config:Config,action:string,input:object)=>
  invoke('witchup.exe',['--device',config.device,'--project',config.project,action],input)

export function check(c:any,config:Config,offer:any,execution?:string){
  const x=c.context
  accepted(x)
  if(!x.ready||!x.leaf||c.ticket_id!==offer.ticket||c.snapshot_id!==offer.snapshot||
     c.device_id!==config.device||x.repository?.canonical_url!==config.remote||
     x.repository.integration_branch!==config.target||x.inherited_target||
     (execution?c.execution_id!==execution||c.state!=='in_progress'||!c.assigned_to_caller:
     c.state!=='todo'||c.row_version!==offer.version))throw Error('changed')
}

// Only identifiers, enums and sequence numbers cross back to the paired endpoint.
export async function processOffer(hub:Hub,config:Config,signal:AbortSignal,
  cli=witch,worker=developer,root=home,base=()=>git(config.repo,'rev-parse','refs/remotes/origin/'+config.target)){
  const offer=await hub.development('reserve')
  if(offer.idle)return
  if(!/^[a-f0-9-]{36}$/.test(offer.request))throw Error('invalid_offer')
  const record=join(root,'dispatch-'+offer.request)
  mkdirSync(record)
  const save=(name:string,data:object)=>writeFileSync(join(record,name+'.json'),JSON.stringify(data),{flag:'wx'})
  save('offer',{...offer,project:config.project,device:config.device})
  const ticket_id=offer.ticket
  const context=()=>cli(config,'context',{ticket_id})
  let execution:string|undefined,seq=0,attempted=false,closed=false,tests='unverified',terminalSent=false
  async function emit(phase:string){
    const event={dispatch:offer.request,execution,sequence:++seq,phase,tests}
    save('event-'+seq,event)
    terminalSent=['review','failed','stopped'].includes(phase)
    await hub.development('progress',event)
    if(terminalSent)save('confirmed',{phase,sequence:seq})
  }
  try{
    const c=await context()
    check(c,config,offer)
    const commit=base()
    const change=async(action:string,row:any,extra={})=>{
      const data={ticket_id,snapshot_id:offer.snapshot,row_version:row.row_version,request_id:randomUUID(),...extra}
      save(action,data)
      await cli(config,action,data)
      return context()
    }
    signal.throwIfAborted()
    const claimed=await change('claim',c)
    if(!claimed.assigned_to_caller||claimed.snapshot_id!==offer.snapshot||claimed.state!=='todo')throw Error('claim_changed')
    const task=claimed.context.ticket
    const branch=task.type==='code'?task.work_branch:undefined
    const report:any={base_commit:commit,repository:config.remote,target_branch:config.target,dispatch:offer.request,mode:'isolated'}
    if(task.type==='code'){
      if(!branch)throw Error('missing_branch')
      const {id}=await invoke('gh.exe',['api','repos/'+config.remote.slice(19,-4),'--jq','{id:.id}'],{})
      const tree=createTree({...config,request:offer.request,execution:offer.request,ticket:ticket_id,
        snapshot:offer.snapshot,base:commit,branch,prompt:'preflight',expires:Date.now()+120000})
      Object.assign(report,{github_id:id,branch,checkout:tree.directory,dirty:false})
    }
    signal.throwIfAborted()
    const started=await change('start',claimed,{workspace_report:report})
    execution=started.execution_id
    if(!execution)throw Error('not_started')
    check(started,config,offer,execution)
    save('dependencies',{recipient:started.session_id,execution,snapshot:offer.snapshot,inputs:accepted(started.context)})
    await emit('running')
    const x=started.context
    const grant=config.edits?.[ticket_id]
    let source=''
    if(grant){
      if(!/^[\w.-]+(?:\/[\w.-]+)*$/.test(grant.path)||grant.path.split('/').includes('..'))throw Error('bad_path')
      source=git(config.repo,'show',commit+':'+grant.path)
      if(!source||source.length>10000||digest(source)!==grant.before)throw Error('changed')
    }
    const prompt=JSON.stringify({ticket:x.ticket,instruction:x.instruction?.body,specs:x.specs?.map((s:any)=>s.body),
      edit:grant?{path:grant.path,source,format:'Return JSON only: {find,replace} with a unique substring and its replacement.'}:undefined})
    const job:Job={project:config.project,device:config.device,repo:config.repo,remote:config.remote,target:config.target,branch,request:offer.request,ticket:ticket_id,snapshot:offer.snapshot,base:commit,
      execution,prompt,expires:Date.now()+1800000}
    signal.throwIfAborted()
    attempted=true
    const receipt=await worker(execution,'launch',job)
    save('receipt',{execution,id:receipt.id,session:receipt.session,directory:receipt.directory})
    let next=Date.now()+20000
    for(;;){
      signal.throwIfAborted()
      if(Date.now()>job.expires)throw Error('expired')
      const result=await worker(execution,'read')
      if(result.orcaSessionId!==receipt.session)throw Error('session_mismatch')
      if(result.entries?.some((entry:any)=>entry.kind==='error'))throw Error('agent_error')
      if(result.state==='done'){
        const text=result.entries?.findLast((e:any)=>e.role==='assistant')?.text
        if(!text)throw Error('no_result')
        save('proposal',{text})
        if(grant){
          const relative=grant.path
          const path=join(receipt.directory,relative)
          if(realpathSync.native(path)!==path)throw Error('link')
          const original=readFileSync(path,'utf8')
          if(original.trim().replaceAll('\r\n','\n')!==source)throw Error('changed')
          const after=replaceCode(original.replaceAll('\r\n','\n'),text).replaceAll('\n',original.includes('\r\n')?'\r\n':'\n')
          const before=digest(original)
          check(await context(),config,offer,execution)
          await emit('running')
          signal.throwIfAborted()
          await worker(execution,'edit',{relative,before,after,approve:digest(JSON.stringify([execution,relative,before,after]))})
        }
        break
      }
      if(['error','failed','cancelled','stopped'].includes(result.state))throw Error('failed')
      if(Date.now()>=next){
        check(await context(),config,offer,execution)
        await emit('running')
        next=Date.now()+20000
      }
      await delay(2500,undefined,{signal})
    }
    if(!signal.aborted)check(await context(),config,offer,execution)
    if(receipt.directory&&grant){
      try{git(receipt.directory,'diff','--check','HEAD');tests='passed'}catch{tests='failed'}
      save('checks',{check:'git diff --check HEAD',tests})
    }
    closed=(await worker(execution,'stop')).phase==='closed'
    if(!closed)throw Error('unknown')
    await emit(signal.aborted?'stopped':'review')
  }catch{
    if(terminalSent)throw Error('reconcile_required')
    if(attempted&&execution&&!closed){
      try{closed=(await worker(execution,'stop')).phase==='closed'}catch{}
    }
    await emit(!closed&&attempted?'unknown':signal.aborted&&execution?'stopped':'failed')
  }
}

// A restart never repeats reserve/start/launch for an interrupted dispatch.
// Compare the Hub record, current assignment and local receipt before stopping.
export async function recover(hub:Hub,config:Config,cli=witch,worker=developer,root=home){
  const pending:string[]=[]
  for(const name of readdirSync(root).filter(n=>/^dispatch-[a-f0-9-]{36}$/.test(n))){
    const dir=join(root,name)
    if(existsSync(join(dir,'confirmed.json')))continue
    const read=(key:string)=>JSON.parse(readFileSync(join(dir,key+'.json'),'utf8'))
    try{
      const offer=read('offer')
      if(offer.project!==config.project)continue
      if(name!=='dispatch-'+offer.request||offer.device!==config.device)throw Error('wrong_binding')
      const status=await hub.development('dispatchStatus',{dispatch:offer.request})
      const c=await cli(config,'context',{ticket_id:offer.ticket})
      const receipt=read('receipt')
      if(!receipt.execution||receipt.execution!==status.execution)throw Error('wrong_execution')
      check(c,config,offer,receipt.execution)
      const row=await worker(receipt.execution,'inspect')
      if(row.session!==receipt.session||row.directory!==receipt.directory||row.id!==receipt.id||
        row.request!==offer.request||row.execution!==receipt.execution)throw Error('wrong_session')
      if(row.phase==='active'&&row.host){
        if((await worker(receipt.execution,'stop')).phase!=='closed')throw Error('stop_unconfirmed')
      }else if(row.phase!=='closed'||row.host)throw Error('unknown_process')
      if(!['review','failed','stopped'].includes(status.phase)){
        if(!status.currentLease)throw Error('old_lease')
        await hub.development('progress',{dispatch:offer.request,execution:receipt.execution,
          phase:'stopped',sequence:status.sequence+1,tests:'unverified'})
      }
      writeFileSync(join(dir,'confirmed.json'),JSON.stringify({reconciled:true}),{flag:'wx'})
    }catch{pending.push(name)}
  }
  return pending
}

// Explicit transfer only. Neither a successful POST nor a copied context grants a new run.
export async function handoff(input:Config&{ticket:string;execution:string;snapshot:string;recipient:string;recipientDevice:string;summary:string;request:string},cli=witch,worker=developer){
  const ticket_id=input.ticket
  const c=await cli(input,'context',{ticket_id})
  const receiver={...input,device:input.recipientDevice}
  const preview=await cli(receiver,'context',{ticket_id})
  if(!c.assigned_to_caller||c.state!=='in_progress'||c.execution_id!==input.execution||
    c.snapshot_id!==input.snapshot||preview.session_id!==input.recipient||preview.session_id===c.session_id||
    preview.snapshot_id!==c.snapshot_id||!input.summary?.trim())throw Error('wrong_handoff')
  if((await worker(input.execution,'stop')).phase!=='closed')throw Error('stop_unconfirmed')
  await cli(input,'handoff',{ticket_id,request_id:input.request,execution_id:c.execution_id,
    snapshot_id:c.snapshot_id,row_version:c.row_version,recipient_session_id:input.recipient,summary:input.summary})
  return acceptedHandoff(c,await cli(receiver,'context',{ticket_id}),input.recipient)
}
