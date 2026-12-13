import assert from 'node:assert/strict'
import {Session as HeapInspector} from 'node:inspector/promises'
import {test} from 'node:test'
import {core,fixture,mountedFixture,caller,signal,actualAgent,policy,workflow,ticket} from './fixtures/runtime-host.mjs'

function installCreation(f,{supported=true}={}) {
 const calls=[]
 // Controlled native checkpoint seam, not an instantiated AgentLoop or disk durability claim.
 f.ports.flushSession=async()=>true
 f.ports.capabilities={...f.ports.capabilities,nativeInitialChildCwd:supported?'supported':'unsupported'}
 f.ports.createContinuable=async (exec,request)=>{
  calls.push(request)
  const child=actualAgent(request.childId,{parent:exec.agent.id,managed:true,cwd:request.cwd??exec.agent.session.header.cwd})
  f.agents.set(child.id,child)
  return {childId:child.id,messageId:'native-'+child.id}
 }
 return calls
}

test('RuntimeFacade native-created assignment never widens a parent grant revoked during child creation',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f),native=f.ports.createContinuable
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
 await f.apply('put-ticket',{localTicketId:'B',value:ticket()})
 await f.assign('old-child','flow',['A'])
 f.ports.createContinuable=async(exec,request)=>{
  await f.assign('old-child','flow',['B'])
  const receipt=await native(exec,request)
  await f.runtime.created(caller(receipt.childId),signal(),f.agents.get(receipt.childId))
  return receipt
 }
 const request={description:'Build A',prompt:'Implement',workflowId:'flow',ticketIds:['A']},exec=f.exec('old-child')
 const result=await f.runtime.delegate(caller('old-child'),request,exec)
 assert.equal(result.accepted,true)
 assert.equal(result.creation,'accepted')
 assert.equal(result.binding,'confirmed')
 assert.equal(result.assignment,'failed','the revoked parent grant makes the explicit assignment fail')
 assert.equal(result.recording,'failed')
 assert.equal(result.childId,calls[0].childId)
 assert.equal(calls.length,1)
 assert.deepEqual((await f.read(result.childId)).records.scope,{kind:'assigned',workflowId:null,ticketIds:[]})
 // Replay is not a new grant: restore the parent scope so this exact operation can be replayed,
 // and verify that replay itself never dispatches.
 await f.assign('old-child','flow',['A'])
 const replay=await f.runtime.delegate(caller('old-child'),request,exec)
 assert.equal(replay.replayed,true)
 assert.equal(replay.childId,result.childId)
 assert.equal(replay.assignment,'failed','the original failed grant is not rewritten as granted')
 assert.equal(calls.length,1,'replay never creates a second child')
})

test('a confirm mismatch keeps the accepted child, leaves assignment not attempted, and recovers through an explicit grant',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f)
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
 // The native child header cwd differs from the requested worktree, so confirm rejects the binding.
 f.ports.createContinuable=async(exec,request)=>{
  calls.push(request)
  const child=actualAgent(request.childId,{parent:exec.agent.id,managed:true,cwd:'/different-worktree'})
  f.agents.set(child.id,child)
  return {childId:child.id,messageId:'native-'+child.id}
 }
 let assignCalls=0
 const assign=f.runtime.assign
 f.runtime.assign=async(...args)=>{assignCalls+=1;return assign(...args)}
 const request={description:'Build A',prompt:'Implement A',worktree:'/trees/A',operationId:'confirm-mismatch',workflowId:'flow',ticketIds:['A']},exec=f.exec('root')
 const result=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(result.accepted,true)
 assert.equal(result.creation,'accepted')
 assert.equal(result.binding,'unconfirmed')
 assert.equal(result.assignment,'not-attempted','confirm failure never calls assign')
 assert.equal(result.recording,'failed')
 assert.equal(result.childId,calls[0].childId)
 assert.equal(calls.length,1)
 assert.equal(assignCalls,0)
 const assignmentFor=async()=>{const doc=await f.units.get('runtime_bindings').read();return doc?.assignments.find(row=>row.sessionId===result.childId)}
 assert.equal(await assignmentFor(),undefined,'the child gained no ticket scope')
 // A ticket scope is added explicitly to the existing child, never by creating another child.
 await f.runtime.assign(caller('root'),{sessionId:result.childId,workflowId:'flow',ticketIds:['A']},signal())
 assert.equal(assignCalls,1)
 const granted=await assignmentFor()
 assert.equal(granted.workflowId,'flow')
 assert.deepEqual(granted.ticketIds,['A'])
 const replay=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(replay.replayed,true)
 assert.equal(replay.childId,result.childId)
 assert.equal(replay.binding,'unconfirmed','the original failed confirm is not rewritten')
 assert.equal(replay.assignment,'not-attempted','no implicit grant is recorded in the original result')
 assert.equal(replay.recovery.binding,'unknown')
 assert.equal(replay.recovery.assignment,'granted','current state is verified from the existing assignment')
 assert.equal(calls.length,1,'replay never creates a second child')
 assert.equal(assignCalls,1,'replay never grants implicitly')
})

