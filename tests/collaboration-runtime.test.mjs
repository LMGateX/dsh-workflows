import assert from 'node:assert/strict'
import {Session as HeapInspector} from 'node:inspector/promises'
import {test} from 'node:test'
import {core,fixture,mountedFixture,caller,signal,actualAgent,policy} from './fixtures/runtime-host.mjs'

const workflow = { title: 'Cooperation', axes: [] }
const ref = (label = 'Source task') => ({ source: { kind: 'unverified' }, locator: 'fixture', label })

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
 await f.apply('put-task-reference',{localTicketId:'A',value:{source:{kind:'unverified'},locator:'fixture'}})
 await f.apply('put-task-reference',{localTicketId:'B',value:{source:{kind:'unverified'},locator:'fixture'}})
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
 assert.equal('binding' in result,false)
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

test('a failed header checkpoint keeps the accepted child and recovers through an explicit grant',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f)
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:{source:{kind:'unverified'},locator:'fixture'}})
 f.ports.flushSession=async()=>false
 let assignCalls=0
 const assign=f.runtime.assign
 f.runtime.assign=async(...args)=>{assignCalls+=1;return assign(...args)}
 const request={description:'Build A',prompt:'Implement A',operationId:'confirm-mismatch',workflowId:'flow',ticketIds:['A']},exec=f.exec('root')
 const result=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(result.accepted,true)
 assert.equal(result.creation,'accepted')
 assert.equal('binding' in result,false)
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
 assert.equal('binding' in replay,false)
 assert.equal(replay.assignment,'not-attempted','no implicit grant is recorded in the original result')
 assert.equal('binding' in replay.recovery,false)
 assert.equal(replay.recovery.assignment,'granted','current state is verified from the existing assignment')
 assert.equal(calls.length,1,'replay never creates a second child')
 assert.equal(assignCalls,1,'replay never grants implicitly')
})

test('a native child identity mismatch keeps the receipt child and never assigns',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f)
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:{source:{kind:'unverified'},locator:'fixture'}})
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
 const result=await f.runtime.delegate(caller('root'),{description:'Build A',prompt:'Implement A',operationId:'identity-mismatch',workflowId:'flow',ticketIds:['A']},f.exec())
 assert.equal(result.accepted,true)
 assert.equal(result.creation,'accepted')
 assert.equal(result.childId,actualChildId,'the receipt child identity is preserved')
 assert.notEqual(result.childId,calls[0].childId,'the native receipt differs from the planned identity')
 assert.equal('binding' in result,false)
 assert.equal(result.assignment,'not-attempted')
 assert.equal(calls.length,1)
 assert.equal(assignCalls,0)
})

test('an uncertain assignment keeps child identity and replay never re-assigns',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f)
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:{source:{kind:'unverified'},locator:'fixture'}})
 let assignCalls=0
 f.runtime.assign=async()=>{assignCalls+=1;throw new core.ControlsError('storage-uncertain','assignment commit outcome is unknown')}
 const request={description:'Build A',prompt:'Implement A',operationId:'assign-uncertain',workflowId:'flow',ticketIds:['A']},exec=f.exec('root')
 const result=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(result.accepted,true)
 assert.equal(result.childId,calls[0].childId)
 assert.equal(result.creation,'accepted')
 assert.equal('binding' in result,false)
 assert.equal(result.assignment,'unknown','a storage-uncertain submission is unknown, not failed')
 assert.equal(result.recording,'failed')
 assert.equal(calls.length,1)
 assert.equal(assignCalls,1)
 f.runtime.assign=async()=>{assignCalls+=1;throw new Error('replay must not assign')}
 const replay=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(replay.replayed,true)
 assert.equal(replay.childId,result.childId)
 assert.equal('binding' in replay,false)
 assert.equal(replay.assignment,'unknown')
 assert.equal(replay.recovery.assignment,'unknown')
 assert.equal(calls.length,1,'replay never creates a second child')
 assert.equal(assignCalls,1,'replay never re-attempts assignment')
})

