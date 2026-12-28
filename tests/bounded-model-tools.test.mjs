import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { actualAgent, caller, mountedFixture, operator, policy, signal, sdk, loadSDK, deferred } from './fixtures/runtime-host.mjs'
import { executeModelTool, executeRegistryTool } from './fixtures/nested-tool.mjs'

const workflow = { title: 'Flow', axes: [] }
const enableWorkspace = (f, features = {}) => f.saveEnabledFixturePolicy({ extensionEnabled: true, defaults: {}, workspaceOverrides: { W: { workspace: { enabled: true }, ...features } } })

const value = result => {
  assert.notEqual(result.isError, true, result.error?.message)
  const text = result.content.find(row => row.type === 'text').text
  const parsed = JSON.parse(text)
  assert.deepEqual(result.value, parsed, 'the actual typed value and rendered compact JSON must be the same DTO')
  assert.equal(text, JSON.stringify(result.value))
  assert.ok(Buffer.byteLength(text) <= (parsed.kind === 'receipt' ? 8192 : 65536))
  return parsed
}
test('mounted overview does not expose the recommendation setting, while the operator still reads it', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const initial = await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())
  await f.runtime.saveOwnerDecisionPolicy(operator, 'root', { operationId: 'persistent', expectedRevision: 0, expectedScope: initial.instance, action: 'enable', durationMs: null }, signal())
  const current = value(await f.execute('workflows_record', { request: { action: 'read' } }))
  assert.doesNotMatch(JSON.stringify(current), /ownerDecisionPolicy|expiresAt|authorizedBy/)
  const operatorRead = await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())
  assert.equal(operatorRead.effective.status, 'active')
  assert.equal(operatorRead.saved.epoch.expiresAt, null)
  assert.equal(operatorRead.saved.epoch.authorizedBy.principalId, operator.principalId)
})

test('model execute returns a current-only schema2 value and a small committed receipt', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const written = value(await f.execute('workflows_record', { request: { action: 'apply', command: { operationId: 'flow', expectedRevision: 0, action: 'put-workflow', workflowId: 'wf', references: [], value: workflow } } }))
  assert.equal(written.schemaVersion, 2)
  assert.equal(written.kind, 'receipt')
  assert.equal(written.appliedRevision, 1)
  assert.equal(written.businessRevision, 1)
  assert.equal(written.snapshot, undefined)
  const current = value(await f.execute('workflows_record', { request: { action: 'read' } }))
  assert.equal(current.schemaVersion, 2)
  assert.equal(current.kind, 'current')
  assert.ok(current.instance.instrumentInstanceId)
  assert.ok(current.windows.S)
  assert.ok(current.collections.health)
  assert.ok(Buffer.byteLength(JSON.stringify(current)) <= 65536)
  assert.doesNotMatch(JSON.stringify(current), /"history":|"changes":/)
})

async function content(f, locator, agent = f.root) {
  const chunks=[]
  let offset=0,hash,total
  for (;;) {
    const part=value(await f.execute('workflows_record',{request:{action:'detail',locator,offset}},agent))
    assert.equal(part.offset,offset)
    assert.ok(part.nextOffset>offset||part.done)
    hash??=part.contentHash;total??=part.totalBytes
    assert.equal(part.contentHash,hash);assert.equal(part.totalBytes,total)
    chunks.push(part.data);offset=part.nextOffset
    if(part.done)break
  }
  const text=chunks.join('')
  assert.equal(Buffer.byteLength(text),total)
  assert.equal(createHash('sha256').update(text).digest('hex'),hash)
  return JSON.parse(text)
}

