import test from 'node:test'
import assert from 'node:assert/strict'
import {hubConnection} from './hub.ts'

const binding={origin:'https://hub.invalid',projectId:'project',deviceId:'device',token:'test-only'}
function fixture(){
  const calls:string[]=[]
  const bodies:Record<string,unknown>[]=[]
  const health={ready:false,model:'fixture'}
  let time=0
  let reply=async(op:string)=>op==='reconcile'?Response.json({generation:3,pending:['a']}):
    op==='unregister'?new Response(null,{status:204}):Response.json({generation:4,leaseId:'lease',ttlSeconds:30})
  const options={
    health:()=>health,now:()=>time,
    reconcile:async(ids:string[])=>{calls.push('recover '+ids.join())},
    transport:async(url:unknown,init?:RequestInit)=>{
      const op=String(url).split('/').pop()!
      calls.push(op)
      assert.equal(init?.redirect,'error')
      assert.equal(String(init?.body).includes(binding.token),false)
      bodies.push(JSON.parse(String(init?.body)))
      return reply(op)
    }
  }
  return {calls,bodies,health,options,client:hubConnection(binding,options),
    advance:(ms:number)=>time+=ms,respond:(f:typeof reply)=>reply=f}
}

test('reconcile first, advertise only on health, renew at ten seconds, unregister',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const f=fixture()
  await f.client.tick()
  assert.deepEqual(f.calls,['reconcile','recover a','register'])
  assert.deepEqual(f.bodies[1].capabilities,[])
  f.health.ready=true
  await f.client.healthChanged()
  assert.deepEqual(f.bodies[2].capabilities,['ticket.review'])
  t.mock.timers.tick(9999)
  assert.equal(f.calls.length,4)
  t.mock.timers.tick(1)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.calls[4],'renew')
  f.advance(30000)
  assert.equal(f.client.online(),false)
  await f.client.stop()
  assert.equal(f.calls.at(-1),'unregister')
  assert.equal(f.bodies.at(-1)?.generation,4)
})

test('network loss requires reconciliation and revoked credentials stop retries',async()=>{
  const f=fixture()
  await f.client.tick()
  f.respond(async()=>{throw Error(binding.token)})
  await f.client.tick()
  assert.equal(f.client.online(),false)
  f.respond(async()=>new Response(null,{status:403}))
  await f.client.tick()
  const count=f.calls.length
  assert.equal(f.calls.at(-1),'reconcile')
  await f.client.tick()
  assert.equal(f.calls.length,count)
})

test('successful reconnect reconciles before replacing a lost lease',async()=>{
  const f=fixture()
  await f.client.tick()
  f.respond(async()=>new Response(null,{status:503}))
  await f.client.tick()
  f.respond(async op=>op==='reconcile'?Response.json({generation:4,pending:['b']}):
    Response.json({generation:5,leaseId:'replacement',ttlSeconds:30}))
  await f.client.tick()
  assert.deepEqual(f.calls.slice(-3),['reconcile','recover b','register'])
  assert.equal(f.client.online(),true)
  await f.client.stop()
  assert.equal(f.bodies.at(-1)?.leaseId,'replacement')
})

test('shutdown ignores delayed registration and disallows overlapping ticks',async()=>{
  const f=fixture()
  const pending=Promise.withResolvers<Response>()
  f.respond(async op=>op==='reconcile'?Response.json({generation:3,pending:[]}):pending.promise)
  const first=f.client.tick()
  await new Promise(resolve=>setImmediate(resolve))
  await f.client.tick()
  await f.client.stop()
  pending.resolve(Response.json({generation:4,leaseId:'stale',ttlSeconds:30}))
  await first
  assert.equal(f.client.online(),false)
  assert.deepEqual(f.calls,['reconcile','recover ','register','unregister'])
})

test('reject unsafe destinations and unexpected lease generations',async()=>{
  const f=fixture()
  for(const origin of ['http://hub.invalid','https://user@hub.invalid','https://hub.invalid/path'])
    assert.throws(()=>hubConnection({...binding,origin},f.options),/invalid_binding/)
  await f.client.tick()
  f.respond(async()=>Response.json({generation:5,leaseId:'other',ttlSeconds:30}))
  await f.client.tick()
  assert.equal(f.client.online(),false)
  await f.client.stop()
})