test('a native child identity mismatch keeps the receipt child and never assigns',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f)
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
 let actualChildId
 f.ports.createContinuable=async(exec,request)=>{
  calls.push(request)
  const child=actualAgent('receipt-'+request.childId,{parent:exec.agent.id,managed:true,cwd:request.cwd??exec.agent.session.header.cwd})
  actualChildId=child.id
  f.agents.set(child.id,child)
  return {childId:child.id,messageId:'native-'+child.id}
 }
 let assignCalls=0
 const assign=f.runtime.assign
 f.runtime.assign=async(...args)=>{assignCalls+=1;return assign(...args)}
 const result=await f.runtime.delegate(caller('root'),{description:'Build A',prompt:'Implement A',worktree:'/trees/A',operationId:'identity-mismatch',workflowId:'flow',ticketIds:['A']},f.exec())
 assert.equal(result.accepted,true)
 assert.equal(result.creation,'accepted')
 assert.equal(result.childId,actualChildId,'the receipt child identity is preserved')
 assert.notEqual(result.childId,calls[0].childId,'the native receipt differs from the planned identity')
 assert.equal(result.binding,'unconfirmed')
 assert.equal(result.assignment,'not-attempted')
 assert.equal(calls.length,1)
 assert.equal(assignCalls,0)
})

test('an uncertain assignment keeps the confirmed binding and child identity and replay never re-assigns',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f)
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
 let assignCalls=0
 f.runtime.assign=async()=>{assignCalls+=1;throw new core.ControlsError('storage-uncertain','assignment commit outcome is unknown')}
 const request={description:'Build A',prompt:'Implement A',worktree:'/trees/A',operationId:'assign-uncertain',workflowId:'flow',ticketIds:['A']},exec=f.exec('root')
 const result=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(result.accepted,true)
 assert.equal(result.childId,calls[0].childId)
 assert.equal(result.creation,'accepted')
 assert.equal(result.binding,'confirmed')
 assert.equal(result.assignment,'unknown','a storage-uncertain submission is unknown, not failed')
 assert.equal(result.recording,'failed')
 assert.equal(calls.length,1)
 assert.equal(assignCalls,1)
 const binding=(await f.runtime.worktreeAction(caller('root'),'root',{action:'read'},signal())).rows[0]
 assert.equal(binding.value.outcome,'confirmed','an uncertain assignment does not downgrade the confirmed binding')
 assert.equal(binding.value.diagnostic,null)
 f.runtime.assign=async()=>{assignCalls+=1;throw new Error('replay must not assign')}
 const replay=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(replay.replayed,true)
 assert.equal(replay.childId,result.childId)
 assert.equal(replay.binding,'confirmed')
 assert.equal(replay.assignment,'unknown')
 assert.equal(replay.recovery.assignment,'unknown')
 assert.equal(calls.length,1,'replay never creates a second child')
 assert.equal(assignCalls,1,'replay never re-attempts assignment')
})

test('delegate preserves an accepted child and distinguishes lost acknowledgements from known non-commit',async t=>{
 for(const effect of ['binding','assignment'])for(const ack of ['lost','false','not-committed'])await t.test(`${effect}: ${ack}`,async t=>{
  const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f),native=f.ports.createContinuable
  await f.apply('put-workflow',{value:workflow})
  await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
  const units=f.ports.openUnitStorage.bind(f.ports)
  let row=effect==='assignment'?await f.units.get('runtime_bindings').read():undefined
  let submitted=0,armed=true
  const isEffect=next=>effect==='binding'?next.rows.some(row=>row.value.outcome==='confirmed'):next.assignments.length>0
  function open(parse){
   const persist=next=>{
    if(armed&&ack==='not-committed'&&isEffect(next)){submitted+=1;throw Object.assign(new Error('write not committed'),{committed:false})}
    row=structuredClone(next)
    if(armed&&ack==='lost'&&isEffect(next)){submitted+=1;throw new Error('acknowledgement unavailable')}
   }
   const storage=core.createDomainVersionedStorage({
    get(){return row},async put(_,next){persist(next)},async update(_,mutate){const next=mutate(row);persist(next);return next},
   },'data',parse)
   return {read:storage.read.bind(storage),async compareAndSwap(rev,next){
    if(armed&&ack==='false'&&isEffect(next)){submitted+=1;return false}
    return storage.compareAndSwap(rev,next)
   }}
  }
  let current
  if(effect==='binding')f.ports.openUnitStorage=(name,parse)=>name.startsWith('worktrees_')?Promise.resolve(current??=open(parse)):units(name,parse)
  else f.ports.openRuntimeStorage=parse=>Promise.resolve(current??=open(parse))
  await f.reopen()
  f.ports.createContinuable=async(exec,request)=>{const receipt=await native(exec,request);await f.created(f.agents.get(receipt.childId));return receipt}
  const request={description:'Build A',prompt:'Implement A',worktree:'/trees/A',operationId:`${effect}-${ack}`,workflowId:'flow',ticketIds:['A']}
  const result=await f.runtime.delegate(caller('root'),request,f.exec())
  assert.equal(result.creation,'accepted')
  assert.equal(result.childId,calls[0].childId)
  assert.equal(submitted,ack==='false'?32:1)
  assert.equal(isEffect(row),ack==='lost','only the lost acknowledgement persisted the effect')
  assert.equal(result.binding,effect==='binding'?(ack==='lost'?'unknown':'unconfirmed'):'confirmed')
  assert.equal(result.assignment,effect==='assignment'?(ack==='lost'?'unknown':'failed'):'not-attempted')
  if(ack!=='false')await assert.rejects(current.read(),{code:'storage-uncertain'})
  // Reopen a fresh handle: current evidence may now be available, but not change the old receipt.
  current=undefined;armed=false;await f.reopen()
  const replay=await f.runtime.delegate(caller('root'),request,f.exec())
  assert.deepEqual([replay.childId,replay.binding,replay.assignment,replay.replayed],[result.childId,result.binding,result.assignment,true])
  assert.equal(replay.recovery.binding,effect==='binding'&&ack!=='lost'?'unknown':'confirmed')
  assert.equal(replay.recovery.assignment,effect==='assignment'&&ack==='lost'?'granted':'unknown')
  assert.equal(calls.length,1)
  if(effect==='binding')assert.deepEqual((await f.read(result.childId)).records.scope,{kind:'assigned',workflowId:null,ticketIds:[]})
 })
})

