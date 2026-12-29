import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actualAgent, fixture, policy } from './fixtures/runtime-host.mjs'

test('hot Runtime reads enumerate both cuts but fingerprint only relevant live headers', async t => {
  const f = await fixture(t, { known: true, initialPolicy: policy() })
  const reads = { owner: 0, unrelated: 0 }
  function countImmutableHeader(agent, group) {
    // These four scalar fields have no getters and cannot change after the snapshot.
    // The observer counts public metadata reads, not allocations in a private cache.
    const header = Object.freeze({ ...agent.session.header })
    agent.session.header = new Proxy(header, { get(value, key, receiver) {
      if (key === 'version' || key === 'createdAt' || key === 'cwd' || key === 'isSeeded') reads[group]++
      return Reflect.get(value, key, receiver)
    } })
    return agent
  }
  countImmutableHeader(f.agents.get('old-child'), 'owner')
  const outsiders = 384
  for (let i = 0; i < outsiders; i += 2) {
    const owner = `foreign-${i}`
    f.agents.set(owner, countImmutableHeader(actualAgent(owner), 'unrelated'))
    f.agents.set(`${owner}-child`, countImmutableHeader(actualAgent(`${owner}-child`, { parent: owner, managed: true }), 'unrelated'))
  }
  await f.read(); await new Promise(resolve => setImmediate(resolve))
  const before = await f.read()
  reads.owner = 0; reads.unrelated = 0
  let enumerations = 0, rows = 0
  const liveAgents = f.ports.liveAgents
  f.ports.liveAgents = () => { const list = liveAgents(); enumerations++; rows += list.length; return list }
  const rounds = 4
  for (let i = 0; i < rounds; i++) assert.equal(await f.read(), before)
  t.diagnostic(JSON.stringify({ rounds, enumerations, rows, staticHeaderReads: reads }))
  assert.equal(enumerations, 2 * rounds, 'both synchronous cuts remain; there is no constant-time registry enumeration')
  assert.equal(rows, (outsiders + 4) * enumerations)
  assert.ok(reads.owner > 0, 'the related live member still contributes its fingerprint')
  assert.equal(reads.unrelated, 0, 'a proved unrelated immutable header is not fully read for its fingerprint')
  // A provider with no compact membership proof requires the old conservative scan.
  delete f.ports.nativeSubagentCountState
  await f.read()
  assert.ok(reads.unrelated >= 2 * 4 * outsiders, 'both cuts fingerprint all potentially relevant rows when proof is absent')
})

test('frozen accessor-backed metadata is sampled at A, not through its later getter', async t => {
  const f = await fixture(t, { known: true, initialPolicy: policy() })
  await f.read(); await new Promise(resolve => setImmediate(resolve))
  const child = f.agents.get('old-child')
  let changed = 0
  child.session.header = Object.freeze({ ...child.session.header, get createdAt() { return changed } })
  child.status = 'running' // make the body start; no lifecycle notification is delivered
  const read = f.instrumentStorage.read.bind(f.instrumentStorage)
  f.instrumentStorage.read = async (...args) => { const value = await read(...args); changed++; return value }
  await assert.rejects(f.read(), { code: 'revision-conflict' })
  assert.equal(changed, 2, 'unstable source exhausts the existing two real A/B attempts')
})
