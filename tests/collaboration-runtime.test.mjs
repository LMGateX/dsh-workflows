import assert from 'node:assert/strict'
import {test} from 'node:test'
import { bindTasks, fixture, mountedFixture, caller, operator, signal, policy, seedLegacyHistory, loadSDK } from './fixtures/runtime-host.mjs'

const workflow = { title: 'Cooperation', axes: [] }
const ref = (label = 'Source task') => ({ source: { kind: 'unverified' }, locator: 'fixture', label })

test('mounted native public history uses the RuntimeFacade with authenticated caller scope',async t=>{
 const f=await mountedFixture(t)
 await f.runtime.savePolicy({kind:'user',principalId:'user:operator',sessionId:null},policy(),0,signal())
 await f.runtime.seedLegacyIdentity(caller('root'),'root',{action:'put-workflow',operationId:'mounted-history-flow',expectedRevision:0,workflowId:'flow',value:workflow},signal())
 await seedLegacyHistory(f)
 const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
 const gateway = new TypertGatewayService(f.ctx, {})
 const request = { action: 'query', query: { kind: 'workflow' } }
 const invoke = peer => gateway.invoke({ namespace: 'workflowsControls', method: 'historyAction', args: { sessionId: 'root', request }, peer, signal: signal() })
 const page = await invoke(f.peer)
 assert.equal(page.total, 1)
 assert.equal(Object.hasOwn(page.rows[0], 'snapshot'), false)
 await assert.rejects(invoke({id:'foreign'}))
 for (const agent of [f.root, f.child]) assert.equal((await f.execute('workflows_history', { request }, agent)).error.info.code, 'UNKNOWN_TOOL')
})

test('old policy grants are inert and personal viewer state remains private',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:ref()})
 await bindTasks(f, 'flow', ['A'])
 await seedLegacyHistory(f)
 await f.grants.compareAndSwap(0,{schemaVersion:1,revision:1,grants:[{sessionId:'root',enabled:true},{sessionId:'old-child',enabled:false},{sessionId:'other',enabled:true},{sessionId:'stranger',enabled:true}]})
 await f.reopen()
 assert.deepEqual((await f.read()).policyGrants.grants,[])
 const prior = await f.controlsStorage.read()
 await assert.rejects(f.runtime.readPolicy(caller('root'),signal()),{code:'access-denied'})
 await assert.rejects(f.runtime.savePolicy(caller('root'),policy(),1,signal()),{code:'access-denied'})
 assert.deepEqual(await f.controlsStorage.read(),prior)
 await assert.rejects(f.runtime.historyAction(operator,'root',{action:'query',query:{kind:'viewer'}},signal()),/personal|viewer|unsupported/)
 const page=await f.runtime.historyAction(operator,'root',{action:'query',query:{kind:'task-reference'}},signal())
 assert.equal(page.total,1)
 const detail=await f.runtime.historyAction(operator,'root',{action:'detail',historyIds:page.rows.map(row=>row.historyId)},signal())
 assert(detail.rows.every(row=>!Object.hasOwn(row.snapshot,'view')&&!Object.hasOwn(row.snapshot,'hidden')))
})

test('unavailable derived history does not hide delivery mappings or retained identities',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'committed',value:ref('still saved')})
 await bindTasks(f, 'flow', ['A'])
 const open=f.ports.openUnitStorage.bind(f.ports)
 f.ports.openUnitStorage=async(name,parse)=>{if(name.startsWith('history_'))throw new Error('history unavailable');return open(name,parse)}
 await f.reopen()
 await assert.rejects(f.runtime.historyAction(operator,'root',{action:'query',query:{}},signal()),/history unavailable/)
 const current=await f.read()
 assert.equal(current.deliveryMap.configuration,1)
 assert.equal((await f.runtime.legacySnapshot(operator, 'root')).taskReferences.find(row=>row.localTicketId==='committed').value.label,'still saved')
})

test('configuration saves, reads, and cold reopening never backfill derived copies',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await bindTasks(f, 'flow', ['A'])
 const cfg=()=>f.runtime.historyAction(operator,'root',{action:'query',query:{kind:'configuration'}},signal())
 assert.equal((await cfg()).total,0)
 await f.save(policy({enabled:true,ticketWindowSize:9,runningSubagentLimit:9}))
 await f.read(); await f.reopen()
 assert.equal((await f.read()).windows.S.capacity,9)
 assert.equal((await cfg()).total,0)
})

test('authored reference history preserves actor and versions without growth or cross-owner disclosure',async t=>{
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:workflow})
 await f.apply('put-task-reference',{localTicketId:'A',value:ref('first')})
 await f.apply('put-task-reference',{localTicketId:'A',value:ref('second')})
 await seedLegacyHistory(f)
 const read=()=>f.runtime.historyAction(operator,'root',{action:'query',query:{kind:'task-reference',recordId:JSON.stringify(['flow','A'])}},signal())
 const page=await read()
 assert.equal(page.total,2)
 assert.equal(Object.hasOwn(page.rows[0],'snapshot'),false)
 const detail=await f.runtime.historyAction(operator,'root',{action:'detail',historyIds:page.rows.map(row=>row.historyId)},signal())
 assert.deepEqual(detail.rows.map(row=>row.snapshot.label),['first','second'])
 assert.equal(detail.rows[0].source.kind,'authored')
 assert.equal(detail.rows[0].source.author.principalId,'agent:root')
 assert.equal(typeof detail.rows[0].source.recordedAt,'number')
 await f.apply('put-task-reference',{localTicketId:'A',value:ref('not automatically captured')})
 await f.read();await f.read()
 assert.equal((await read()).total,2)
 await assert.rejects(f.runtime.historyAction(caller('old-child'),'old-child',{action:'query',query:{}},signal()),{code:'access-denied'})
 assert.equal((await f.runtime.historyAction(operator,'other',{action:'query',query:{kind:'task-reference'}},signal())).total,0)
})
