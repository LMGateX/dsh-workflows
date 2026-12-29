import assert from 'node:assert/strict'
import {test} from 'node:test'
import { seedLegacyHistory, operator, fixture,policy,caller,signal,mountedFixture,loadSDK} from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const workflow = { title: 'Identity', axes: [] }
const reference = locator => ({ source: { kind: 'unverified' }, locator })

test('explicit source history cleanup removes old record bodies and derived copies without changing the current task reference or replay safety',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:reference('unique-old-source-marker')})
 await f.apply('put-task-reference',{localTicketId:'A',value:reference('current-report')})
 await seedLegacyHistory(f)
 const before=await f.read(),rev=before.records.revision
 const result=await f.runtime.historyAction(operator,'root',{action:'purge-source',domain:'records',request:{operationId:'source-clear-A',expectedRevision:rev,throughRevision:rev,targets:[{kind:'task-reference',workflowId:'flow',localTicketId:'A'}]}},signal())
 assert.equal(result.sourceRecordsDeleted,true)
 assert.equal(result.sourceRemovedVersions,1)
 assert.equal(result.derivedHistoryDeleted,true)
 assert.equal(result.derivedPurgedRows,1)
 assert.equal(result.acknowledgedSuppressionRows,1)
 assert.equal(result.nativeConversationDeleted,false)
 const raw=await f.instrumentStorage.read(before.instance.instrumentInstanceId)
 assert(!JSON.stringify(raw).includes('unique-old-source-marker'))
 assert(JSON.stringify(raw).includes('current-report'))
 const page=await f.runtime.historyAction(operator,'root',{action:'query',query:{kind:'task-reference',recordId:JSON.stringify(['flow','A'])}},signal())
 const detail=await f.runtime.historyAction(operator,'root',{action:'detail',historyIds:page.rows.map(r=>r.historyId)},signal())
 assert(!JSON.stringify(detail).includes('unique-old-source-marker'))
 assert.deepEqual((await f.read()).records.taskReferences,[])
 assert.equal((await f.runtime.legacySnapshot(operator,'root')).taskReferences[0].value.locator,'current-report')
 const replay=await f.runtime.historyAction(operator,'root',{action:'purge-source',domain:'records',request:{operationId:'source-clear-A',expectedRevision:rev,throughRevision:rev,targets:[{kind:'task-reference',workflowId:'flow',localTicketId:'A'}]}},signal())
 assert.equal(replay.replayed,true)
 assert.equal(replay.sourceRemovedVersions,1)
 assert.equal(replay.derivedPurgedRows,1)
})

test('lossless compact and latest-only purge acknowledge both stages without claiming any deletion',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:reference('latest-only')})
 const history=async request=>f.runtime.historyAction(operator,'root',request,signal())
 await seedLegacyHistory(f)
 const read=async()=>history({action:'query',query:{kind:'task-reference'}})
 const before=await read()
 const compact=await history({action:'compact-source',domain:'records',request:{operationId:'lossless',expectedRevision:before.sourceRevisions.records}})
 const afterCompact=await read(),rev=afterCompact.sourceRevisions.records
 const purge={action:'purge-source',domain:'records',request:{operationId:'latest-only',expectedRevision:rev,throughRevision:rev,targets:[{kind:'task-reference',workflowId:'flow',localTicketId:'A'}]}}
 const done=await history(purge)
 for(const receipt of [compact,done,await history(purge)]){
  assert.equal(receipt.derivedHistoryDeleted,false)
  assert.equal(receipt.sourceRecordsDeleted,false)
  assert.equal(receipt.derivedPurgedRows,0)
  assert.equal(receipt.acknowledgedSuppressionRows,0)
  assert.equal(receipt.sourceRemovedVersions,0)
  assert.equal(receipt.derivedOutcome,'completed')
  assert.equal(receipt.sourceOutcome,'completed')
  assert.equal(receipt.nativeConversationDeleted,false)
 }
 assert.deepEqual((await read()).rows,before.rows)
})

