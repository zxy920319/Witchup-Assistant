import {homedir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync,lstatSync,readFileSync,realpathSync,writeFileSync,renameSync} from 'node:fs'
import {basename,join,resolve,dirname} from 'node:path'

export type Job={
  branch?:string
  project:string;ticket:string;execution:string;device:string;snapshot:string;request:string
  repo:string;remote:string;target:string;base:string;prompt:string;expires:number
}
export function git(repo:string,...args:string[]){
  return execFileSync('git',['-C',repo,...args],{encoding:'utf8',windowsHide:true,timeout:30000}).trim()
}
const uuid=/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/
export function plan(job:Job){
  if(![job.project,job.ticket,job.execution,job.device,job.snapshot,job.request].every(id=>uuid.test(id)) ||
     !/^[a-f\d]{40}$/.test(job.base)||!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\.git$/.test(job.remote)||
     !/^[\w][\w./-]*$/.test(job.target)||!job.prompt?.trim()||!Number.isSafeInteger(job.expires)||
     job.expires<=Date.now()||job.expires>Date.now()+3600000) throw Error('invalid_grant')
  const repo=realpathSync.native(job.repo)
  const ref='refs/heads/'+job.target
  git(repo,'check-ref-format',ref)
  if(resolve(git(repo,'rev-parse','--show-toplevel'))!==repo||
     git(repo,'remote','get-url','origin')!==job.remote||
     git(repo,'ls-remote','--exit-code','origin',ref).split(/\s/)[0]!==job.base||
     git(repo,'rev-parse','refs/remotes/origin/'+job.target)!==job.base)throw Error('wrong_base')
  const directory=join(homedir(),'.witchup-assistant','worktrees','wa-'+(job.branch?job.request:job.execution),basename(repo))
  const branch=job.branch??'codex/wa-'+job.execution
  if(!branch.startsWith('codex/')||branch===job.target)throw Error('wrong_branch')
  git(repo,'check-ref-format','refs/heads/'+branch)
  return {directory,branch}
}
export function verifyTree(job:Job,tree=plan(job)){
  if(realpathSync.native(tree.directory)!==tree.directory||
    realpathSync.native(git(tree.directory,'rev-parse','--path-format=absolute','--git-common-dir'))!==
    realpathSync.native(git(job.repo,'rev-parse','--path-format=absolute','--git-common-dir'))||
    git(tree.directory,'rev-parse','HEAD')!==job.base||
    git(tree.directory,'branch','--show-current')!==tree.branch||git(tree.directory,'status','--porcelain'))throw Error('invalid_tree')
  return tree
}
export function createTree(job:Job){
  const tree=plan(job)
  if(existsSync(dirname(tree.directory)))throw Error('workspace_held')
  for(let p=dirname(dirname(tree.directory));;p=dirname(p)){
    if(existsSync(p)&&!lstatSync(p).isDirectory())throw Error('unsafe_parent')
    if(p===dirname(p))break
  }
  git(job.repo,'worktree','add','-b',tree.branch,tree.directory,job.base)
  return verifyTree(job,tree)
}
export const digest=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex')

// Codex proposes text. Only a local, single-file approval can apply it.
// Retiring code moves the original into a recovery directory on the same volume.
export function edit(root:string,relative:string,before:string,after:string|null,until:number,active:()=>boolean){
  const parts=relative.split('/')
  if(!parts.every(p=>/^[\w.-]+$/.test(p)&&!p.endsWith('.')&&!/^\.git$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p))||
    !/\.(ts|tsx|js|go|py|md|css|html|json|rs|sql)$/.test(relative))throw Error('unsafe_path')
  let file=root
  if(realpathSync.native(root)!==root)throw Error('unsafe_path')
  for(const p of parts){
    file=join(file,p)
    const stat=lstatSync(file,{throwIfNoEntry:false})
    if(stat?.isSymbolicLink()||stat&&stat.nlink>1&&stat.isFile())throw Error('unsafe_path')
  }
  if(existsSync(file)&&realpathSync.native(file)!==file)throw Error('unsafe_path')
  const old=existsSync(file)?readFileSync(file):null
  if((old?digest(old):'new')!==before||(!old&&after===null))throw Error('changed')
  if(after!==null&&(typeof after!=='string'||!after.trim()||after.length>500000))throw Error('invalid_edit')
  if(!active()||!(Date.now()<until))throw Error('inactive')
  // The process-identity check can take seconds. Never use a pre-check copy
  // to overwrite an editor's changes made during that wait.
  if(old&&(realpathSync.native(file)!==file||digest(readFileSync(file))!==before))throw Error('changed')
  const backup=join(dirname(root),'recovery-'+digest(relative+before))
  if(old){
    if(existsSync(backup))throw Error('recovery_exists')
    renameSync(file,backup)
  }
  if(after!==null)writeFileSync(file,after,{flag:'wx'})
  return {relative,before,after:after===null?'retired':digest(after)}
}
