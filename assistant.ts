import {analyze,models} from './analysis.ts'
import {readFileSync} from 'node:fs'
import {deliver} from './delivery.ts'
import {handoff} from './dispatch.ts'
import {observe} from './observe.ts'
import {pair,connect,disconnect,providerSettings} from './connect.ts'
import {session} from './sessions.ts'
import {locked,service} from './service.ts'
import { doctor, install } from './runtime.ts'

function main([command, ...args]: string[]) {
  if(command==='analyze')return analyze(args[0],args[1],args[2])
  if(command==='analysis-models')return models()
  switch (command) {
    case 'handoff': return handoff(JSON.parse(readFileSync(0,'utf8')))
    case 'deliver': return deliver(JSON.parse(readFileSync(0,'utf8')))
    case 'observe': return observe(args[0],args[1])
    case 'settings': case 'configure': case 'models': return providerSettings(command)
    case 'pair': return pair(args[0],args[1])
    case 'connect': return connect()
    case 'disconnect': return disconnect()
    case 'install': return install(args[0])
    case 'start': case 'stop': case 'status': return locked(()=>service(command))
    case 'terminal': case 'chat': case 'inspect': case 'read': case 'send': case 'end': return locked(()=>session(command,args))
    case 'doctor': return doctor()
    default: throw Error('unknown_command')
  }
}
try {
  const result = await main(process.argv.slice(2))
  if(!result)process.exit(0)
  console.log(JSON.stringify(result))
  if ('available' in result && !result.available) process.exitCode = 1
} catch (error) {
  console.log(JSON.stringify({error:String(error)}))
  process.exitCode = 1
}