test('replaying a legacy failed result reports conservative effects and never dispatches or grants',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f)
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
 f.ports.flushSession=async()=>false
 const request={description:'Build A',prompt:'Implement A',worktree:'/trees/A',operationId:'legacy-failed',workflowId:'flow',ticketIds:['A']},exec=f.exec('root')
 const first=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(first.accepted,true)
 assert.equal(first.binding,'unknown')
 assert.equal(calls.length,1)
 // Replace the durable result with the legacy shape that predates the effect fields.
 const journalName=[...f.units.keys()].find(name=>name.startsWith('delegation_'))
 const journal=f.units.get(journalName),raw=await journal.read()
 const legacy={...raw,revision:raw.revision+1,rows:raw.rows.map(row=>({...row,result:{accepted:true,childId:row.childId,messageId:'legacy-'+row.childId,recording:'failed',diagnostic:'legacy failure'}}))}
 assert.equal(await journal.compareAndSwap(raw.revision,legacy),true)
 let assignCalls=0
 const assign=f.runtime.assign
 f.runtime.assign=async(...args)=>{assignCalls+=1;return assign(...args)}
 const replay=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(replay.replayed,true)
 assert.equal(replay.childId,first.childId)
 assert.equal(replay.creation,'accepted','a legacy accepted=true keeps native acceptance')
 assert.equal(replay.binding,'unknown','a legacy failure is never guessed into a confirmed binding')
 assert.equal(replay.assignment,'unknown','a legacy failure is never guessed into a grant')
 assert.equal(replay.recovery.assignment,'unknown')
 assert.equal(calls.length,1,'replay never creates a child')
 assert.equal(assignCalls,0,'replay never grants implicitly')
 f.runtime.assign=assign
})

test('managed delegate creation records S before the header checkpoint without granting the ticket',async t=>{
 for(const confirmed of [false,true])await t.test(confirmed?'confirmed header':'unavailable header checkpoint',async t=>{
  const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f),native=f.ports.createContinuable
  await f.apply('put-workflow',{value:workflow})
  await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
  const rowsFor=async childId=>(await f.units.get('runtime_bindings').read()).assignments.filter(row=>row.sessionId===childId)
  const beforeConfirmation=[]
  f.ports.createContinuable=async(exec,request)=>{
   const receipt=await native(exec,request)
   const child=f.agents.get(receipt.childId)
   await f.created(child)
   await f.event(child,'agent-status',{status:'running'})
   return receipt
  }
  f.ports.flushSession=async childId=>{beforeConfirmation.push(...await rowsFor(childId));return confirmed}
  let assignmentAttempts=0
  const assign=f.runtime.assign.bind(f.runtime)
  f.runtime.assign=(...args)=>{assignmentAttempts+=1;return assign(...args)}
  const request={description:'Build A',prompt:'Implement A',worktree:'/trees/A',operationId:'managed-checkpoint',workflowId:'flow',ticketIds:['A']}
  const result=await f.runtime.delegate(caller('root'),request,f.exec())
  assert.equal(result.creation,'accepted')
  assert.equal(result.binding,confirmed?'confirmed':'unknown')
  assert.equal(result.assignment,confirmed?'granted':'not-attempted')
  assert.deepEqual(beforeConfirmation,[],'a native run is not a task assignment')
  assert.deepEqual((await rowsFor(result.childId)).map(row=>[row.workflowId,row.ticketIds]),confirmed?[['flow',['A']]]:[])
  const owner=await f.read()
  assert.equal(owner.windows.S.used,1)
  assert.equal(owner.windows.executions.find(row=>row.executionId===request.operationId).state,'running')
  assert.deepEqual((await f.read(result.childId)).records.scope,{kind:'assigned',workflowId:confirmed?'flow':null,ticketIds:confirmed?['A']:[]})
  const replay=await f.runtime.delegate(caller('root'),request,f.exec())
  assert.deepEqual([replay.childId,replay.binding,replay.assignment,replay.replayed],[result.childId,result.binding,result.assignment,true])
  assert.equal(replay.recovery.assignment,confirmed?'granted':'unknown')
  assert.equal(assignmentAttempts,confirmed?1:0,'replay does not retry the business assignment')
  assert.equal(calls.length,1)
 })
})

test('a result journal write failure preserves actual effects and marks only persistence failed',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f)
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
 const open=f.ports.openUnitStorage.bind(f.ports),patched=new WeakSet()
 f.ports.openUnitStorage=async(name,parse)=>{
  const store=await open(name,parse)
  if(name.startsWith('delegation_')&&!patched.has(store)){
   patched.add(store)
   const cas=store.compareAndSwap.bind(store)
   let writes=0
   store.compareAndSwap=async(...args)=>{writes+=1;if(writes>1)throw new core.ControlsError('storage-uncertain','delegation result write outcome unknown');return cas(...args)}
  }
  return store
 }
 const request={description:'Build A',prompt:'Implement A',worktree:'/trees/A',operationId:'result-write-failed',workflowId:'flow',ticketIds:['A']}
 const result=await f.runtime.delegate(caller('root'),request,f.exec())
 assert.equal(result.accepted,true)
 assert.equal(result.creation,'accepted')
 assert.equal(result.binding,'confirmed','the actual header confirmation is preserved')
 assert.equal(result.assignment,'granted','the actual assignment is preserved even when the result write fails')
 assert.equal(result.recording,'failed')
 assert.equal(result.persistence,'failed')
 assert.equal(result.childId,calls[0].childId)
 assert.equal(calls.length,1)
 const replay=await f.runtime.delegate(caller('root'),request,f.exec())
 assert.equal(replay.replayed,true)
 assert.equal(replay.accepted,true,'the durable binding still proves native acceptance')
 assert.equal(replay.childId,result.childId)
 assert.equal(replay.recording,'unknown')
 assert.equal(replay.recovery.binding,'confirmed')
 assert.equal(replay.recovery.assignment,'granted')
 assert.equal(calls.length,1,'the crash-window replay never creates another child')
})

