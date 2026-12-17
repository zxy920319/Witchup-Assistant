import { spawnSync } from 'node:child_process'
import { resolve,join } from 'node:path'
import { Ledger, type Execution } from './ledger.ts'
import { service, rpc, workspace, env, current, control } from './service.ts'

function authorize(args:string[]){
  const [key,directory,model,prompt]=args
  if(!key || !directory || !prompt || args.length!==4) throw Error('expected_key_directory_model_prompt')
  if(resolve(directory)!==workspace) throw Error('unauthorized_workspace')
  if(model!=='codex') throw Error('unavailable_provider')
  return {key,prompt}
}

function prepare(directory=workspace){
  const exe=process.env.WITCHUP_CODEX
  if(!exe || !/\\codex\.exe$/i.test(exe) ||
    spawnSync(exe,['login','status'],{env,cwd:workspace,windowsHide:true,timeout:10000}).status!==0)
    throw Error('codex_login_required')
  const list=rpc('worktree','list').result.worktrees
  if(!list.some((item:{path:string})=>item.path===directory))
    rpc('repo','add','--path',directory,'--kind','folder')
}

function children(pid:number){
  const cmd=spawnSync(join(env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),[
    '-NoProfile','-NonInteractive','-Command',`
    $ErrorActionPreference='Stop'
    $all=Get-CimInstance Win32_Process
    $ids=@(${pid})
    for($i=0;$i -lt $ids.Count;$i++){
      foreach($x in $all){
        if($x.ParentProcessId -eq $ids[$i] -and $x.ProcessId -notin $ids){
          $ids+=$x.ProcessId
          if($x.Name -eq 'codex.exe'){$x.ProcessId}
        }
      }
    }`],{env,windowsHide:true,encoding:'utf8',timeout:15000})
  if(cmd.status!==0) throw Error('process_inventory_failed')
  return cmd.stdout.trim().split(/\s+/).filter(Boolean).map(Number)
}

export async function session(action:string,args:string[],tree?:string){
  const db=new Ledger(join(control,'executions.sqlite'))
  try{
    if(action==='inspect') return db.get(args[0])
    if(action==='chat'||action==='terminal'){
      const directory=tree??workspace
      if(tree && (!process.env.WITCHUP_DEVELOPMENT_RUN || action!=='chat' || args[0]!==process.env.WITCHUP_DEVELOPMENT_RUN || !args[3]))throw Error('invalid_run')
      const {key,prompt}=tree?{key:args[0],prompt:args[3]}:authorize(args)
      const status=await service('status')
      if(status.state!=='ready' || !status.agents?.includes('codex')) throw Error('codex_unavailable')
      prepare(directory)
      return db.launch(key,directory,action,prompt,()=>{
        const result=rpc('agent','launch','--agent','codex','--surface',action,'--worktree','path:'+directory,'--prompt',prompt).result
        return {runtime:status.runtimeId,operationId:result.operationId,session:action==='chat'?result.outcome.sessionId:result.outcome.handle}
      })
    }
    const row=db.get(args[0])
    if(row.phase!=='active') throw Error('execution_'+row.phase)
    const proc=current()
    if(!proc) throw Error('runtime_stopped')
    if(row.surface==='terminal') return await terminal(db,row,action,proc.pid)
    const ref='orca_session_id:'+row.session
    const observed=rpc('agent','read',ref).result
    if(observed.orcaSessionId!==row.session) throw Error('unconfirmed_session')
    if(action==='read') return observed
    if(action==='send' && args.length===2 && args[1]) return rpc('agent','send',ref,args[1]).result
    if(action==='end'){
      // M1 hosts only one execution in its dedicated runtime.
      const ids=children(proc.pid)
      await service('stop')
      for(let i=0;i<30;i++){
        if(ids.every(pid=>{try{process.kill(pid,0);return false}catch(e){return e.code==='ESRCH'}}))
          return db.confirmClosed(row.id)
        await new Promise(ok=>setTimeout(ok,200))
      }
      throw Error('stop_unconfirmed')
    }
    throw Error('invalid_session_action')
  }finally{db.close()}
}

async function terminal(db:Ledger,row:Execution,action:string,pid:number){
  if(action==='send') throw Error('terminal_chat_unsupported')
  db.db.exec('CREATE TABLE IF NOT EXISTS closing(id TEXT PRIMARY KEY, pids TEXT NOT NULL)')
  const pending=db.db.prepare('SELECT pids FROM closing WHERE id=?').get(row.id)
  const list=()=>{
    const r=rpc('terminal','list')
    if(r._meta.runtimeId!==row.runtime && (!pending || r.result.terminals.length!==0)) throw Error('terminal_host_changed')
    return r.result.terminals.find((item:{handle:string})=>item.handle===row.session)
  }
  const item=list()
  if(item && resolve(item.worktreePath)!==row.directory) throw Error('workspace_mismatch')
  if(action==='read' && item) return rpc('terminal','read','--terminal',row.session,'--screen').result
  if(action!=='end') throw Error('terminal_unconfirmed')
  // An interrupted close may already have removed the tab. Retain the process
  // inventory independently of the client that sent close.
  const previous=pending
  if(!item && !previous) throw Error('terminal_unconfirmed')
  const ids:number[]=previous ? JSON.parse(String(previous.pids)) : children(pid)
  if(!previous) db.db.prepare('INSERT INTO closing VALUES(?,?)').run(row.id,JSON.stringify(ids))
  if(item) rpc('terminal','close','--terminal',row.session)
  for(let i=0;i<12;i++){
    await new Promise(ok=>setTimeout(ok,250))
    if(!list() && !children(pid).length && ids.every(id=>{
      try{process.kill(id,0);return false}catch(e){return e.code==='ESRCH'}
    })) return db.confirmClosed(row.id)
  }
  throw Error('stop_unconfirmed')
}
