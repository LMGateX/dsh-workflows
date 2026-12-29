import assert from 'node:assert/strict'
import {test} from 'node:test'
import {bindTasks,fixture,policy,caller,signal,actualAgent} from './fixtures/runtime-host.mjs'

const {sourceKey} = await import('../src/model-tools.ts')

async function assigned(t) {
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:{title:'Scope',axes:[]}})
 for(const id of ['A','B'])await f.apply('put-task-reference',{localTicketId:id,
  value:{source:{kind:'unverified'},locator:'source-'+id,label:id==='A'?'assigned-task':'private-sibling-task'}})
 await bindTasks(f,'flow',['A','B'])
 await f.assign('old-child','flow',['A'])
 return f
}

test('assigned descendants receive only their own scope and no sibling task or directory',async t=>{
 const f=await assigned(t)
 f.ports.flushSession=async()=>true
 f.ports.createContinuable=async(exec,r)=>{
  assert.equal(r.cwd,undefined)
  await f.created(actualAgent(r.childId,{parent:exec.agent.id,managed:true,cwd:'/private-sibling-tree'}))
  return {childId:r.childId,messageId:'scope-message'}
 }
 const result=await f.runtime.delegate(caller('root'),{description:'private-sibling-task',prompt:'work on B',workflowId:'flow',ticketIds:['B']},f.exec())
 assert.equal(result.assignment,'granted')
 const root=await f.read()
 assert.equal(root.worktreeBindings,undefined)
 assert.equal(root.nativeExecutions.find(row=>row.sessionId===result.childId).headerCwd,'/private-sibling-tree')
 const sibling=await f.read(result.childId)
 assert.deepEqual(sibling.assignment,{workflowId:'flow',ticketIds:['B']})
 assert.deepEqual(sibling.records.taskReferences,[])
 const child=await f.read('old-child')
 assert.equal(child.worktreeBindings,undefined)
 assert.deepEqual(child.assignment,{workflowId:'flow',ticketIds:['A']})
 assert.deepEqual(child.records.taskReferences,[])
 const messages=await f.runtime.preStep(caller('old-child'),signal())
 assert.ok(messages.length>0)
 assert.doesNotMatch(JSON.stringify([child,messages]),/assigned-task|source-A/)
 assert.doesNotMatch(JSON.stringify([child,messages]),/private-sibling-task|private-sibling-tree|source-B/)
 const selector={domain:'records',key:sourceKey('records','task-reference','flow','B')}
 assert.equal((await f.runtime.readModelSource(caller('old-child'),'old-child',selector,signal())).source,null)
})

test('known legacy resource IDs cannot expose sibling business or paths to assigned or unassigned children',async t=>{
 const f=await assigned(t)
 await f.created(actualAgent('unassigned-child',{parent:'root',managed:true}))
 const owner=(await f.read()).instance
 const resource={resourceId:'legacy-B',controlWorkspaceId:owner.controlWorkspaceId,ownerInstanceId:owner.instrumentInstanceId,
  identity:{repositoryPath:'/fixture/repo',root:'/fixture',path:'/private-ticket-B-tree',gitCommonDir:'/fixture/repo/.git',gitCommonDirIdentity:'common',gitDir:'/fixture/repo/.git/worktrees/B',gitDirIdentity:'private-B',pathIdentity:'tree-B',rootIdentity:'root',branchRef:'refs/heads/B',branchOwned:true,ownership:'owned',baseOid:'a'.repeat(40)},
  status:'retained',business:{status:'private business for ticket B'},businessAuthorId:'agent:root',references:[],retireRequest:null,entrancesClosed:false,nativeColdResumeClosed:false,diagnostic:null}
 assert.equal(await f.resourceStorage.compareAndSwap(0,{schemaVersion:1,revision:1,resources:[resource],leases:[]}),true)
 const retained=await f.resourceStorage.read()
 assert.equal(f.runtime.resourceAction,undefined)
 for(const id of ['old-child','unassigned-child','other','root']){
  const view=await f.read(id)
  const current=await f.runtime.readModelCurrent(caller(id),id,signal())
  assert.equal(current.collections.resource,undefined)
  assert.doesNotMatch(JSON.stringify([view,current]),/legacy-B|private-ticket-B-tree|private business for ticket B/)
  await assert.rejects(f.runtime.readModelSource(caller(id),id,{domain:'resource',key:sourceKey('resource',resource.resourceId)},signal()),{code:'invalid-input'})
 }
 assert.deepEqual(f.gitCalls,[])
 assert.deepEqual(await f.resourceStorage.read(),retained)
})