test('mounted native public history and worktree tools use the RuntimeFacade with authenticated caller scope',async t=>{
 const f=await mountedFixture(t)
 await f.runtime.savePolicy({kind:'user',principalId:'user:operator',sessionId:null},policy(),0,signal())
 await f.runtime.applyInstrument(caller('root'),'root',{action:'put-workflow',operationId:'mounted-history-flow',expectedRevision:0,workflowId:'flow',value:workflow},signal())
 const history=await f.execute('mattpocock_history',{request:{action:'query',query:{kind:'workflow'}}})
 assert.equal(history.isError,false)
 assert.equal(history.value.total,1)
 assert.equal(Object.hasOwn(history.value.rows[0],'snapshot'),false)
 const worktrees=await f.execute('mattpocock_worktree',{request:{action:'read'}})
 assert.equal(worktrees.isError,false)
 assert.equal(worktrees.value.schemaVersion,2)
 assert.equal(worktrees.value.kind,'current')
 assert.equal(worktrees.value.collections.binding.total,0)
 assert.equal(worktrees.value.collections.binding.more,false)
 assert.equal(worktrees.value.collections.observation.total,0)
 assert.equal(worktrees.value.collections.observation.more,false)
 const bindings=await f.execute('mattpocock_worktree',{request:{action:'read',query:{kind:'binding'}}})
 assert.equal(bindings.isError,false)
 assert.deepEqual(bindings.value.rows,[])
 const child=await f.execute('mattpocock_history',{request:{action:'query',query:{}}},f.child)
 assert.equal(child.isError,true)
})

test('the mounted worktree tool lets every advertised action through its host gate',async t=>{
 const f=await mountedFixture(t)
 await f.saveEnabledFixturePolicy({extensionEnabled:true,defaults:{},workspaceOverrides:{W:{workspace:{enabled:true}}}})
 const cases=[
  [{action:'read'},null],
  [{action:'update',command:{operationId:'gate-update',bindingId:'missing-binding',expectedRevision:0,state:'cleaned'}},/binding does not belong to this owner/],
  [{action:'update-observation',command:{operationId:'gate-observation',observationId:'missing-observation',expectedRevision:0,state:'cleaned'}},/observation does not belong to this owner/],
  [{action:'reconcile',operationId:'gate-reconcile'},/unknown binding operation/],
 ]
 for(const [request,expectedError] of cases){
  const result=await f.execute('mattpocock_worktree',{request})
  assert.equal(result.isError,expectedError!==null,request.action)
  if(expectedError!==null)assert.match(result.error.message,expectedError,request.action+' must reach the runtime')
 }
})

test('RuntimeFacade delegation observes native-created child execution without making advisory limits a creation veto',async t=>{
 const f=await fixture(t,{initialPolicy:policy({enabled:true,ticketWindowSize:1,runningSubagentLimit:1})}),calls=installCreation(f),native=f.ports.createContinuable
 f.ports.createContinuable=async(exec,request)=>{const receipt=await native(exec,request);await f.runtime.created(caller(receipt.childId),signal(),f.agents.get(receipt.childId));return receipt}
 const request={description:'Research',prompt:'Inspect'}
 const first=await f.runtime.delegate(caller('root'),request,f.exec())
 await f.runtime.delegate(caller('root'),request,f.exec())
 const active=await f.read()
 assert.equal(active.windows.S.used,2)
 assert.equal(active.windows.S.overcommitted,true)
 assert.equal(calls.length,2)
 // The window counts subagents that are actually running, so a finished run frees its slot even when
 // the durable session survives and can be woken again.
 const previous=f.agents.get(first.childId)
 f.agents.delete(first.childId)
 await f.event(previous)
 const parked=await f.read()
 assert.equal(parked.windows.S.used,1,'a finished run no longer occupies a running slot')
 assert.equal(parked.windows.S.byState.released,1)
 // Waking the same child session runs it again: the lane is re-admitted with a new generation so S
 // keeps counting subagents that are running, not runs that once started.
 const revived=actualAgent(first.childId,{parent:'root',managed:true})
 await f.created(revived)
 const awake=await f.read()
 assert.equal(awake.windows.S.used,2,'a woken lane is running again and occupies a slot')
 assert.equal(awake.windows.S.byState.running,1)
 assert.equal(awake.windows.executions.filter(row=>row.generation>1).length,1,'the wake re-admitted the same execution as a new generation')
 assert.notEqual(awake.windows.runtimeKnowledge.reason,'unmanaged-or-late-native-creation','a recognized wake is not unmanaged native activity')
})