test('policy pages and content fully reconstruct one revision without becoming a save intent', async t => {
  const f=await mountedFixture(t)
  const intent=policy()
  intent.workspaceOverrides=Object.fromEntries([['defaults',{workspace:{enabled:false}}],...Array.from({length:35},(_,index)=>['workspace-'+index,{windows:{enabled:index%2===0,ticketWindowSize:index+1}}])])
  const saved=await f.saveEnabledFixturePolicy(intent)
  const current=value(await f.execute('workflows_controls',{request:{action:'read'}}))
  assert.equal(current.completeIntent,false)
  assert.equal(current.revision,saved.revision)
  const defaults=value(await f.execute('workflows_controls',{request:{action:'read',query:{kind:'defaults'}}}))
  assert.equal(defaults.completeIntent,false)
  assert.deepEqual(await content(f,defaults.rows[0].detail.locator),saved.defaults)
  const overrides={}
  let cursor,firstCursor
  do {
    const page=value(await f.execute('workflows_controls',{request:{action:'read',query:{kind:'workspace',limit:7,...(cursor?{cursor}:{})}}}))
    assert.equal(page.completeIntent,false)
    assert.equal(page.revision,saved.revision)
    assert.ok(page.rows.length>0)
    for(const row of page.rows){assert.equal(Object.hasOwn(overrides,row.recordId),false);overrides[row.recordId]=await content(f,row.detail.locator)}
    cursor=page.nextCursor;firstCursor??=cursor
  }while(cursor)
  assert.deepEqual(overrides,saved.workspaceOverrides)
  const updated=await f.runtime.savePolicy(operator,{extensionEnabled:true,defaults:saved.defaults,workspaceOverrides:{...saved.workspaceOverrides,'workspace-extra':{workspace:{enabled:false}}}},saved.revision,signal())
  assert.equal(updated.revision,saved.revision+1)
  const stale=await f.execute('workflows_controls',{request:{action:'read',query:{kind:'workspace',limit:7,cursor:firstCursor}}})
  assert.equal(stale.isError,true)
  assert.match(stale.error.message,/changed/)

  await f.runtime.savePolicy(operator,{extensionEnabled:false,defaults:updated.defaults,workspaceOverrides:updated.workspaceOverrides},updated.revision,signal())
  const off=await f.execute('workflows_controls',{request:{action:'read'}})
  assert.equal(off.isError,true)
  assert.match(off.error.message,/unknown tool/i,'global OFF rejects dispatch before serving the policy query')
})

test('assignment receipts expose only the authenticated target and content rechecks narrowed scope', async t => {
  const f=await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  let revision=0
  for(const command of [{action:'put-workflow',value:workflow}, ...['A','B'].map(localTicketId=>({action:'put-task-reference',localTicketId,value:{source:{kind:'unverified'},locator:localTicketId}}))]){
    const written=await f.runtime.applyInstrument(caller('root'),'root',{operationId:'seed-'+revision,expectedRevision:revision,workflowId:'flow',...command},signal());revision=written.snapshot.businessRevision
  }
  await f.runtime.assign(caller('root'),{sessionId:'child'},signal())
  const old=await f.runtimeStorage.read()
  await f.runtimeStorage.compareAndSwap(old.revision,{...old,revision:old.revision+1,assignments:[...old.assignments,{sessionId:'SECRET-other-owner-child',parentSessionId:'SECRET-other-owner-parent',instrumentInstanceId:'SECRET-other-owner-instance',workflowId:'SECRET-other-owner-workflow',ticketIds:['SECRET-other-owner-ticket']}]})
  const assigned=value(await f.execute('workflows_assign',{request:{sessionId:'child',workflowId:'flow',ticketIds:['A']}}))
  assert.equal(assigned.assignment,'granted');assert.equal(assigned.ticketCount,1)
  assert.equal(assigned.sessionId,'child');assert.equal(assigned.parentSessionId,'root')
  assert.equal(assigned.revision,undefined,'the shared document revision is not an assignment result')
  assert.doesNotMatch(JSON.stringify(assigned),/SECRET|assignments|notifications|nativeExecutions/)
  assert.deepEqual((await content(f,assigned.detail.locator)).ticketIds,['A'])
  const childCurrent=value(await f.execute('workflows_record',{request:{action:'read'}},f.child))
  assert.equal(childCurrent.scope.kind,'assigned');assert.equal(childCurrent.scope.ticketCount,1)
  assert.deepEqual((await content(f,childCurrent.scopeDetail.locator,f.child)).ticketIds,['A'])
  const tickets=value(await f.execute('workflows_record',{request:{action:'read',query:{kind:'task-reference'}}},f.child))
  const ticketLocator=tickets.rows[0].detail.locator
  assert.equal((await content(f,ticketLocator,f.child)).localTicketId,'A')
  await f.runtime.assign(caller('root'),{sessionId:'child',workflowId:'flow',ticketIds:['B']},signal())
  const revoked=await f.execute('workflows_record',{request:{action:'detail',locator:ticketLocator}},f.child)
  assert.equal(revoked.isError,true)
  const registry=await f.execute('workflows_worktree',{request:{action:'read'}},f.child)
  assert.equal(registry.isError,true)
  const native=value(await f.execute('workflows_record',{request:{action:'read',query:{kind:'native-execution'}}},f.child))
  assert.equal(native.coverage,'restricted')
})

