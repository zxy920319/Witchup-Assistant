import {randomBytes,randomUUID,createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {readFileSync,writeFileSync,existsSync,unlinkSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {home,doctor} from './runtime.ts'
import {hubConnection} from './hub.ts'
import {localConfig,processOffer,recover} from './dispatch.ts'
import {pool} from './schedule.ts'
import {reviewWorker} from './worker.ts'
import {configuredModel,configure} from './providers.ts'

const profile=join(home,'assistant.dpapi')
const stopFile=join(home,'disconnect')
function protect(input:string,decode=false){
  const script=`Add-Type -AssemblyName System.Security
    $v=[Console]::In.ReadToEnd()
    $scope=[Security.Cryptography.DataProtectionScope]::CurrentUser
    $b=[Security.Cryptography.ProtectedData]::${decode?'Unprotect([Convert]::FromBase64String($v)':'Protect([Text.Encoding]::UTF8.GetBytes($v)'},$null,$scope)
    [Console]::Write(${decode?'[Text.Encoding]::UTF8.GetString($b)':'[Convert]::ToBase64String($b)'})`
  const result=spawnSync(join(process.env.SystemRoot!,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-Command',script],{input,encoding:'utf8',windowsHide:true})
  if(result.status!==0 || !result.stdout) throw Error('profile_unavailable')
  return result.stdout
}
function binding(){
  try{return JSON.parse(protect(readFileSync(profile,'utf8'),true))}
  catch{throw Error('profile_unavailable')}
}
export function pair(origin:string,projectId:string){
  if(!doctor().available) throw Error('install_required')
  if(!existsSync(profile)){
    if(!/^https:\/\//.test(origin) || new URL(origin).origin!==origin ||
      !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(projectId)) throw Error('invalid_binding')
    writeFileSync(profile,protect(JSON.stringify({origin,projectId,deviceId:randomUUID(),
      token:randomBytes(32).toString('hex')})),{flag:'wx'})
  }
  const b=binding()
  if(b.origin!==origin || b.projectId!==projectId) throw Error('different_binding')
  return {origin,projectId,deviceId:b.deviceId,fingerprint:createHash('sha256').update(b.token).digest('hex')}
}
export function disconnect(){
  writeFileSync(stopFile,'stop')
  return {state:'stopping'}
}

// Development requires an explicit local project binding in addition to pairing.
export async function connect(){
  if(!doctor().available) throw Error('install_required')
  const b=binding()
  const lock=new DatabaseSync(join(home,'connection.sqlite'))
  try{lock.exec('BEGIN IMMEDIATE')}catch{lock.close();throw Error('already_connected')}
  const abort=new AbortController()
  const stop=()=>abort.abort()
  process.once('SIGINT',stop)
  process.once('SIGTERM',stop)
  const llm=configuredModel(protect)
  let health:{ready:boolean,model:string|null}={ready:false,model:null}
  const worker=reviewWorker(join(home,"reviews.sqlite"),llm.review)
  const config=localConfig(b.projectId)
  const hub=hubConnection(b,{provider:llm.provider,health:()=>health,reconcile:worker.reconcile,development:!!config})
  const development=pool(config?.parallelism??1)
  let task:Promise<void>|undefined
  if(existsSync(stopFile)) unlinkSync(stopFile)
  const monitor=setInterval(()=>{if(existsSync(stopFile)||hub.closed()) stop()},250)
  try{
    await hub.tick()
    let reconciled=false
    let last=''
    while(!abort.signal.aborted && !hub.closed()){
      if(config&&hub.online()){
        if(!reconciled){
          const pending=await recover(hub,config)
          if(pending.length)console.error('reconcile_required',pending)
          reconciled=true
        }
        development.poll(()=>processOffer(hub,config,abort.signal))
      }
      const next=await llm.health()
      if(next.ready!==health.ready){
        health=next
        if(!abort.signal.aborted) await hub.healthChanged()
      }
      if(!task && health.ready && hub.online() && !abort.signal.aborted){
        task=worker.run(hub).catch(async error=>{
          if(error.message==='review_unverified'){
            health={ready:false,model:null}
            await hub.healthChanged()
          }
          console.error('review_pending')
        }).finally(()=>{task=undefined})
      }
      const state=JSON.stringify({online:hub.online(),ready:health.ready,model:health.model})
      if(state!==last){console.log(state);last=state}
      await delay(1500,undefined,{signal:abort.signal}).catch(()=>{})
    }
    return {state:hub.closed()?'denied':'stopped'}
  }finally{
    clearInterval(monitor)
    process.off('SIGINT',stop)
    process.off('SIGTERM',stop)
    abort.abort()
    try{await development.drain();await hub.stop()}finally{await task;worker.close();lock.close()}
  }
}

export async function providerSettings(action:string){
  try{return await configure(action,protect,action==='settings'?{}:JSON.parse(readFileSync(0,'utf8').replace(/^\uFEFF/,'')))}catch{return {error:'configuration_failed'}}
}