test('managed delegate disposal drops runtime objects and preserves only the resumable lane',async t=>{
 const f=await fixture(t,{known:true,initialPolicy:policy()}),calls=installCreation(f),native=f.ports.createContinuable
 f.ports.createContinuable=async(exec,request)=>{const receipt=await native(exec,request);await f.created(f.agents.get(receipt.childId));return receipt}
 const request={description:'Research',prompt:'Inspect',operationId:'resumable-lane'}
 async function runLane(){
  const exec=f.exec(),result=await f.runtime.delegate(caller('root'),request,exec)
  const old=f.agents.get(result.childId),refs={Agent:new WeakRef(old),Session:new WeakRef(old.session),tool:new WeakRef(exec)}
  const windows=async()=>{const {windows}=await f.read();return {used:windows.S.used,revision:windows.revision,rows:windows.executions.filter(row=>row.executionId===request.operationId).map(row=>[row.generation,row.state])}}
  await f.event(old,'subagent-start',{provider:'spawn',runId:'first-run',local:true})
  await f.event(old,'agent-status',{status:'running'})
  const active=await windows()
  await f.event(old,'subagent-end',{provider:'spawn',runId:'first-run',local:true,stopReason:'completed'})
  f.agents.delete(old.id)
  await f.event(old)
  const parked=await windows()
  const terminal=(await f.read()).nativeExecutions.find(row=>row.sessionId===old.id)
  await f.event(old)
  const duplicate=await windows()
  const revived=actualAgent(old.id,{parent:'root',managed:true})
  await f.created(revived)
  const awake=await windows()
  await f.event(old)
  const late=await windows()
  const replay=await f.runtime.delegate(caller('root'),request,f.exec())
  return {refs,result,replay,active,parked,terminal,duplicate,awake,late}
 }
 const {refs,result,replay,active,parked,terminal,duplicate,awake,late}=await runLane()
 const inspector=new HeapInspector()
 inspector.connect()
 try {
  for(let i=0;i<6;i++){await new Promise(setImmediate);await inspector.post('HeapProfiler.collectGarbage')}
 }finally{inspector.disconnect()}
 const retained=Object.entries(refs).filter(([,ref])=>ref.deref()!==undefined).map(([name])=>name)
 assert.deepEqual(retained,[],'the live Runtime must not retain disposed Agent/Session/tool objects')
 assert.deepEqual([active.used,active.rows],[1,[[1,'running']]])
 assert.deepEqual([parked.used,parked.rows],[0,[[1,'released']]])
 assert.deepEqual([terminal.runId,terminal.outcome],['first-run','completed'])
 assert.deepEqual(duplicate,parked,'duplicate disposal does not change window evidence')
 assert.deepEqual([awake.used,awake.rows],[1,[[1,'released'],[2,'running']]])
 assert.deepEqual(late,awake,'the old disposal cannot affect the new generation')
 assert.equal(calls.length,1)
 assert.deepEqual([replay.childId,replay.binding,replay.assignment,replay.replayed],[result.childId,'confirmed','granted',true])
})

test('RuntimeFacade scopes policy grants to this owner and confirmed children and keeps personal views out of shared history',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
 await f.assign('old-child','flow',['A'])
 await f.grants.compareAndSwap(0,{schemaVersion:1,revision:1,grants:[{sessionId:'root',enabled:true},{sessionId:'old-child',enabled:false},{sessionId:'other',enabled:true},{sessionId:'stranger',enabled:true}]})
 assert.deepEqual((await f.read()).policyGrants.grants.map(row=>row.sessionId),['root','old-child'])
 await f.apply('put-decision',{decisionId:'private-view',value:{question:'pending',status:'custom',pending:true}})
 await f.runtime.applyInstrument({kind:'user',principalId:'user:operator',sessionId:null},'root',{action:'set-decision-view',operationId:'private-reading',expectedRevision:0,workflowId:'flow',decisionId:'private-view',value:{read:true,hidden:true}},signal())
 await assert.rejects(f.runtime.historyAction(caller('root'),'root',{action:'query',query:{kind:'viewer'}},signal()),/personal|viewer|unsupported/)
 const page=await f.runtime.historyAction(caller('root'),'root',{action:'query',query:{kind:'decision'}},signal())
 const detail=await f.runtime.historyAction(caller('root'),'root',{action:'detail',historyIds:page.rows.map(row=>row.historyId)},signal())
 assert(detail.rows.every(row=>!Object.hasOwn(row.snapshot,'view')&&!Object.hasOwn(row.snapshot,'hidden')))
})

test('RuntimeFacade reports history and notification recording uncertainty without denying committed business input',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 const journal=f.units.get('runtime_bindings'),save=journal.compareAndSwap.bind(journal)
 journal.compareAndSwap=async()=>{throw new Error('outbox persistence failed after business commit')}
 const result=await f.apply('put-decision',{decisionId:'committed',value:{question:'still saved',status:'custom',pending:true}},'root',{kind:'user',principalId:'user:operator',sessionId:null})
 assert.equal(result.snapshot.decisions[0].value.question,'still saved')
 assert.equal(result.notificationRecording,'failed')
 journal.compareAndSwap=save
 const open=f.ports.openUnitStorage.bind(f.ports)
 f.ports.openUnitStorage=async(name,parse)=>{const store=await open(name,parse);if(name.startsWith('history_'))store.compareAndSwap=async()=>{throw new Error('history recording unavailable')};return store}
 await f.reopen()
 const next=await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
 assert.equal(next.snapshot.tickets[0].localTicketId,'A')
 const current=await f.read()
 assert(current.health.some(row=>row.scope==='history'&&row.status==='unknown'))
 assert.equal(current.records.decisions[0].value.pending,true)
})