test('delegate preserves an accepted child and distinguishes lost acknowledgements from known non-commit',async t=>{
 for(const ack of ['lost','false','not-committed'])await t.test(`assignment: ${ack}`,async t=>{
  const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f),native=f.ports.createContinuable
  await f.apply('put-workflow',{value:workflow})
  await f.apply('put-task-reference',{localTicketId:'A',value:{source:{kind:'unverified'},locator:'fixture'}})
  let row=await f.units.get('runtime_bindings').read()
  let submitted=0,armed=true
  const isEffect=next=>next.assignments.length>0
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
  f.ports.openRuntimeStorage=parse=>Promise.resolve(current??=open(parse))
  await f.reopen()
  f.ports.createContinuable=async(exec,request)=>{const receipt=await native(exec,request);await f.created(f.agents.get(receipt.childId));return receipt}
  const request={description:'Build A',prompt:'Implement A',operationId:`assignment-${ack}`,workflowId:'flow',ticketIds:['A']}
  const result=await f.runtime.delegate(caller('root'),request,f.exec())
  assert.equal(result.creation,'accepted')
  assert.equal(result.childId,calls[0].childId)
  assert.equal(submitted,ack==='false'?32:1)
  assert.equal(isEffect(row),ack==='lost','only the lost acknowledgement persisted the effect')
  assert.equal('binding' in result,false)
  assert.equal(result.assignment,ack==='lost'?'unknown':'failed')
  if(ack!=='false')await assert.rejects(current.read(),{code:'storage-uncertain'})
  // Reopen a fresh handle: current evidence may now be available, but not change the old receipt.
  current=undefined;armed=false;await f.reopen()
  const replay=await f.runtime.delegate(caller('root'),request,f.exec())
  assert.deepEqual([replay.childId,replay.assignment,replay.replayed],[result.childId,result.assignment,true])
  assert.equal(replay.recovery.assignment,ack==='lost'?'granted':'unknown')
  assert.equal(calls.length,1)
 })
})

test('replaying a legacy failed result reports conservative effects and never dispatches or grants',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f)
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:{source:{kind:'unverified'},locator:'fixture'}})
 f.ports.flushSession=async()=>false
 const request={description:'Build A',prompt:'Implement A',operationId:'legacy-failed',workflowId:'flow',ticketIds:['A']},exec=f.exec('root')
 const first=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(first.accepted,true)
 assert.equal('binding' in first,false)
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
 assert.equal('binding' in replay,false)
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
  await f.apply('put-task-reference',{localTicketId:'A',value:{source:{kind:'unverified'},locator:'fixture'}})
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
  const request={description:'Build A',prompt:'Implement A',operationId:'managed-checkpoint',workflowId:'flow',ticketIds:['A']}
  const result=await f.runtime.delegate(caller('root'),request,f.exec())
  assert.equal(result.creation,'accepted')
  assert.equal('binding' in result,false)
  assert.equal(result.assignment,confirmed?'granted':'not-attempted')
  assert.deepEqual(beforeConfirmation,[],'a native run is not a task assignment')
  assert.deepEqual((await rowsFor(result.childId)).map(row=>[row.workflowId,row.ticketIds]),confirmed?[['flow',['A']]]:[])
  const owner=await f.read()
  assert.equal(owner.windows.S.used,1)
  assert.equal(owner.windows.executions.find(row=>row.executionId===request.operationId).state,'running')
  assert.deepEqual((await f.read(result.childId)).records.scope,{kind:'assigned',workflowId:confirmed?'flow':null,ticketIds:confirmed?['A']:[]})
  const replay=await f.runtime.delegate(caller('root'),request,f.exec())
  assert.deepEqual([replay.childId,replay.assignment,replay.replayed],[result.childId,result.assignment,true])
  assert.equal(replay.recovery.assignment,confirmed?'granted':'unknown')
  assert.equal(assignmentAttempts,confirmed?1:0,'replay does not retry the business assignment')
  assert.equal(calls.length,1)
 })
})

