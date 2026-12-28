import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fixture,policy,caller} from './fixtures/runtime-host.mjs'

test('retired tree and cwd arguments fail before preflight, delegation intents or native creation',async t=>{
 const f=await fixture(t,{initialPolicy:policy()});f.ports.capabilities={...f.ports.capabilities,nativeInitialChildCwd:'supported'}
 let starts=0;f.ports.createContinuable=async()=>{starts++;return {childId:'should-not-create',messageId:'none'}}
 let preflights=0;f.ports.authorizeInitialChildCwd=async()=>{preflights++;throw new Error('must not reach cwd preflight')}
 const before=[...f.units.keys()]
 for(const key of ['worktree','cwd']){
  await assert.rejects(f.runtime.delegate(caller('root'),{description:'task',prompt:'work',[key]:'/outside',operationId:'preflight-denied'},f.exec()),
   {code:'invalid-input',message:new RegExp('unknown key '+key)})
 }
 assert.equal(preflights,0)
 assert.deepEqual(f.gitCalls,[])
 assert.equal(starts,0);assert.deepEqual([...f.units.keys()],before)
})
