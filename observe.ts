import {execFile} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {home} from './runtime.ts'

export function requestFor(action:string, config:any,target?:string){
  const device=config.observerDevice
  if(typeof device!=='string'||!/^([a-f0-9-]{36})$/i.test(device))throw Error('missing_device')
  if(['home.list','vault.list'].includes(action))return {action,device}
  if(['home.device','home.sensor','vault.project'].includes(action)&&target&&/^[a-f0-9]{64}$/.test(target))return {action,device,target}
  if(action==='home.cpu')return {action,device}
  if(action==='vault.summary' && config.projectId && config.checkout)
    return {action,device,project:config.projectId,checkout:config.checkout}
  throw Error('unsupported_observation')
}

// Only available to a local caller. Never dispatch provider or Hub requests here.
export async function observe(action:string,target?:string){
  try{
    const config=JSON.parse(readFileSync(join(home,'installation.json'),'utf8').replace(/^\uFEFF/,''))
    const payload=requestFor(action,config,target)
    const bin=join(import.meta.dirname,'observer.exe')
    const result=await new Promise<string>((ok,fail)=>{
      const child=execFile(bin,[],{windowsHide:true,timeout:90000,maxBuffer:524288},
        (err,out)=>err?fail(err):ok(out))
      child.stdin?.on('error',()=>{})
      child.stdin?.end(JSON.stringify(payload))
    })
    return JSON.parse(result)
  }catch{return {error:'observer_unavailable'}}
}