test('a result journal write failure preserves actual effects and marks only persistence failed',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f)
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:{source:{kind:'unverified'},locator:'fixture'}})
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
 const request={description:'Build A',prompt:'Implement A',operationId:'result-write-failed',workflowId:'flow',ticketIds:['A']}
 const result=await f.runtime.delegate(caller('root'),request,f.exec())
 assert.equal(result.accepted,true)
 assert.equal(result.creation,'accepted')
 assert.equal('binding' in result,false)
 assert.equal(result.assignment,'granted','the actual assignment is preserved even when the result write fails')
 assert.equal(result.recording,'failed')
 assert.equal(result.persistence,'failed')
 assert.equal(result.childId,calls[0].childId)
 assert.equal(calls.length,1)
 const replay=await f.runtime.delegate(caller('root'),request,f.exec())
 assert.equal(replay.replayed,true)
 assert.equal(replay.accepted,null,'the intent alone is not evidence of native acceptance')
 assert.equal(replay.childId,result.childId)
 assert.equal(replay.recording,'unknown')
 assert.equal(replay.recovery.assignment,'granted')
 assert.equal(calls.length,1,'the crash-window replay never creates another child')
})

test('mounted native public history uses the RuntimeFacade with authenticated caller scope',async t=>{
 const f=await mountedFixture(t)
 await f.runtime.savePolicy({kind:'user',principalId:'user:operator',sessionId:null},policy(),0,signal())
 await f.runtime.applyInstrument(caller('root'),'root',{action:'put-workflow',operationId:'mounted-history-flow',expectedRevision:0,workflowId:'flow',value:workflow},signal())
 const history=await f.execute('workflows_history',{request:{action:'query',query:{kind:'workflow'}}})
 assert.equal(history.isError,false)
 assert.equal(history.value.total,1)
 assert.equal(Object.hasOwn(history.value.rows[0],'snapshot'),false)
 const child=await f.execute('workflows_history',{request:{action:'query',query:{}}},f.child)
 assert.equal(child.isError,true)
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
 assert.deepEqual([replay.childId,replay.assignment,replay.replayed],[result.childId,'granted',true])
})

test('RuntimeFacade scopes policy grants to this owner and confirmed children and excludes private views from history',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:ref()})
 await f.assign('old-child','flow',['A'])
 await f.grants.compareAndSwap(0,{schemaVersion:1,revision:1,grants:[{sessionId:'root',enabled:true},{sessionId:'old-child',enabled:false},{sessionId:'other',enabled:true},{sessionId:'stranger',enabled:true}]})
 assert.deepEqual((await f.read()).policyGrants.grants.map(row=>row.sessionId),['root','old-child'])
 await assert.rejects(f.runtime.applyInstrument({kind:'user',principalId:'user:operator',sessionId:null},'root',{action:'set-decision-view',operationId:'private-reading',expectedRevision:0,workflowId:'flow',decisionId:'private-view',value:{read:true,hidden:true}},signal()),{code:'invalid-input'})
 await assert.rejects(f.runtime.historyAction(caller('root'),'root',{action:'query',query:{kind:'viewer'}},signal()),/personal|viewer|unsupported/)
 const page=await f.runtime.historyAction(caller('root'),'root',{action:'query',query:{kind:'task-reference'}},signal())
 assert.equal(page.total,1)
 const detail=await f.runtime.historyAction(caller('root'),'root',{action:'detail',historyIds:page.rows.map(row=>row.historyId)},signal())
 assert(detail.rows.every(row=>!Object.hasOwn(row.snapshot,'view')&&!Object.hasOwn(row.snapshot,'hidden')))
})