test('projection failure after a committed business action returns its real receipt without another write', async t => {
  const f=await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const apply=f.runtime.applyInstrument.bind(f.runtime)
  let calls=0
  f.runtime.applyInstrument=async(...args)=>{calls++;return {...await apply(...args),diagnostic:{notJson:1n}}}
  const receipt=value(await f.execute('workflows_record',{request:{action:'apply',command:{operationId:'once',expectedRevision:0,workflowId:'flow',action:'put-workflow',value:workflow}}}))
  assert.equal(receipt.projection,'failed')
  assert.equal(receipt.commit,'confirmed')
  assert.equal(receipt.appliedRevision,1)
  assert.equal(receipt.businessRevision,1)
  assert.equal(receipt.replayed,false)
  assert.equal(calls,1)
  const current=value(await f.execute('workflows_record',{request:{action:'read'}}))
  assert.equal(current.revisions.business,1)
  assert.equal(current.collections.workflow.total,1)
})

test('projection failure keeps an accepted delegate child and all separate effect facts on retry', async t => {
  const f=await mountedFixture(t,{delegate:true})
  await f.saveEnabledFixturePolicy(policy({enabled:false}))
  let creations=0
  f.mounted.ports.flushSession=async()=>true
  f.mounted.ports.createContinuable=async(exec,request)=>{creations++;f.agents.set(request.childId,actualAgent(request.childId,{parent:'root',managed:true}));return {childId:request.childId,messageId:'accepted-message'}}
  const delegate=f.runtime.delegate.bind(f.runtime)
  f.runtime.delegate=async(...args)=>({...await delegate(...args),diagnostic:{notJson:1n}})
  const request={operationId:'create-once',description:'One lane',prompt:'One task'}
  const first=value(await f.execute('workflows_delegate',{request}))
  assert.equal(first.projection,'failed')
  assert.equal(first.accepted,true)
  assert.equal(first.creation,'accepted')
  assert.equal(first.binding,undefined)
  assert.equal(first.assignment,'granted')
  assert.equal(first.recording,'recorded')
  assert.equal(first.messageId,'accepted-message')
  assert.equal(first.replayed,false)
  const second=value(await f.execute('workflows_delegate',{request}))
  assert.equal(second.childId,first.childId)
  assert.equal(second.accepted,true)
  assert.equal(second.replayed,true)
  assert.deepEqual(second.recovery,{assignment:'granted'})
  assert.equal(creations,1,'projection failure and replay never dispatch the task twice')
})

