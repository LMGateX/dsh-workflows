import assert from 'node:assert/strict'
import {test} from 'node:test'
import {actualAgent,fixture,policy} from './fixtures/runtime-host.mjs'

test('reference windows and unknown S never veto native creation or start a plugin assignment',async t=>{
 const f=await fixture(t,{known:false,initialPolicy:policy({enabled:true,ticketWindowSize:1,runningSubagentLimit:1})})
 const child=actualAgent('advisory-native-child',{parent:'root',managed:true})
 await f.created(child)
 assert.equal(f.runtime.assign,undefined)
 const snap=await f.read()
 assert.equal(snap.windows.S.used,1,'the host live count is reported even at the reference limit')
 assert.equal(snap.windows.S.countKnown,false)
 assert.equal(snap.windows.S.overcommitted,false)
 assert.equal(snap.worktreeBindings,undefined,'native creation exposes no tree registry')
 assert.equal(snap.windows.T,undefined)
 assert.equal(snap.policy.windows.ticketWindowSize,1)
 assert.equal((await f.read(child.id)).assignment,undefined)
 const second=actualAgent('beyond-reference',{parent:'root',managed:true})
 await f.created(second)
 const over=(await f.read()).windows.S
 assert.equal(over.used,2)
 assert.equal(over.countKnown,false)
 assert.equal(over.overcommitted,true)
 assert.equal((await f.read(second.id)).assignment,undefined)
 assert.deepEqual(f.guards,[],'advisory windows install no native veto')
})