test('RuntimeFacade reports history and notification recording uncertainty without denying committed business input',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 const journal=f.units.get('runtime_bindings'),save=journal.compareAndSwap.bind(journal)
 journal.compareAndSwap=async()=>{throw new Error('outbox persistence failed after business commit')}
 const result=await f.apply('put-task-reference',{localTicketId:'committed',value:ref('still saved')},'root',{kind:'user',principalId:'user:operator',sessionId:null})
 assert.equal(result.snapshot.taskReferences[0].value.label,'still saved')
 assert.equal(result.notificationRecording,'failed')
 journal.compareAndSwap=save
 const open=f.ports.openUnitStorage.bind(f.ports)
 f.ports.openUnitStorage=async(name,parse)=>{const store=await open(name,parse);if(name.startsWith('history_'))store.compareAndSwap=async()=>{throw new Error('history recording unavailable')};return store}
 await f.reopen()
 const next=await f.apply('put-task-reference',{localTicketId:'A',value:ref()})
 assert(next.snapshot.taskReferences.some(row=>row.localTicketId==='A'))
 const current=await f.read()
 assert(current.health.some(row=>row.scope==='history'&&row.status==='unknown'))
 assert.equal(current.records.taskReferences.find(row=>row.localTicketId==='committed').value.label,'still saved')
})

test('RuntimeFacade rejects unsupported cwd and forged routing before effects, and preserves actual parent assignment scope',async t=>{
 const f=await fixture(t,{initialPolicy:policy()}),calls=installCreation(f,{supported:false})
 const delegate=request=>f.runtime.delegate(caller('root'),request,f.exec())
 await assert.rejects(delegate({description:'Build',prompt:'Implement',worktree:'/trees/A'}),/unknown key worktree/)
 assert.equal(calls.length,0)
 assert.equal([...f.units.keys()].some(key=>key.startsWith('delegation_')),false)
 for(const forged of [{childId:'spoof'},{model:'override'},{modelOptions:{}},{ownerSessionId:'other'}])await assert.rejects(delegate({description:'Build',prompt:'Implement',...forged}),/unknown|unsupported|invalid|field/)
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:{source:{kind:'unverified'},locator:'fixture'}})
 await f.apply('put-task-reference',{localTicketId:'B',value:{source:{kind:'unverified'},locator:'fixture'}})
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
 const request={description:'Build',prompt:'Implement',operationId:'checkpoint-failure'},exec=f.exec()
 const result=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(result.accepted,true)
 assert.equal(result.recording,'failed')
 assert.equal(result.assignment,'not-attempted')
 const replay=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(replay.accepted,true)
 assert.equal(replay.childId,result.childId)
 assert.equal(calls.length,1)
})

test('RuntimeFacade retries unconfirmed context, excludes hidden references and restores the latest label',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:ref('ticket-secret')})
 await f.apply('put-task-reference',{localTicketId:'B',value:ref('visible-task')})
 const act=request=>f.runtime.historyAction(caller('root'),'root',request,signal())
 const toggle=included=>act({action:'set-context',kind:'task-reference',recordId:JSON.stringify(['flow','A']),included})
 await toggle(false)
 const preStep=step=>f.runtime.preStep(caller('root'),signal(),[],step)
 const messages=await preStep('1:1')
 assert.equal(messages.length,1)
 const text=messages[0].content[0].text
 assert(!text.includes('ticket-secret'))
 assert(text.includes('visible-task'))
 assert.equal((await f.read()).records.taskReferences.length,2,'UI keeps full current records')
 const retry=await preStep('1:2')
 assert.equal(retry.length,1,'the next step still has no actual surface visibility proof')
 assert.equal(retry[0].content[0].text,text)
 assert(!f.runtime.context(caller('root')).includes('visible-task'),'system context is short tool pointers, not repeated instrument payload')
 await f.apply('put-task-reference',{localTicketId:'A',value:ref('latest reference')})
 await toggle(true)
 assert.deepEqual(await preStep('1:2'),[],'only one bounded current view per admitted step')
 const changed=await preStep('1:3')
 assert.equal(changed.length,1)
 assert(changed[0].content[0].text.includes('latest reference'))
 assert(!changed[0].content[0].text.includes('ticket-secret'))
})

