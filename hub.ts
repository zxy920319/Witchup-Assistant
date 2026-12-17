import {randomUUID} from 'node:crypto'

type Binding = {origin:string, projectId:string, deviceId:string, token:string}
type Health = {ready:boolean, model:string|null}
type Lease = {generation:number,leaseId:string}
type DevelopmentOp='reserve'|'progress'|'dispatchStatus'
type Operation = 'reconcile'|'register'|'renew'|'unregister'|'take'|'result'|DevelopmentOp
type Options = {
  development?:boolean
  provider?:string
  health:()=>Health
  reconcile:(pending:string[])=>Promise<void>
  transport?:typeof fetch
  now?:()=>number
}

// One controller per paired project and runtime instance. No model or task data in heartbeats.
export function hubConnection(binding:Binding, options:Options) {
  const {origin,projectId,deviceId,token}=binding
  if(!URL.canParse(origin) || new URL(origin).origin!==origin || !origin.startsWith('https://')
    || !projectId || !deviceId || !token.trim()) throw Error('invalid_binding')
  const instanceId=randomUUID()
  const transport=options.transport ?? fetch
  const now=options.now ?? (()=>performance.now())
  let lease:Lease|undefined
  let last:Lease|undefined
  let changed=false
  let expires=0
  let closed=false
  let running=false
  let timer:ReturnType<typeof setTimeout>|undefined
  let active:AbortController|undefined

  async function post(op:Operation, fields:object) {
    const controller=new AbortController()
    active=controller
    try {
      const response=await transport(origin+'/assistant/v1/'+op,{
        method:'POST',redirect:'error',credentials:'omit',
        headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({projectId,deviceId,instanceId,requestId:randomUUID(),...fields}),
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])
      })
      if(response.status===401 || response.status===403) closed=true
      if(!response.ok) throw Error()
      return op==='unregister' ? null : await response.json()
    } catch {throw Error('hub_unavailable')}
    finally {if(active===controller) active=undefined}
  }

  async function tick() {
    if(closed || running) return
    running=true
    clearTimeout(timer)
    const start=now()
    try {
      if(start>=expires) lease=undefined
      let generation=lease?.generation
      if(!lease) {
        const state=await post('reconcile',{})
        if(closed) return
        if(!Number.isSafeInteger(state.generation) || state.generation<0 ||
          !Array.isArray(state.pending) || !state.pending.every((id:unknown)=>typeof id==='string' && id))
          throw Error()
        await options.reconcile(state.pending)
        if(closed) return
        generation=state.generation
      }
      const health=options.health()
      const model=health.ready===true && health.model?.trim() || null
      const sent=now()
      const next=await post(lease?'renew':'register',{
        generation,leaseId:lease?.leaseId,version:1,provider:options.provider??'local',
        model,ready:!!model,capabilities:model?['ticket.review']:[],...(options.development?{development:true}:{})
      })
      if(!Number.isSafeInteger(next.generation) || next.generation!==(lease?generation:generation!+1)
        || typeof next.leaseId!=='string' || !next.leaseId || (lease && next.leaseId!==lease.leaseId)
        || next.ttlSeconds!==30 || now()>=sent+30000) throw Error()
      const received={generation:next.generation,leaseId:next.leaseId}
      if(closed) {
        if(!lease) await post('unregister',received)
        return
      }
      lease=received
      last=lease
      expires=sent+30000
    } catch {
      lease=undefined
    } finally {
      running=false
      if(!closed) timer=setTimeout(tick,changed?0:Math.max(0,10000-(now()-start)))
      changed=false
    }
  }
  return {
    tick,
    async development(op:DevelopmentOp,body:object={}){
      if(!options.development||closed||!lease||now()>=expires)throw Error('offline')
      const current=lease
      const reply=await post(op,{...body,...current})
      if(closed||lease?.leaseId!==current.leaseId||now()>=expires)throw Error('lease_changed')
      return reply
    },
    async healthChanged() {
      if(running) changed=true
      else await tick()
    },
    async review(op:"take"|"result",body:object){
      if(closed || !lease || now()>=expires || !options.health().ready) throw Error("offline")
      const current=lease
      try{
        const reply=await post(op,{...body,...current})
        if(closed || lease?.leaseId!==current.leaseId) throw Error()
        return reply
      }catch{
        if(current.leaseId===lease?.leaseId) lease=undefined
        throw Error("review_interrupted")
      }
    },
    closed:()=>closed,
    online:()=>!closed && !!lease && now()<expires,
    async stop() {
      if(closed) return
      closed=true
      clearTimeout(timer)
      // Let an in-flight registration finish within its timeout so it can be withdrawn.
      if(lease) active?.abort()
      if(last) await post('unregister',last)
    }
  }
}