test('mounted cleanup receipt distinguishes actual removal and leaves the native conversation unchanged',async t=>{
 const {createUserMessage}=await loadSDK('@deepseek-ai/dsh-llm')
 const f=await mountedFixture(t,{configureBeforeMount({root}){
  root.session=createTestSession(root.id,[],root.session.header)
  root.session.append('user/message',createUserMessage({content:[{type:'text',text:'shared old wording'}],source:{kind:'user'}}),{surfaceOp:'append'})
 }})
 await f.saveEnabledFixturePolicy(policy())
 for(const [expectedRevision,fields] of [{action:'put-workflow',value:workflow},{action:'put-task-reference',localTicketId:'A',value:reference('shared old wording')},{action:'put-task-reference',localTicketId:'A',value:reference('current')}].entries()){
  await f.runtime.seedLegacyIdentity(caller('root'),'root',{...fields,operationId:'native-control-'+expectedRevision,expectedRevision,workflowId:'flow'},signal())
 }
 await seedLegacyHistory(f)
 const {TypertGatewayService}=await loadSDK('@deepseek-ai/dsh-api-gateway')
 const gateway=new TypertGatewayService(f.ctx,{})
 const action=request=>gateway.invoke({namespace:'workflowsControls',method:'historyAction',args:{sessionId:'root',request},peer:f.peer,signal:signal()})
 const page=await action({action:'query',query:{kind:'task-reference'}}),rev=page.sourceRevisions.records
 assert.equal(page.total,2)
 const before=[...f.root.session.ownEvents()],beforeSurface=f.root.session.deriveMessages()
 assert.equal(beforeSurface[0].content[0].text,'shared old wording')
 const request={action:'purge-source',domain:'records',request:{operationId:'native-control-purge',expectedRevision:rev,throughRevision:rev,targets:[{kind:'task-reference',workflowId:'flow',localTicketId:'A'}]}}
 const completed=await action(request)
 assert.equal(completed.operationId,'native-control-purge');assert.equal(completed.sourceRemovedVersions,1);assert.equal(completed.derivedPurgedRows,1)
 assert.equal(completed.nativeConversationDeleted,false)
 assert.equal((await action(request)).replayed,true)
 assert.deepEqual([...f.root.session.ownEvents()],before)
 assert.deepEqual(f.root.session.deriveMessages(),beforeSurface)
})

test('legacy completed receipts replay only evidenced counts without rewriting saved acknowledgements',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:reference('old')})
 await f.apply('put-task-reference',{localTicketId:'A',value:reference('current')})
 await seedLegacyHistory(f)
 const rev=(await f.read()).records.revision
 const input={action:'purge-source',domain:'records',request:{operationId:'legacy-completed',expectedRevision:rev,throughRevision:rev,targets:[{kind:'task-reference',workflowId:'flow',localTicketId:'A'}]}}
 const cleanup=()=>f.runtime.historyAction(operator,'root',input,signal())
 const actual=await cleanup()
 const journal=[...f.units].find(([key])=>key.startsWith('cleanup_'))[1]
 const saved=await journal.read(),{tracksDerived,derivedCount,...legacyPlan}=saved.rows[0]
 const {derivedOutcome,derivedPurgedRows,acknowledgedSuppressionRows,sourceOutcome,sourceRemovedVersions,operationId,...legacyResult}=actual
 const legacy={...saved,rows:[{...legacyPlan,result:legacyResult}]}
 const bytes=JSON.stringify(legacy)
 journal.read=async()=>legacy
 journal.compareAndSwap=async()=>assert.fail('legacy replay must not rewrite its journal')
 await f.reopen()
 const replay=await cleanup()
 assert.equal(replay.replayed,true);assert.equal(replay.sourceRemovedVersions,1);assert.equal(replay.sourceRecordsDeleted,true)
 assert.equal(replay.derivedOutcome,'completed');assert.equal(replay.derivedPurgedRows,null);assert.equal(replay.derivedHistoryDeleted,null)
 assert.equal(JSON.stringify(legacy),bytes)
})
