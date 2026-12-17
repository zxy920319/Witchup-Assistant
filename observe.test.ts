import test from 'node:test'
import assert from 'node:assert/strict'
import {requestFor} from './observe.ts'

test('desktop observer confines locally configured resources',()=>{
 const config={observerDevice:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',projectId:'p',checkout:'private'}
 assert.deepEqual(requestFor('home.cpu',config),{action:'home.cpu',device:config.observerDevice})
 assert.equal(requestFor('vault.summary',config).project,'p')
 for(const action of ['delete','shell','home.control','vault.summary/..']) assert.throws(()=>requestFor(action,config))
 assert.throws(()=>requestFor('vault.summary',{}))
})

test('selector only accepts an opaque ID for targeted analysis',()=>{
 const cfg={observerDevice:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'}
 for(const action of ['vault.project','home.sensor']){
   assert.throws(()=>requestFor(action,cfg,'../repo'))
   assert.throws(()=>requestFor(action,cfg))
   assert.equal(requestFor(action,cfg,'a'.repeat(64)).target,'a'.repeat(64))
 }
})