test('RuntimeFacade history preserves assignment changes and real configuration changes without claiming old history',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:ref()})
 await f.assign('old-child','flow',['A'])
 await f.assign('old-child',null,[])
 const page=await f.runtime.historyAction(caller('root'),'root',{action:'query',query:{kind:'assignment',recordId:'old-child'}},signal())
 assert.equal(page.total,2)
 const detail=await f.runtime.historyAction(caller('root'),'root',{action:'detail',historyIds:page.rows.map(row=>row.historyId)},signal())
 assert.deepEqual(detail.rows.map(row=>row.snapshot.ticketIds),[['A'],[]])
 assert(detail.rows.every(row=>row.source.recordedAt===null))
 assert.equal(detail.rows.at(-1).source.kind,'program')
 const cfg=()=>f.runtime.historyAction(caller('root'),'root',{action:'query',query:{kind:'configuration'}},signal())
 const before=await cfg()
 assert(before.total>=1)
 await f.save(policy({enabled:true,ticketWindowSize:9,runningSubagentLimit:9}))
 const after=await cfg()
 assert.equal(after.total,before.total+1)
 assert.equal(before.rows[0].source.coverage,'snapshot-only')
 assert.equal(after.rows.at(-1).source.coverage,'recorded-history')
})

test('RuntimeFacade captures authored reference versions without repeat growth and isolates owner history',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:ref('first')})
 await f.apply('put-task-reference',{localTicketId:'A',value:ref('second')})
 const read=()=>f.runtime.historyAction(caller('root'),'root',{action:'query',query:{kind:'task-reference',recordId:JSON.stringify(['flow','A'])}},signal())
 const page=await read()
 assert.equal(page.total,2)
 assert.equal(Object.hasOwn(page.rows[0],'snapshot'),false)
 const detail=await f.runtime.historyAction(caller('root'),'root',{action:'detail',historyIds:page.rows.map(row=>row.historyId)},signal())
 assert.deepEqual(detail.rows.map(row=>row.snapshot.label),['first','second'])
 assert.equal(detail.rows[0].source.kind,'authored')
 assert.equal(detail.rows[0].source.author.principalId,'agent:root')
 assert.equal(typeof detail.rows[0].source.recordedAt,'number')
 await f.read();await f.read()
 assert.equal((await read()).total,2)
 await assert.rejects(f.runtime.historyAction(caller('old-child'),'old-child',{action:'query',query:{}},signal()),/coordinator/)
 assert.equal((await f.runtime.historyAction(caller('other'),'other',{action:'query',query:{kind:'task-reference'}},signal())).total,0)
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
 assert.equal('binding' in replay,false)
 await f.event(f.agents.get(first.childId))
 f.agents.delete(first.childId)
 assert.equal((await f.read()).worktreeBindings,undefined)
 await f.reopen()
 const recovered=await f.runtime.delegate(caller('root'),request,exec)
 assert.equal(recovered.childId,first.childId)
 assert.equal(calls.length,1)
})

test('a cold reload re-admits existing managed leases without changing their business assignments',async t=>{
 const f=await fixture(t,{known:true,initialPolicy:policy()}),calls=installCreation(f),native=f.ports.createContinuable
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:{source:{kind:'unverified'},locator:'fixture'}})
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
 await f.apply('put-task-reference',{localTicketId:'A',value:{source:{kind:'unverified'},locator:'fixture'}})
 const child=await f.runtime.delegate(caller('root'),{description:'lane',prompt:'w',workflowId:'flow',ticketIds:['A']},f.exec())
 assert.equal(child.accepted,true)
 const research=await f.runtime.delegate(caller(child.childId),{description:'research',prompt:'w'},f.exec(child.childId))
 assert.equal(research.accepted,true,'a ticketless research lane is creatable from an assigned lane')
 assert.deepEqual((await f.read(research.childId)).records.scope,{kind:'assigned',workflowId:null,ticketIds:[]})
 // Both native sessions are resident; the count is the host's, not our two reservations.
 f.nativeLive.add(child.childId); f.nativeLive.add(research.childId)
 assert.equal((await f.read()).windows.S.used,2,'both native lanes are running')
 await assert.rejects(f.runtime.delegate(caller(child.childId),{description:'escape',prompt:'w',workflowId:'other',ticketIds:['A']},f.exec(child.childId)),/not registered in workflow|assignment|scope/)
})