test('RuntimeFacade retains discarded bindings until cleaned and purges derived history without resurrecting old source versions',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f)
 const created=await f.runtime.delegate(caller('root'),{description:'Build',prompt:'Implement',worktree:'/trees/archive',operationId:'archive-tree'},f.exec())
 const act=request=>f.runtime.worktreeAction(caller('root'),'root',request,signal())
 const first=(await act({action:'read'})).rows[0]
 const discarded=await act({action:'update',command:{operationId:'discard',bindingId:first.bindingId,expectedRevision:first.revision,state:'discarded'}})
 assert.equal((await f.read()).worktreeBindings.length,1)
 await act({action:'update',command:{operationId:'clean',bindingId:first.bindingId,expectedRevision:discarded.revision,state:'cleaned'}})
 assert.equal((await f.read()).worktreeBindings.length,0)
 const hist=request=>f.runtime.historyAction(caller('root'),'root',request,signal())
 const page=await hist({action:'query',query:{kind:'worktree'}})
 assert.equal(page.total,4)
 const purged=await hist({action:'purge',historyIds:page.rows.map(row=>row.historyId)})
 assert.equal(purged.scope,'derived-session-history')
 assert.equal(purged.sourceRecordsDeleted,false)
 assert.equal(purged.nativeConversationDeleted,false)
 await f.read();await f.reopen();await f.read()
 const detail=await hist({action:'detail',historyIds:page.rows.map(row=>row.historyId)})
 assert(detail.rows.every(row=>row.purged&&row.snapshot===null&&row.source===null))
 assert.equal((await act({action:'read'})).rows[0].history.length,4)
 assert.equal(calls.length,1)
 assert.equal(f.agents.get(created.childId).session.header.cwd,'/trees/archive')
})

test('RuntimeFacade rejects unsupported cwd and forged routing before effects, and preserves actual parent assignment scope',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f,{supported:false})
 const delegate=request=>f.runtime.delegate(caller('root'),request,f.exec())
 await assert.rejects(delegate({description:'Build',prompt:'Implement',worktree:'/trees/A'}),/unsupported/)
 assert.equal(calls.length,0)
 assert.equal((await f.runtime.worktreeAction(caller('root'),'root',{action:'read'},signal())).rows.length,0)
 for(const forged of [{childId:'spoof'},{model:'override'},{modelOptions:{}},{ownerSessionId:'other'}])await assert.rejects(delegate({description:'Build',prompt:'Implement',...forged}),/unknown|unsupported|invalid|field/)
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
 await f.apply('put-ticket',{localTicketId:'B',value:ticket()})
 await f.assign('old-child','flow',['A'])
 await assert.rejects(f.runtime.delegate(caller('old-child'),{description:'Build',prompt:'Implement',workflowId:'flow',ticketIds:['B']},f.exec('old-child')),/assignment|scope|grant/)
 assert.equal(calls.length,0)
 const accepted=await f.runtime.delegate(caller('old-child'),{description:'Build',prompt:'Implement',workflowId:'flow',ticketIds:['A']},f.exec('old-child'))
 assert.equal(accepted.accepted,true)
 assert.deepEqual((await f.read(accepted.childId)).records.scope,{kind:'assigned',workflowId:'flow',ticketIds:['A']})
})

test('RuntimeFacade keeps accepted child identity when native header checkpoint fails and never redispatches',async t=>{
 const f=await fixture(t),calls=installCreation(f)
 f.ports.flushSession=async()=>false
 const request={description:'Build',prompt:'Implement',worktree:'/trees/uncertain',operationId:'checkpoint-failure'},exec=f.exec()
 const result=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(result.accepted,true)
 assert.equal(result.recording,'failed')
 const row=(await f.runtime.worktreeAction(caller('root'),'root',{action:'read'},signal())).rows[0]
 assert.equal(row.value.acceptance,'accepted')
 assert.equal(row.value.outcome,'accepted-unknown')
 const replay=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(replay.accepted,true)
 assert.equal(replay.childId,result.childId)
 assert.equal(calls.length,1)
 f.ports.flushSession=async()=>true
 const reconciled=await f.runtime.worktreeAction(caller('root'),'root',{action:'reconcile',operationId:'checkpoint-failure'},signal())
 assert.equal(reconciled.value.outcome,'confirmed')
})

test('RuntimeFacade injects changed or unconfirmed active context, keeps pending obligations, and retains explicit conclusions',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket('partial','ticket-secret')})
 await f.apply('put-decision',{decisionId:'D',value:{question:'question-secret',status:'custom',pending:true,result:'durable useful conclusion'}})
 const act=request=>f.runtime.historyAction(caller('root'),'root',request,signal())
 await act({action:'set-context',kind:'ticket',recordId:JSON.stringify(['flow','A']),included:false})
 await act({action:'set-context',kind:'decision',recordId:JSON.stringify(['flow','D']),included:false})
 const preStep=step=>f.runtime.preStep(caller('root'),signal(),[],step)
 const messages=await preStep('1:1')
 assert.equal(messages.length,1)
 const text=messages[0].content[0].text
 assert(!text.includes('ticket-secret'))
 assert(text.includes('question-secret'),'pending obligations cannot be hidden')
 assert.equal((await f.read()).records.tickets.length,1,'UI keeps full current records')
 const retry=await preStep('1:2')
 assert.equal(retry.length,1,'the next step still has no actual surface visibility proof')
 assert.equal(retry[0].content[0].text,text)
 assert(!f.runtime.context(caller('root')).includes('question-secret'),'system context is short tool pointers, not repeated instrument payload')
 await f.apply('put-decision',{decisionId:'D',value:{question:'question-secret',pending:false,awaitingImplementation:false,status:'custom'}})
 await act({action:'set-context',kind:'decision',recordId:JSON.stringify(['flow','D']),included:true})
 assert.equal(await f.runtime.postExecute(caller('root'),f.exec(),{isError:false,value:null},'1:2'),undefined,'tool results never publish the changed view')
 assert.deepEqual(await preStep('1:2'),[],'only one bounded current view per admitted step')
 const changed=await preStep('1:3')
 assert.equal(changed.length,1)
 assert(changed[0].content[0].text.includes('durable useful conclusion'))
 assert(!changed[0].content[0].text.includes('question-secret'))
})

