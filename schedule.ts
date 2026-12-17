export function accepted(context:any){
  const deps=context.dependencies??[]
  const required=context.ticket.definition?.depends_on_ids??[]
  if(!context.ready||deps.some((d:any)=>d.state!=='done'||!d.completion_id)
    ||required.some((id:string)=>!deps.some((d:any)=>d.ticket_id===id)))throw Error('dependency_unconfirmed')
  return deps.map((d:any)=>({producer:d.ticket_id,result:d.completion_id,commit:d.result_commit??null}))
}

// One poll at a time per free slot, independent daemon and filesystem per grant.
export function pool(limit:number){
  const active=new Set<Promise<void>>()
  if(![1,2].includes(limit))throw Error('invalid_parallelism')
  return {
    poll(run:()=>Promise<void>){
      if(active.size>=limit)return false
      const task=Promise.resolve().then(run).catch(()=>console.error('development_pending')).finally(()=>active.delete(task))
      active.add(task)
      return true
    },
    drain:()=>Promise.all([...active])
  }
}

export function acceptedHandoff(sender:any,receiver:any,to:string){
  if(receiver.session_id!==to||sender.session_id===to||!receiver.assigned_to_caller||
    receiver.ticket_id!==sender.ticket_id||receiver.state!=='todo'||receiver.execution_id||
    receiver.snapshot_id!==sender.snapshot_id||receiver.row_version!==sender.row_version+1)
    throw Error('handoff_unconfirmed')
  return {producer:sender.session_id,execution:sender.execution_id,recipient:to,
    ticket:sender.ticket_id,snapshot:sender.snapshot_id,version:receiver.row_version}
}
