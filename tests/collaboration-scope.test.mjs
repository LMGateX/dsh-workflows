import assert from 'node:assert/strict'
import {test} from 'node:test'
import {bindTasks,fixture,policy,caller,signal,actualAgent} from './fixtures/runtime-host.mjs'

async function prepared(t) {
 const f=await fixture(t,{initialPolicy:policy()})
 await f.apply('put-workflow',{value:{title:'Scope',axes:[]}})
 for(const id of ['A','B'])await f.apply('put-task-reference',{localTicketId:id,
  value:{source:{kind:'unverified'},locator:'source-'+id,label:id==='A'?'assigned-task':'private-sibling-task'}})
 await bindTasks(f,'flow',['A','B'])
 return f
}

test('native descendants cannot read sibling business or directories through plugin instruments', async t => {
  const f = await prepared(t)
  const sibling = actualAgent('sibling', { parent: 'root', managed: true, cwd: '/private-sibling-tree' })
  await f.created(sibling)
  const root = await f.read()
  assert.equal(root.worktreeBindings, undefined)
  assert.equal(root.nativeExecutions.find(row => row.sessionId === sibling.id).headerCwd, '/private-sibling-tree')
  for (const id of [sibling.id, 'old-child']) {
    await assert.rejects(f.read(id, caller(id)), { code: 'access-denied' })
    const messages = await f.runtime.preStep(caller(id), signal())
    assert.deepEqual(messages, [])
  }
  const owner = await f.runtime.preStep(caller('root'), signal())
  assert.doesNotMatch(JSON.stringify(owner), /assigned-task|source-A|private-sibling-task|private-sibling-tree|source-B/)
  assert.equal(f.runtime.readModelSource, undefined)
})

test('known legacy resource IDs cannot expose sibling business or paths to ordinary children',async t=>{
 const f=await prepared(t)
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
  const current=await f.runtime.preStep(caller(id),signal())
  assert.doesNotMatch(JSON.stringify([view,current]),/legacy-B|private-ticket-B-tree|private business for ticket B/)
 }
 assert.deepEqual(f.gitCalls,[])
 assert.deepEqual(await f.resourceStorage.read(),retained)
})