test('current tools plus optional delegate and standalone audit bound direct and genuinely nested typed values', async t => {
  const config={schemaVersion:1,revision:0,defaults:{enabled:true,dryRun:true},workspaceOverrides:{}}
  const f=await mountedFixture(t,{delegate:true,seedUnits:new Map([['workflows_supervision_config',new Map([['state',config]])]])})
  await f.saveEnabledFixturePolicy(policy())
  const flow=await f.runtime.applyInstrument(caller('root'),'root',{operationId:'flow',expectedRevision:0,workflowId:'flow',action:'put-workflow',value:workflow},signal())
  await f.runtime.applyInstrument(caller('root'),'root',{operationId:'task-reference',expectedRevision:flow.snapshot.businessRevision,workflowId:'flow',localTicketId:'A',action:'put-task-reference',value:{ source: { kind: 'unverified' }, locator: 'task:A' }},signal())
  let creations=0
  f.mounted.ports.flushSession=async()=>true
  f.mounted.ports.createContinuable=async(exec,request)=>{creations++;f.agents.set(request.childId,actualAgent(request.childId,{parent:'root',managed:true}));return {childId:request.childId,messageId:'accepted'}}
  const requests=[
    ['workflows_controls',{action:'read'}],['workflows_record',{action:'read'}],
    ['workflows_mapping',{action:'mapped'}],['workflows_assign',{sessionId:'child',workflowId:'flow',ticketIds:['A']}],
    ['workflows_history',{action:'query',query:{kind:'workflow'}}],
    ['workflows_delegate',{operationId:'surface-delegate',description:'One lane',prompt:'One task'}],['workflows_audit',{action:'read'}],
  ]
  const auditDescription=f.ctx.tools.get('workflows_audit').description
  assert.match(auditDescription,/\{action:"read"/u)
  assert.doesNotMatch(auditDescription,/\bread=\{/u)
  const direct=new Map()
  for(const [name,request] of requests)direct.set(name,value(await f.execute(name,{request})))
  assert.equal(direct.get('workflows_mapping').kind, 'page')
  assert.equal(direct.get('workflows_delegate').binding, undefined)
  assert.equal(direct.get('workflows_audit').coverage.persistence,'mixed')
  assert.deepEqual(direct.get('workflows_audit').coverage.summary,{persistence:'memory-only',status:'current'})
  assert.deepEqual(direct.get('workflows_audit').coverage.episodes,{persistence:'durable',status:'current',retained:0})
  const observed=new Map()
  let parent,rootCall
  f.ctx.on('tools/post-execute',async(exec,result,next)=>{if(requests.some(([name])=>name===exec.name)&&exec.parent!==undefined)observed.set(exec.name,{parent:exec.parent,rootCallId:exec.rootCallId});return next()})
  f.ctx.tools.register(sdk.defineTool({name:'bounded_public_outer',description:'mechanical nested pipeline probe',parameters:{},output:{schema:{type:'json'},render:()=>[]},async execute(_,exec){
    parent={token:exec.token,host:exec.host};rootCall=exec.rootCallId
    const results=[]
    for(const [name,request] of requests){
      const result=await executeRegistryTool(f.ctx,{name,arguments:{request},callId:'nested-'+name,rootCallId:exec.rootCallId,parent,agent:exec.agent,signal:exec.signal,toolStep:exec.toolStep},loadSDK)
      results.push({name,value:value(result)})
    }
    return results
  }}))
  const outer=await f.execute('bounded_public_outer')
  assert.equal(outer.isError,false,outer.error?.message)
  assert.equal(outer.value.length,requests.length)
  for(const [name] of requests){
    const child=observed.get(name)
    assert.equal(child?.parent.token,parent.token,name+' must preserve the real outer execution token')
    assert.equal(child.parent.host,parent.host,name+' must carry the outer target')
    assert.equal(child.rootCallId,rootCall)
  }
  assert.equal(creations,1,'nested delegate retry still reuses the single accepted child')
})

test('detail encoding and a concurrent assignment revocation share the permission FIFO through completion', async t => {
  const f=await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await f.runtime.applyInstrument(caller('root'),'root',{operationId:'flow',expectedRevision:0,workflowId:'flow',action:'put-workflow',value:workflow},signal())
  await f.runtime.applyInstrument(caller('root'),'root',{operationId:'task-reference',expectedRevision:1,workflowId:'flow',localTicketId:'A',action:'put-task-reference',value:{source:{kind:'unverified'},locator:'中😀'.repeat(16000)}},signal())
  await f.runtime.assign(caller('root'),{sessionId:'child',workflowId:'flow',ticketIds:['A']},signal())
  const page=value(await f.execute('workflows_record',{request:{action:'read',query:{kind:'task-reference'}}},f.child))
  const locator=page.rows[0].detail.locator
  const entered=deferred(),release=deferred(),source=f.runtime.readModelSource.bind(f.runtime)
  let revoked=false,encodedBeforeRevocation=false
  if(f.runtime.withModelRead){const permit=f.runtime.withModelRead.bind(f.runtime);f.runtime.withModelRead=(who,session,control,effect)=>permit(who,session,control,async()=>{const output=await effect();encodedBeforeRevocation=!revoked;return output})}
  f.runtime.readModelSource=async(...args)=>{const selected=await source(...args);if(args[2].domain==='records'){entered.resolve();await release.promise}return selected}
  const reading=f.execute('workflows_record',{request:{action:'detail',locator}},f.child)
  await entered.promise
  const revocation=f.runtime.assign(caller('root'),{sessionId:'child',workflowId:'flow',ticketIds:[]},signal()).then(()=>{revoked=true})
  // Deliberate event-loop handoff exposes an in-flight encoder; this is not polling or sleeping.
  await new Promise(resolve=>setImmediate(resolve))
  release.resolve()
  const result=await reading
  await revocation
  assert.ok(result.isError||encodedBeforeRevocation,'a successfully encoded old body must complete inside its permission permit, before revocation can commit')
  const stale=await f.execute('workflows_record',{request:{action:'detail',locator}},f.child)
  assert.equal(stale.isError,true,'a read arriving after revocation cannot resume the old body')
})

test('native recovery discovers more than the injection cap and fences assignment changes', async t => {
  const f=await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await f.runtime.applyInstrument(caller('root'),'root',{operationId:'seed-flow',expectedRevision:0,workflowId:'flow',action:'put-workflow',value:workflow},signal())
  await f.runtime.applyInstrument(caller('root'),'root',{operationId:'seed-ticket',expectedRevision:1,workflowId:'flow',action:'put-task-reference',localTicketId:'A',value:{ source: { kind: 'unverified' }, locator: 'task:A' }},signal())
  await f.runtime.assign(caller('root'),{sessionId:'child'},signal())
  const who=await f.runtime.readModelIdentity(caller('root'),'root',signal())
  const old=await f.runtimeStorage.read()
  const nativeExecutions=Array.from({length:65},(_,index)=>({executionId:'native-'+index,sessionId:'native-'+index,parentSessionId:'root',instrumentInstanceId:who.instance.instrumentInstanceId,provider:null,runId:null,headerCwd:null,state:'created',outcome:null,observed:'agent/created',startedAt:1,endedAt:null,recordedAt:index+1}))
  await f.runtimeStorage.compareAndSwap(old.revision,{...old,revision:old.revision+1,nativeExecutions})
  const current=value(await f.execute('workflows_record',{request:{action:'read'}}))
  assert.equal(current.collections['native-execution'].total,65)
  const found=new Set()
  let cursor
  do {
    const page=value(await f.execute('workflows_record',{request:{action:'read',query:{kind:'native-execution',limit:9,...(cursor?{cursor}:{})}}}))
    for(const row of page.rows){assert.equal(found.has(row.recordId),false);found.add(row.recordId)}
    cursor=page.nextCursor
  }while(cursor)
  assert.equal(found.size,65)
  const last=value(await f.execute('workflows_record',{request:{action:'read',query:{kind:'native-execution',recordId:'native-64'}}}))
  assert.equal(last.total,1)
  const first=value(await f.execute('workflows_record',{request:{action:'read',query:{kind:'native-execution',limit:1}}}))
  await f.runtime.assign(caller('root'),{sessionId:'child',workflowId:'flow',ticketIds:['A']},signal())
  const stale=await f.execute('workflows_record',{request:{action:'read',query:{kind:'native-execution',limit:1,cursor:first.nextCursor}}})
  assert.equal(stale.isError,true);assert.match(stale.error.message,/changed/)
})

test('a history capture failure is associated with the committed receipt even if the later hook repairs health', async t => {
  const f=await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const who=await f.runtime.readModelIdentity(caller('root'),'root',signal())
  const historyModule=await import('../src/controls/history.ts')
  const history=await f.mounted.ports.openUnitStorage('history_'+createHash('sha256').update(who.instance.instrumentInstanceId).digest('hex').slice(0,56),historyModule.parseHistoryDocument)
  const writeHistory=history.compareAndSwap.bind(history)
  let fail=true,businessWrites=0
  history.compareAndSwap=async(...args)=>{if(fail){fail=false;throw new Error('injected history capture failure')}return writeHistory(...args)}
  const writeBusiness=f.mounted.ports.instrumentStorage.compareAndSwap.bind(f.mounted.ports.instrumentStorage)
  f.mounted.ports.instrumentStorage.compareAndSwap=async(...args)=>{businessWrites++;return writeBusiness(...args)}
  const request={action:'apply',command:{operationId:'business-once',expectedRevision:0,workflowId:'flow',action:'put-workflow',value:workflow}}
  const first=value(await f.execute('workflows_record',{request}))
  assert.equal(first.appliedRevision,1)
  assert.equal(first.businessRevision,1)
  assert.equal(first.historyCapture.status,'failed')
  assert.equal(first.historyCapture.diagnostic,'history-capture-unavailable')
  assert.doesNotMatch(JSON.stringify(first),/injected history capture failure/)
  const replay=value(await f.execute('workflows_record',{request}))
  assert.equal(replay.replayed,true)
  assert.equal(replay.appliedRevision,1)
  assert.equal(businessWrites,1,'capture failure never repeats the business effect')
})

test('standalone audit pages every retained episode and never resurrects an evicted observation', async t => {
  const module=await import('../src/controls/supervision-audit.ts')
  const now=Date.now(),episodes=Array.from({length:27},(_,index)=>({episodeId:'episode-'+index,ownerSessionId:'root',ticketId:null,research:false,at:now,trigger:'scheduled',verdict:'uncertain',severity:'info',observed:'observed fact '+index,possibleIssue:'possible issue '+index,confidence:0.2,delivery:'none',evidence:{events:0,productWrites:0,supportWrites:0,productFiles:[],supportFiles:[],noProductHours:null,rootsConfigured:false}}))
  const state=module.parseSupervisionDocument({...module.initialSupervisionDocument('root','W',now),revision:1,episodes})
  const suffix='supervision_state_'+createHash('sha256').update('root').digest('hex').slice(0,32)
  const config={schemaVersion:1,revision:0,defaults:{enabled:true,dryRun:true},workspaceOverrides:{}}
  const f=await mountedFixture(t,{seedUnits:new Map([['workflows_supervision_config',new Map([['state',config]])],['workflows_'+suffix,new Map([['state',state]])]])})
  await f.saveEnabledFixturePolicy(policy())
  const current=value(await f.execute('workflows_audit',{request:{action:'read'}}))
  assert.equal(current.coverage.persistence,'mixed')
  assert.deepEqual(current.coverage.summary,{persistence:'memory-only',status:'current'})
  assert.deepEqual(current.coverage.episodes,{persistence:'durable',status:'current',retained:27})
  assert.equal(current.collections.episode.total,27,'the legacy latest-20 display cap is not a retained episode query limit')
  const seen=new Set()
  let cursor,chosen
  do {
    const page=value(await f.execute('workflows_audit',{request:{action:'read',query:{kind:'episode',limit:6,...(cursor?{cursor}:{})}}}))
    for(const row of page.rows){assert.equal(seen.has(row.recordId),false);seen.add(row.recordId);chosen??=row}
    cursor=page.nextCursor
  }while(cursor)
  assert.equal(seen.size,27)
  assert.deepEqual(await content(f,chosen.detail.locator),episodes.find(row=>row.episodeId===chosen.recordId))
  const denied=await f.execute('workflows_audit',{request:{action:'read'}},f.child)
  assert.equal(denied.isError,true)
  const store=await f.mounted.ports.openUnitStorage(suffix,module.parseSupervisionDocument)
  await store.compareAndSwap(1,module.parseSupervisionDocument({...state,revision:2,episodes:episodes.filter(row=>row.episodeId!==chosen.recordId)}))
  const unavailable=await f.execute('workflows_record',{request:{action:'detail',locator:chosen.detail.locator}})
  assert.equal(unavailable.isError,true)
  assert.match(unavailable.error.message,/unavailable/)
})

test('an asynchronous descendant cannot keep a closed model read permit and bypass a later FIFO holder', async t => {
  const f=await mountedFixture(t)
  await enableWorkspace(f)
  const trigger=deferred(),entered=deferred(),release=deferred()
  let late,completed=false
  await f.runtime.withModelRead(caller('root'),'root',signal(),async()=>{
    late=(async()=>{await trigger.promise;await f.runtime.readModelIdentity(caller('root'),'root',signal());completed=true})()
  })
  const holder=f.runtime.withModelRead(caller('root'),'root',signal(),async()=>{entered.resolve();await release.promise})
  await entered.promise
  trigger.resolve()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(completed,false,'a closed inherited permit must queue behind the active holder')
  release.resolve();await holder;await late
  assert.equal(completed,true)
})

test('plugin errors stay bounded and cancellation releases the content read permit without exposing a body', async t => {
  const f=await mountedFixture(t)
  await enableWorkspace(f, { ticketProgress: { enabled: true } })
  const bad=await f.execute('workflows_mapping',{request:{action:'x'.repeat(200000)}})
  assert.equal(bad.isError,true)
  assert.ok(Buffer.byteLength(JSON.stringify({error:bad.error,content:bad.content}))<=8192)
  await f.runtime.applyInstrument(caller('root'),'root',{action:'put-workflow',operationId:'flow',expectedRevision:0,workflowId:'flow',value:workflow},signal())
  const page=value(await f.execute('workflows_record',{request:{action:'read',query:{kind:'workflow'}}}))
  const original=f.runtime.readModelSource.bind(f.runtime),entered=deferred(),release=deferred()
  f.runtime.readModelSource=async(...args)=>{const result=await original(...args);entered.resolve();await release.promise;return result}
  const controller=new AbortController()
  const pending=executeModelTool(f.ctx,{name:'workflows_record',arguments:{request:{action:'detail',locator:page.rows[0].detail.locator}},callId:'cancel-content',agent:f.root,signal:controller.signal},loadSDK).then(result=>result,error=>error)
  await entered.promise
  controller.abort(new Error('cancel selected content'))
  release.resolve()
  const result=await pending
  assert.ok(result instanceof Error||result.isError)
  assert.match(result instanceof Error?result.message:JSON.stringify(result.content),/cancel selected content/)
  assert.notEqual(result.value?.kind,'content','cancelled content is not delivered as a successful body')
  await f.runtime.readModelIdentity(caller('root'),'root',signal())
})