test('RuntimeFacade history preserves native window payloads and real configuration changes without claiming old history',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
 await f.window('reserve','A')
 await f.window('release','A',{generation:1})
 const page=await f.runtime.historyAction(caller('root'),'root',{action:'query',query:{kind:'ticket-window',recordId:JSON.stringify(['flow','A'])}},signal())
 assert.equal(page.total,2)
 const detail=await f.runtime.historyAction(caller('root'),'root',{action:'detail',historyIds:page.rows.map(row=>row.historyId)},signal())
 assert.deepEqual(detail.rows.map(row=>row.snapshot.payload.action),['reserve','release'])
 assert(detail.rows.every(row=>row.source.kind==='program'&&row.source.recordedAt===null))
 const cfg=()=>f.runtime.historyAction(caller('root'),'root',{action:'query',query:{kind:'configuration'}},signal())
 const before=await cfg()
 assert(before.total>=1)
 await f.save(policy({enabled:true,ticketWindowSize:9,runningSubagentLimit:9}))
 const after=await cfg()
 assert.equal(after.total,before.total+1)
 assert.equal(before.rows[0].source.coverage,'snapshot-only')
 assert.equal(after.rows.at(-1).source.coverage,'recorded-history')
})

test('RuntimeFacade captures authored ticket versions without repeat growth and isolates owner history',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket('partial','first')})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket('repair','second')})
 const read=()=>f.runtime.historyAction(caller('root'),'root',{action:'query',query:{kind:'ticket',recordId:JSON.stringify(['flow','A'])}},signal())
 const page=await read()
 assert.equal(page.total,2)
 assert.equal(Object.hasOwn(page.rows[0],'snapshot'),false)
 const detail=await f.runtime.historyAction(caller('root'),'root',{action:'detail',historyIds:page.rows.map(row=>row.historyId)},signal())
 assert.deepEqual(detail.rows.map(row=>row.snapshot.summary),['first','second'])
 assert.equal(detail.rows[0].source.kind,'authored')
 assert.equal(detail.rows[0].source.author.principalId,'agent:root')
 assert.equal(typeof detail.rows[0].source.recordedAt,'number')
 await f.read();await f.read()
 assert.equal((await read()).total,2)
 await assert.rejects(f.runtime.historyAction(caller('old-child'),'old-child',{action:'query',query:{}},signal()),/coordinator/)
 assert.equal((await f.runtime.historyAction(caller('other'),'other',{action:'query',query:{kind:'ticket'}},signal())).total,0)
})

test('delegate binding-first creation persists intent, confirms the prepared worktree header and assigns its tickets',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f),native=f.ports.createContinuable
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
 f.ports.createContinuable=async(exec,request)=>{
  const before=await f.runtime.worktreeAction(caller('root'),'root',{action:'read'},signal())
  assert.equal(before.rows.length,1)
  assert.equal(before.rows[0].value.plannedChildSessionId,request.childId)
  assert.equal(before.rows[0].value.outcome,'pending')
  assert.equal(before.rows[0].value.requestedCwd,'/trees/A')
  assert.equal(before.rows[0].value.task,'Build A')
  assert.deepEqual(before.rows[0].value.ticketIds,['A'])
  return native(exec,request)
 }
 const request={description:'Build A',prompt:'Implement A',worktree:'/trees/A',operationId:'bind-A',workflowId:'flow',ticketIds:['A']}
 const first=await f.runtime.delegate(caller('root'),request,f.exec())
 assert.equal(first.accepted,true)
 assert.equal(calls.length,1,'one prepared worktree creates exactly one child')
 assert.equal(calls[0].cwd,'/trees/A')
 const binding=await f.runtime.worktreeAction(caller('root'),'root',{action:'read'},signal())
 const row=binding.rows[0]
 assert.equal(row.value.actualChildSessionId,first.childId)
 assert.equal(row.value.requestedCwd,'/trees/A')
 assert.equal(row.value.actualCwd,'/trees/A')
 assert.equal(row.value.task,'Build A')
 assert.deepEqual(row.value.ticketIds,['A'])
 assert.equal(row.value.outcome,'confirmed')
 assert.deepEqual((await f.read(first.childId)).records.scope,{kind:'assigned',workflowId:'flow',ticketIds:['A']},'delegate assigns the real child in the same creation')
 assert.equal((await f.read()).worktreeBindings.length,1)
 assert.equal(Object.hasOwn((await f.read()).worktreeBindings[0],'history'),false)
 // An upgrade can no longer confirm a new explicit cwd, but can still report
 // the saved receipt and must not write another intent or create another child.
 f.ports.capabilities={...f.ports.capabilities,nativeInitialChildCwd:'unsupported'}
 assert.deepEqual(await f.runtime.delegate(caller('root'),request,f.exec()).then(result=>[result.childId,result.binding,result.replayed]),[first.childId,'confirmed',true])
 await assert.rejects(f.runtime.delegate(caller('root'),{...request,operationId:'alpha-new'},f.exec()),{code:'unsupported'})
 await assert.rejects(f.runtime.worktreeAction(caller('root'),'root',{action:'reconcile',operationId:'bind-A'},signal()),{code:'unsupported'})
 assert.equal(calls.length,1)
 assert.deepEqual(await f.runtime.worktreeAction(caller('root'),'root',{action:'read'},signal()),binding)
})

