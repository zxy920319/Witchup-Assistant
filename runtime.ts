import * as fs from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { execFileSync } from 'node:child_process'
import files from './win32-x64.json' with { type: 'json' }

export const home = resolve(process.env.WITCHUP_ASSISTANT_HOME || join(homedir(), '.witchup-assistant'))
const version = '0.1.0+1159bacf017f'
const source = 'stablyai/orca@7523a3ae6ff26000df92fc29059144ed09398de0'
const manifest = new Map(Object.entries(files))
export const root = join(home, version)
export const node = join(root, Object.keys(files).find(p => /^runtimes\/node-[a-f0-9]+\/node.exe$/.test(p))!)

function directory(path: string) {
  const parent = dirname(path)
  if (parent !== path) directory(parent)
  if (fs.existsSync(path) && !fs.lstatSync(path).isDirectory()) throw Error('unsafe_directory')
}

export function verify(base: string) {
  directory(base)
  const pending = new Map(manifest)
  function visit(relative: string) {
    for (const entry of fs.readdirSync(join(base, relative), {withFileTypes:true})) {
      const key = relative ? relative + '/' + entry.name : entry.name
      if (entry.isDirectory()) { visit(key); continue }
      if (!entry.isFile() || !pending.has(key)) throw Error('unexpected_entry: ' + key)
      const digest = createHash('sha256').update(fs.readFileSync(join(base,key))).digest('hex')
      if (digest !== pending.get(key)) throw Error('invalid_hash: ' + key)
      pending.delete(key)
    }
  }
  visit('')
  if (pending.size) throw Error('missing: ' + pending.keys().next().value)
}

export function doctor() {
  const info = {version, source, root, target:'win32-x64'}
  if (process.platform !== 'win32' || process.arch !== 'x64') return {...info,available:false,reason:'unsupported_host'}
  if (!fs.existsSync(root)) return {...info,available:false,reason:'missing'}
  try {
    verify(root)
    const actual = execFileSync(node,['--version'],{windowsHide:true,encoding:'utf8',env:{SystemRoot:process.env.SystemRoot}}).trim()
    if (actual !== 'v24.22.3') throw Error('node_version')
    return {...info,available:true,node:actual,verified:manifest.size}
  } catch (e) {return {...info,available:false,reason:String(e)}}
}

export function install(path: string) {
  if (!path) throw Error('source_required')
  const base = resolve(path)
  verify(base)
  directory(home)
  if (!fs.existsSync(root)) {
    fs.mkdirSync(home,{recursive:true})
    const stage = fs.mkdtempSync(join(home,'.stage-'))
    try {
      for (const key of manifest.keys()) {
        const to = join(stage,key)
        fs.mkdirSync(dirname(to),{recursive:true})
        fs.copyFileSync(join(base,key),to,fs.constants.COPYFILE_EXCL)
      }
      verify(stage)
      fs.renameSync(stage,root)
    } finally { fs.rmSync(stage,{recursive:true,force:true}) }
  }
  return doctor()
}
