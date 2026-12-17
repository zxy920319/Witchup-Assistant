import {execFileSync} from 'node:child_process'
import {git} from './development.ts'
import {witch} from './dispatch.ts'
type Delivery={
  project:string;device:string;repo:string;remote:string;target:string;ticket:string;execution:string
  snapshot:string;branch:string;head:string;pr:number;evidence:Record<string,string>
  request:string;validation:string;testResult:'passed'|'failed'|'unknown'
}

export function gate(input:Delivery,c:any,pr:any){
  const task=c.context.ticket
  if(!c.assigned_to_caller||c.state!=='in_progress'||c.execution_id!==input.execution||
    c.ticket_id!==input.ticket||c.snapshot_id!==input.snapshot||c.device_id!==input.device||
    task.project_id!==input.project||!c.context.leaf||!c.context.ready||
    c.context.repository.canonical_url!==input.remote||
    c.context.repository.integration_branch!==input.target||c.context.inherited_target||
    !(task.type==='general'&&task.completion_gate==='work_completed'||
      task.type==='code'&&task.completion_gate==='merged'&&task.work_branch===input.branch))
    throw Error('manual_or_changed')
  if(input.testResult!=='passed'||!input.validation?.trim()||!task.definition.acceptance.length||
    task.definition.acceptance.some((a:any)=>a.required!==false&&!input.evidence[a.id]?.trim()))
    throw Error('missing_evidence')
  const sha=/^[a-f0-9]{40}$/
  if(!sha.test(input.head)||!sha.test(pr.mergeCommit?.oid)||pr.state!=='MERGED'||
    pr.headRefName!==input.branch||pr.headRefOid!==input.head||pr.baseRefName!==input.target||
    pr.url!==input.remote.slice(0,-4)+'/pull/'+input.pr||pr.isCrossRepository||
    ['CHANGES_REQUESTED','REVIEW_REQUIRED'].includes(pr.reviewDecision)||
    !Array.isArray(pr.statusCheckRollup)||pr.statusCheckRollup.some((x:any)=>
      !['SUCCESS','NEUTRAL','SKIPPED'].includes(x.conclusion||x.state)))throw Error('unverified_pr')
  return {pr:input.pr,head:input.head,result:pr.mergeCommit.oid}
}

export async function deliver(input:Delivery){
  if(!Number.isSafeInteger(input.pr)||input.pr<1||!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\.git$/.test(input.remote)||
    git(input.repo,'remote','get-url','origin')!==input.remote||git(input.repo,'rev-parse','HEAD')!==input.head||
    git(input.repo,'branch','--show-current')!==input.branch||git(input.repo,'status','--porcelain'))throw Error('wrong_checkout')
  const ticket_id=input.ticket
  const read=()=>witch(input,'context',{ticket_id})
  const c=await read()
  const pr=JSON.parse(execFileSync('gh.exe',['pr','view',String(input.pr),'--repo',input.remote.slice(19,-4),
    '--json','url,state,isCrossRepository,mergeCommit,headRefOid,headRefName,baseRefName,statusCheckRollup,reviewDecision'],
    {encoding:'utf8',windowsHide:true,timeout:30000}))
  const merge=gate(input,c,pr)
  git(input.repo,'check-ref-format','refs/heads/'+input.target)
  git(input.repo,'fetch','origin','refs/heads/'+input.target)
  git(input.repo,'merge-base','--is-ancestor',merge.head,merge.result)
  git(input.repo,'merge-base','--is-ancestor',merge.result,'FETCH_HEAD')
  const summary=[pr.url,input.target,merge.head,merge.result,input.validation].join(' ')
  const payload={ticket_id,request_id:input.request,row_version:c.row_version,snapshot_id:c.snapshot_id,
    execution_id:input.execution,summary,evidence:input.evidence,...(c.context.ticket.type==='code'?{merges:[merge]}:{})}
  try{await witch(input,'complete',payload)}catch{/* lost response: read back once, never auto-retry */}
  const final=await read()
  if(final.ticket_id!==ticket_id||final.state!=='done')throw Error('completion_unconfirmed')
  return {ticket_id,state:final.state,summary}
}