test('RuntimeFacade delegates an uninstrumented child with native inherited cwd and durable call identity',async t=>{
 const f=await fixture(t),calls=installCreation(f),exec=f.exec('root','delegate-inherited')
 const request={description:'Research',prompt:'Inspect independently'}
 const first=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(first.accepted,true)
 assert.equal(calls.length,1)
 assert.equal(calls[0].provider,'spawn')
 assert.equal(calls[0].label,'Research')
 assert.equal(calls[0].prompt,'Inspect independently')
 assert.equal(Object.hasOwn(calls[0],'cwd'),false)
 assert.equal(first.childId,calls[0].childId)
 const replay=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(replay.childId,first.childId)
 assert.equal(replay.replayed,true)
 assert.equal(calls.length,1)
 const inherited=await f.runtime.worktreeAction(caller('root'),'root',{action:'read'},signal())
 assert.equal(inherited.rows.length,1,'an omitted worktree is recorded as an inherit intent, never as no relationship')
 assert.equal(inherited.rows[0].value.requestedCwd,null)
 assert.equal(inherited.rows[0].value.actualChildSessionId,first.childId)
 assert.equal(typeof inherited.rows[0].value.actualCwd,'string')
 assert.equal(inherited.rows[0].value.outcome,'confirmed')
 assert.equal((await f.read()).worktreeBindings[0].cleanupDue,false,'a live lane is not cleanup-due')
 await f.event(f.agents.get(first.childId))
 f.agents.delete(first.childId)
 assert.equal((await f.read()).worktreeBindings[0].cleanupDue,true,'an ended but unreported lane is cleanup-due')
 await f.reopen()
 const recovered=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(recovered.childId,first.childId)
 assert.equal(calls.length,1)
})

test('a cold reload re-admits existing managed leases without changing their business assignments',async t=>{
 const f=await fixture(t,{known:true,initialPolicy:policy()}),calls=installCreation(f),native=f.ports.createContinuable
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
 f.ports.createContinuable=async(exec,request)=>{const receipt=await native(exec,request);await f.created(f.agents.get(receipt.childId));return receipt}
 const first=await f.runtime.delegate(caller('root'),{description:'Reloaded lane',prompt:'Keep working',operationId:'reload-lane',workflowId:'flow',ticketIds:['A']},f.exec())
 assert.equal(first.accepted,true)
 assert.equal(calls.length,1)
 // The native host keeps the session resident across the plugin reload.
 const child=f.agents.get(first.childId)
 child.status='running'
 await f.event(child,'agent-status',{status:'running'})
 const store=f.units.get('runtime_bindings'),before=await store.read()
 assert.deepEqual(before.assignments.map(row=>[row.sessionId,row.workflowId,row.ticketIds]),[[first.childId,'flow',['A']]])
 assert.equal(before.bindings[0].sessionId,first.childId,'bind + assignment is the pre-alpha.9 stored shape')
 // Return parsed-on-read bytes rather than relying on the prior mount’s memoized object.
 f.ports.openRuntimeStorage=async()=>({read:async()=>JSON.parse(JSON.stringify(await store.read())),compareAndSwap:store.compareAndSwap.bind(store)})
 await f.reopen()
 const after=await f.read()
 assert.equal(after.windows.S.used,1,'the native host count survives a plugin reload')
 assert.equal(after.windows.S.countKnown,true)
 assert.deepEqual((await store.read()).assignments,before.assignments,'reload does not rewrite known grants')
 f.agents.delete(child.id)
 await f.event(child)
 const parked=await f.read()
 assert.equal(parked.windows.S.used,0)
 assert.equal(parked.windows.executions.find(row=>row.executionId==='reload-lane').state,'released')
 await f.created(actualAgent(child.id,{parent:'root',managed:true}))
 assert.deepEqual((await f.read()).windows.executions.map(row=>[row.generation,row.state,row.localTicketId]),[[1,'released','A'],[2,'running','A']])
})

test('an assigned lane may run ticketless research but never work outside its ticket scope',async t=>{
 const f=await fixture(t,{known:true,initialPolicy:policy()}),calls=installCreation(f)
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-ticket',{localTicketId:'A',value:ticket()})
 const child=await f.runtime.delegate(caller('root'),{description:'lane',prompt:'w',workflowId:'flow',ticketIds:['A']},f.exec())
 assert.equal(child.accepted,true)
 const research=await f.runtime.delegate(caller(child.childId),{description:'research',prompt:'w',worktree:'/trees/research'},f.exec(child.childId))
 assert.equal(research.accepted,true,'a ticketless research lane is creatable from an assigned lane')
 const rows=(await f.runtime.worktreeAction(caller('root'),'root',{action:'read'},signal())).rows
 const researchRow=rows.find(row=>row.value.plannedChildSessionId===research.childId)
 assert.equal(researchRow.value.requestedCwd,'/trees/research','the research lane keeps its own worktree')
 assert.equal('ticketIds' in researchRow.value,false,'a research lane records no ticket')
 // Both native sessions are resident; the count is the host's, not our two reservations.
 f.nativeLive.add(child.childId); f.nativeLive.add(research.childId)
 assert.equal((await f.read()).windows.S.used,2,'both native lanes are running')
 await assert.rejects(f.runtime.delegate(caller(child.childId),{description:'escape',prompt:'w',workflowId:'other',ticketIds:['A']},f.exec(child.childId)),/not registered in workflow|assignment|scope/)
})
