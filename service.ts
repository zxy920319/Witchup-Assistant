import * as fs from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import { doctor, home, node, root } from './runtime.ts'

const profile = join(home,'profile')
const orca = join(root,'orcad')
// Each development worker has a separate daemon. Never stop the shared review daemon.
const run=process.env.WITCHUP_DEVELOPMENT_RUN
if(run && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(run)) throw Error('invalid_run')
export const control=run?join(home,'run-'+run):home
const state = join(control,'service.json')
const system = process.env.SystemRoot!
export const workspace = join(home,'workspace')
// The installed Windows launcher already has a dedicated Assistant sign-in.
// Development daemons isolate Orca state while sharing that explicit login.
export const codexHome = run && process.env.WITCHUP_REVIEW_CODEX_HOME
  ? resolve(process.env.WITCHUP_REVIEW_CODEX_HOME) : join(profile,'.codex')
// Orca resolves the system Codex identity from homedir()/.codex, even when
// the CLI honors CODEX_HOME. Keep both in the dedicated Assistant profile.
const userHome=run?dirname(codexHome):profile
if(run && (join(userHome,'.codex')!==codexHome ||
  userHome.toLowerCase()===resolve(process.env.USERPROFILE||'.').toLowerCase()))throw Error('dedicated_profile_required')
const codex = process.env.WITCHUP_CODEX
export const env = {
  SystemRoot:system, WINDIR:system, TEMP:join(profile,'tmp'), TMP:join(profile,'tmp'),
  USERPROFILE:userHome, HOME:userHome, APPDATA:join(profile,'app'), LOCALAPPDATA:join(profile,'local'),
  ORCA_USER_DATA:join(run?control:profile,'orca'), ORCA_USER_DATA_PATH:join(run?control:profile,'orca'),
  CODEX_HOME:codexHome, ORCA_BACKGROUND_LAUNCH:'1',
  ComSpec:join(system,'System32','cmd.exe'), PATHEXT:'.COM;.EXE;.BAT;.CMD',
  PATH:[dirname(node),join(system,'System32'),system,join(process.env.ProgramFiles!,'Git','cmd'),
    ...(codex ? [dirname(resolve(codex))] : [])].join(';')
}

export function rpc(...args:string[]) {
  const cmd = spawnSync(node,[join(orca,'out/cli/index.js'),...args,'--json'],{
    env,cwd:workspace,windowsHide:true,encoding:'utf8',timeout:45000,maxBuffer:4194304
  })
  let response
  try {response=JSON.parse(cmd.stdout)} catch {throw Error('runtime_unreachable')}
  if (!response.ok || cmd.status!==0) throw Error(response.error?.code || 'rpc_failed')
  return response
}

type Instance = {pid:number,created:string}
function processIdentity(pid:number,expected='') {
  if (!Number.isSafeInteger(pid) || pid<=0) throw Error('invalid_pid')
  // Hold a process handle before checking identity and terminating it.
  const cmd = spawnSync(join(system,'System32/WindowsPowerShell/v1.0/powershell.exe'),[
    '-NoProfile','-NonInteractive','-Command',`
    $ErrorActionPreference='Stop'
    $p=Get-Process -Id ${pid} -ErrorAction SilentlyContinue
    if(!$p){exit 0}
    $null=$p.Handle
    if($p.Path -ne $env:EXPECTED_NODE){exit 3}
    $stamp=$p.StartTime.ToUniversalTime().Ticks.ToString()
    if($env:EXPECTED_START){
      if($stamp -ne $env:EXPECTED_START){exit 4}
      $p.Kill()
      if(!$p.WaitForExit(10000)){exit 5}
    }
    $stamp`],{env:{...env,EXPECTED_NODE:node,EXPECTED_START:expected},encoding:'utf8',windowsHide:true,timeout:15000})
  if(cmd.status!==0) throw Error('identity_unconfirmed')
  return cmd.stdout.trim()
}

export function current():Instance|null {
  if(!fs.existsSync(state)) return null
  const instance:Instance=JSON.parse(fs.readFileSync(state,'utf8'))
  const stamp=processIdentity(instance.pid)
  if(!stamp) return null
  if(!instance.created || instance.created!==stamp) throw Error('identity_unconfirmed')
  return instance
}

export async function locked(action:()=>unknown) {
  const check=doctor()
  if(!check.available) throw Error(check.reason)
  for(const path of [control,profile,workspace,env.TEMP,env.APPDATA,env.LOCALAPPDATA,codexHome,env.ORCA_USER_DATA]){
    fs.mkdirSync(path,{recursive:true})
    if(!fs.lstatSync(path).isDirectory()) throw Error('unsafe_profile')
  }
  const lock=new DatabaseSync(join(control,'control.sqlite'))
  try {
    lock.exec('PRAGMA busy_timeout=30000; BEGIN IMMEDIATE')
    return await action()
  } finally {lock.close()}
}

export async function service(command:string) {
  let instance=current()
  if(command==='stop'){
    if(instance) processIdentity(instance.pid,instance.created)
    return {state:'stopped',pid:instance?.pid}
  }
  if(!instance && command==='start'){
    if(codex && (!/\\codex\.exe$/i.test(codex) || !fs.statSync(codex).isFile())) throw Error('invalid_codex')
    const child=spawn(node,[join(orca,'orcad.js'),'--bind','127.0.0.1','--port','0','--json','--no-pairing'],{
      cwd:workspace,env,detached:true,windowsHide:true,stdio:'ignore'
    })
    await new Promise<void>((ok,fail)=>{child.once('spawn',ok);child.once('error',fail)})
    child.unref()
    try {
      instance={pid:child.pid!,created:processIdentity(child.pid!)}
      if(!instance.created) throw Error('start_failed')
      fs.writeFileSync(state+'.tmp',JSON.stringify(instance))
      fs.renameSync(state+'.tmp',state)
    } catch(e) {child.kill();throw e}
    for(let i=0;i<30;i++){
      await wait(300)
      try {if(rpc('status').result.runtime.reachable) break} catch {if(child.exitCode!==null) throw Error('start_failed')}
    }
  }
  if(!instance) return {state:'stopped'}
  const status=rpc('status')
  if(!status.result.runtime.reachable) throw Error('runtime_unreachable')
  const agents=rpc('agent','installed').result.agents.map((a:{id:string})=>a.id)
  return {state:'ready',pid:instance.pid,runtimeId:status._meta.runtimeId,agents,
    surfaces:{chat:['read','send'],terminal:['read','close']},codexHome}
}
