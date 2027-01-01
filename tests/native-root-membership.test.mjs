import assert from 'node:assert/strict'
import { test } from 'node:test'
import { operator, mountedFixture, signal, actualAgent, deferred, core } from './fixtures/runtime-host.mjs'

const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)) }
const runner = (id, parent) => Object.assign(actualAgent(id, { parent, managed: true }), { status: 'running' })
const direct = id => ({ id, createdAt: 0, mode: 'continuable', label: id, name: id })

// These providers are controlled public rootOf/catalog seams, not SDK Agents or a copied manager.
test('root owner counts a runner below two cold creators on its first mounted read', async t => {
  let calls = 0, walks = 0
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, agents, root }) {
    agents.delete('child')
    ctx.provide('subagents', {
      rootOf(agent) { assert.equal(agents.get(agent.id), agent); return root },
      async listChildren() { calls++; return [direct('cold-a')] },
      async listDescendants() { walks++; throw new Error('whole tree forbidden') },
    })
  } })
  f.agents.set('leaf', runner('leaf', 'cold-b'))
  const read = () => f.runtime.readSession(operator, 'root', signal())
  const first = await read()
  assert.equal(first.windows.S.used, 1)
  assert.equal(first.windows.S.countKnown, true)
  assert.deepEqual(first.windows.S.depth, { direct: 0, deeper: 0, unknown: 1, levels: {} })
  await assert.rejects(f.runtime.readSession(operator, 'leaf', signal()), { code: 'feature-disabled' }, 'runtime-root count facts cannot substitute for current business lineage authorization')
  await settle(); await read()
  const baseline = calls
  for (let i = 0; i < 4; i++) assert.equal((await read()).windows.S.used, 1)
  assert.equal(calls, baseline)
  assert.equal(walks, 0)
  const sourceReads = f.sessionReads.length
  await f.mounted.ports.nativeSubagentActivity('root')
  assert.equal(f.sessionReads.length, sourceReads, 'the public count port never observes cold creators; Runtime ACL remains separate')
})

test('a named cold edge bridges only consistent resident prefixes, never the delegation budget', async t => {
  const names = new Map(), calls = []
  let foreign
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, agents, root }) {
    agents.delete('child')
    ctx.provide('subagents', {
      rootOf: agent => agent === foreign ? foreign : root,
      namesOf(agent) { calls.push(agent); return names.get(agent) },
      async listChildren() { return [direct('cold-id')] },
    })
  } })
  const cold = actualAgent('cold-id', { parent: 'root', managed: true })
  const mid = actualAgent('mid-id', { parent: cold.id, managed: true }), leaf = runner('leaf-id', mid.id)
  mid.session.header.delegationDepth = 5; leaf.session.header.delegationDepth = 6
  names.set(leaf, { self: 'a/b/c', parent: 'a/b' })
  names.set(mid, { self: 'a/b', parent: 'a' })
  for (const agent of [cold, mid, leaf]) f.agents.set(agent.id, agent)
  const check = async known => {
    const s = await f.mounted.ports.nativeSubagentActivity('root')
    assert.equal(s.running, 1)
    assert.equal(s.known, true)
    assert.deepEqual(s.depth, known ? { direct: 0, deeper: 1, unknown: 0, levels: { '3': 1 } }
      : { direct: 0, deeper: 0, unknown: 1, levels: {} })
  }
  await check(true); assert.equal(calls.length, 0)
  f.agents.delete(cold.id); await check(true)
  names.set(mid, { self: 'x/b', parent: 'x' }); await check(false)
  names.set(mid, { self: 'a/b', parent: 'a' }); foreign = mid; await check(false)
  f.agents.set(cold.id, cold); await check(false) // A complete ID chain still crosses a verified foreign root.
  foreign = undefined; await check(true)
  f.agents.delete(cold.id); f.agents.set(leaf.id, runner(leaf.id, mid.id)); await check(false)
  f.agents.set(cold.id, cold); await check(true)
})

test('missing, malformed or anonymous native names never repair a broken chain or change S', async t => {
  let names
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, agents, root }) {
    agents.delete('child')
    ctx.provide('subagents', { rootOf: () => root, namesOf() { return names() }, async listChildren() { return [] } })
  } })
  const leaf = runner('id/leaf', 'cold-id'); f.agents.set(leaf.id, leaf)
  const check = async () => {
    const s = await f.mounted.ports.nativeSubagentActivity('root')
    assert.equal(s.running, 1); assert.equal(s.known, true)
    assert.deepEqual(s.depth, { direct: 0, deeper: 0, unknown: 1, levels: {} })
  }
  names = () => { throw new Error('unavailable') }; await check()
  for (const self of [leaf.id, 'cold-id/leaf', 'a', 'lead/b', 'a//b', 'a/B', 'a/' + 'b'.repeat(33), 'a/'.repeat(64) + 'b']) {
    names = () => ({ self, parent: self.split('/').slice(0, -1).join('/') }); await check()
  }
  names = () => ({ self: 'a/b', parent: 'x' }); await check()
  names = () => ({ self: 'a/b', parent: 'a' })
  leaf.session.header.parentSession = leaf.id; await check()
  delete leaf.session.header.parentSession; await check()
})

test('a verified cold creator log does not manufacture missing workspace identity', async t => {
  const intermediate = actualAgent('cold-child', { managed: true, parent: 'unverified-root' })
  const unverified = actualAgent('unverified-root', { cwd: '/unverified' })
  const cold = new Map([intermediate, unverified].map(agent => [agent.id, agent.session]))
  const readers = [], disposals = []
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, agents }) {
    agents.set('leaf', runner('leaf', intermediate.id))
    ctx.set('sessionQuery', { async observeSession(id) {
      const session = cold.get(id)
      assert(session, 'only the two cold lineage records are available')
      readers.push(id)
      return { header: session.header, events: session.ownEvents(), inheritedEventCount: 0, [Symbol.dispose]() { disposals.push(id) } }
    } })
  } })
  assert.equal(await f.mounted.ports.readSessionPolicy('leaf', signal()), undefined)
  assert.deepEqual([...new Set(readers)], [intermediate.id, unverified.id]); assert.deepEqual(disposals, readers)
  await assert.rejects(f.runtime.readSession(operator, 'leaf', signal()), { code: 'feature-disabled' }, 'the live child and intermediate cwd cannot supply the missing root workspace')
})

test('a nonroot owner excludes siblings and marks an unclosed same-tree creator chain unknown', async t => {
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, agents, root }) {
    ctx.provide('subagents', { rootOf(agent) { assert.equal(agents.get(agent.id), agent); return root }, async listChildren() { return [] } })
  } })
  f.agents.set('direct', runner('direct', 'child'))
  f.agents.set('sibling', runner('sibling', 'root'))
  const directOnly = await f.mounted.ports.nativeSubagentActivity('child')
  assert.equal(directOnly.running, 1)
  assert.equal(directOnly.known, true)
  f.agents.set('cold-leaf', runner('cold-leaf', 'missing-creator'))
  const unclosed = await f.mounted.ports.nativeSubagentActivity('child')
  assert.equal(unclosed.running, 1, 'same runtime tree never proves nonroot ancestry')
  assert.equal(unclosed.known, false)
  assert.equal(unclosed.reason, 'native-subagent-membership-unproven')
  assert.deepEqual(unclosed.depth, { direct: 1, deeper: 0, unknown: 0, levels: { '1': 1 } })
})

test('a nonroot observer cannot use a root-relative path for a retained runner', async t => {
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, root }) {
    ctx.provide('subagents', { rootOf: () => root, async listChildren() { return [direct('parent-id')] },
      namesOf: () => ({ self: 'owner/parent/leaf', parent: 'owner/parent' }) })
  } })
  const parent = actualAgent('parent-id', { parent: 'child', managed: true })
  f.agents.set(parent.id, parent); f.agents.set('leaf-id', runner('leaf-id', parent.id))
  const read = () => f.mounted.ports.nativeSubagentActivity('child')
  assert.deepEqual((await read()).depth.levels, { '2': 1 })
  f.agents.delete(parent.id)
  const retained = await read()
  assert.equal(retained.running, 1)
  assert.deepEqual(retained.depth, { direct: 0, deeper: 0, unknown: 1, levels: {} })
})

test('runtime full and model current reads revalidate root ownership without lifecycle events', async t => {
  let childRoot
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, agents, root, child }) {
    const other = actualAgent('other'); agents.set(other.id, other)
    child.status = 'running'; childRoot = root
    ctx.provide('subagents', {
      rootOf(agent) { assert.equal(agents.get(agent.id), agent); return agent === child ? childRoot : agent },
      async listChildren() { return [direct('child')] },
    })
  } })
  const read = () => f.runtime.readSession(operator, 'root', signal())
  await read(); await settle(); assert.equal((await read()).windows.S.used, 1)
  childRoot = f.agents.get('other')
  assert.equal((await read()).windows.S.used, 0, 'same Agent/header/status but another runtime root invalidates a hot projection')
  const current = await f.runtime.readObservedSession(operator, 'root', signal())
  assert.equal(current.windows.S.used, 0)
  assert.equal(current.windows.S.countKnown, true)
})

test('root proof refusal remains unknown after a late clean catalog and preserves current authorization', async t => {
  const listing = deferred(); let refused = false
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, root, child }) {
    child.status = 'running'
    ctx.provide('subagents', {
      rootOf() { if (refused) throw new Error('root access denied'); return root },
      listChildren() { return listing.promise },
    })
  } })
  const read = () => f.runtime.readSession(operator, 'root', signal())
  assert.equal((await read()).windows.S.used, 1)
  refused = true; listing.resolve([direct('child')]); await settle()
  const denied = await read()
  assert.equal(denied.windows.S.used, 1, 'readable creator evidence remains a lower bound')
  assert.equal(denied.windows.S.countKnown, false)
  assert.equal(denied.windows.S.countReason, 'native-subagent-runtime-root-unavailable')
  assert.deepEqual(denied.nativeStops, [])
  refused = false
  assert.equal((await read()).windows.S.countKnown, true, 'permission recovery is rechecked, never cached')
})

test('different roots, ordinary forks and external catalog rows stay outside local S', async t => {
  const roots = new Map()
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, agents, root, child }) {
    child.status = 'running'; roots.set(child, root)
    ctx.provide('subagents', {
      rootOf(agent) { assert.equal(agents.get(agent.id), agent); return roots.get(agent) ?? agent },
      async listChildren() { return [direct('child'), { id: 'external', createdAt: 1, mode: 'external', name: 'external' }] },
    })
  } })
  const fork = actualAgent('fork', { parent: 'root' }); fork.status = 'running'
  const other = actualAgent('other'), forkChild = runner('fork-child', 'fork'), outside = runner('outside', 'cold-outside')
  roots.set(forkChild, fork); roots.set(outside, other)
  for (const a of [fork, other, forkChild, outside]) f.agents.set(a.id, a)
  const read = () => f.runtime.readSession(operator, 'root', signal())
  assert.equal((await read()).windows.S.used, 1)
  await settle(); assert.equal((await read()).windows.S.countKnown, true)
  const baseline = f.mounted.ports.nativeSubagentCountState('root').liveMembershipToken
  f.child.status = 'idle'
  assert.equal((await read()).windows.S.used, 0)
  f.child.status = 'running'
  assert.equal((await read()).windows.S.used, 1)
  const replacement = runner('child', 'root'); f.agents.set('child', replacement)
  roots.set(replacement, other)
  assert.equal((await read()).windows.S.used, 0, 'same-id replacement cannot reuse old root ownership')
  assert.notEqual(f.mounted.ports.nativeSubagentCountState('root').liveMembershipToken, baseline)
})

test('same-id root and service replacement cannot certify stale runtime membership', async t => {
  let oldRoot, provider
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, root, child }) {
    oldRoot = root; child.status = 'running'
    provider = { rootOf() { return root }, async listChildren() { return [direct('child')] } }
    ctx.provide('subagents', provider)
  } })
  const read = () => f.runtime.readSession(operator, 'root', signal())
  await read(); await settle(); assert.equal((await read()).windows.S.countKnown, true)
  f.agents.set('root', actualAgent('root'))
  assert.equal((await read()).windows.S.countKnown, false, 'returned old root is no longer the exact registry root')
  f.agents.set('root', oldRoot)
  assert.equal((await read()).windows.S.countKnown, true)
  const before = f.mounted.ports.nativeSubagentCountState('root').liveMembershipToken
  f.ctx.set('subagents', { rootOf() { return oldRoot }, async listChildren() { return [] } })
  assert.notEqual(f.mounted.ports.nativeSubagentCountState('root').liveMembershipToken, before)
  assert.equal((await read()).windows.S.used, 1)
  f.ctx.set('subagents', { rootOf() { throw new Error('new service denies old Agents') }, async listChildren() { return [] } })
  assert.equal((await read()).windows.S.countKnown, false)
})

test('legacy service cannot turn an unclosed cold chain into known zero', async t => {
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, agents }) {
    agents.delete('child'); ctx.provide('subagents', { async listChildren() { return [direct('cold-a')] } })
  } })
  f.agents.set('leaf', runner('leaf', 'cold-b'))
  const read = () => f.runtime.readSession(operator, 'root', signal())
  for (let i = 0; i < 2; i++) {
    const snapshot = await read()
    assert.equal(snapshot.windows.S.used, 0)
    assert.equal(snapshot.windows.S.countKnown, false)
    assert.equal(snapshot.windows.S.countReason, 'native-subagent-membership-unproven')
    await settle()
  }
})

test('cancellation raised during synchronous root verification preserves the exact reason', async t => {
  const control = new AbortController(), reason = new Error('caller cancelled root check')
  let cancel = false
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, root }) {
    ctx.provide('subagents', { rootOf() { if (cancel) control.abort(reason); return root }, async listChildren() { return [] } })
  } })
  cancel = true
  await assert.rejects(f.mounted.ports.nativeSubagentActivity('root', control.signal), error => error === reason)
})

test('runtime-root-only members retain stop event routing across cold creators and deduplicate run edges', async t => {
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, agents, root }) {
    agents.delete('child')
    ctx.provide('subagents', { rootOf() { return root }, async listChildren() { return [direct('cold-a')] } })
  } })
  const leaf = runner('leaf', 'cold-b'); f.agents.set(leaf.id, leaf)
  const read = () => f.runtime.readSession(operator, 'root', signal())
  assert.equal((await read()).windows.S.used, 1)
  const end = { id: 'leaf', provider: 'controlled', local: true, stopReason: 'refusal', runId: 'run-c' }
  leaf.status = 'idle'
  f.ctx.emit('subagent/end', end); f.ctx.emit('subagent/end', end)
  await settle()
  const snapshot = await read()
  assert.equal(snapshot.nativeStops.filter(row => row.sessionId === 'leaf').length, 1)
  assert.equal(snapshot.nativeStops.find(row => row.sessionId === 'leaf').outcome, 'refusal')
})

test('public catalog projection validates named rows and releases every observation on failure', async t => {
  for (const variant of ['named', 'absent', 'throws', 'denied']) {
    let reads = 0, releases = 0, walks = 0
    const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, root, child }) {
      child.status = 'running'
      ctx.provide('subagents', { rootOf() { return root }, async listDescendants() { walks++; throw new Error('whole-tree forbidden') } })
      ctx.set('sessionQuery', { async observeSession(_id, options) {
        reads++; assert(options.signal instanceof AbortSignal)
        if (variant === 'denied') throw new Error('catalog denied')
        return { get projections() {
          if (variant === 'throws') throw new Error('projection rejected')
          return variant === 'absent' ? undefined : { values: { subagentCatalog: [direct('child')] } }
        }, [Symbol.dispose]() { releases++ } }
      } })
    } })
    const read = () => f.runtime.readSession(operator, 'root', signal())
    await read(); await settle()
    const snapshot = await read()
    assert.equal(snapshot.windows.S.used, 1)
    assert.equal(snapshot.windows.S.countKnown, variant === 'named')
    if (variant !== 'named') assert.equal(snapshot.windows.S.countReason,
      variant === 'absent' ? 'native-subagent-diagnostic-invalid' : 'native-subagent-listing-rejected')
    assert.equal(walks, 0)
    assert.equal(releases, variant === 'denied' ? 0 : reads)
    const baseline = reads
    for (let i = 0; i < 3; i++) await f.mounted.ports.nativeSubagentActivity('root')
    assert.equal(reads, baseline)
  }
})

test('disposing a Host cancels a pending public catalog and releases its late lease', async t => {
  const pending = deferred(); let querySignal, reads = 0, releases = 0
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, root }) {
    ctx.provide('subagents', { rootOf() { return root }, async listDescendants() { assert.fail('whole-tree forbidden') } })
    ctx.set('sessionQuery', { async observeSession(_id, options) {
      reads++; querySignal = options.signal; return pending.promise
    } })
  } })
  await f.mounted.ports.nativeSubagentActivity('root'); await settle()
  assert(reads > 0)
  await f.mounted.dispose()
  assert.equal(querySignal.aborted, true)
  pending.resolve({ projections: { values: { subagentCatalog: [] } }, [Symbol.dispose]() { releases++ } })
  await settle()
  assert.equal(releases, reads)
  await assert.rejects(f.mounted.ports.nativeSubagentActivity('root'))
})

test('the A to B live cut rebuilds when runtime ownership changes after the count body', async t => {
  let selectedRoot, otherRoot, change = false, ports
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, agents, root, child }) {
    otherRoot = actualAgent('other'); agents.set(otherRoot.id, otherRoot)
    selectedRoot = root; child.status = 'running'
    ctx.provide('subagents', { rootOf(agent) { return agent === child ? selectedRoot : agent }, async listChildren() { return [direct('child')] } })
  }, runtimeCreated(_runtime, value) { ports = value } })
  const activity = ports.nativeSubagentActivity.bind(ports)
  ports.nativeSubagentActivity = async (...args) => {
    const value = await activity(...args)
    if (change) { change = false; selectedRoot = otherRoot }
    return value
  }
  change = true
  const snapshot = await f.runtime.readSession(operator, 'root', signal())
  assert.equal(snapshot.windows.S.used, 0, 'the old body cannot be stamped with a new ownership token')
  assert.equal(snapshot.windows.S.countKnown, true)
})

test('runtime-root event attribution does not rebuild the live index for every status edge', async t => {
  let lists = 0
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, agents, root }) {
    ctx.set('agents', { get: id => agents.get(id), list() { lists++; return [...agents.values()] } })
    ctx.provide('subagents', { rootOf() { return root }, async listChildren() { return [direct('child')] } })
  } })
  await f.mounted.ports.nativeSubagentActivity('root'); await settle()
  const baseline = lists
  for (let i = 0; i < 100; i++) f.ctx.emit('agent/status', { agent: f.child, status: 'running' })
  assert.equal(lists, baseline, 'root routing must use exact registry get, leaving reconciliation coalesced')
})

test('verified other-root runtime members do not rebuild an owner full projection', async t => {
  const ownership = new Map()
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, root, child }) {
    ownership.set(child, root)
    ctx.provide('subagents', { rootOf(agent) { return ownership.get(agent) ?? agent }, async listChildren() { return [direct('child')] } })
  } })
  const read = () => f.runtime.readSession(operator, 'root', signal())
  await read(); await settle(); await read()
  let reads = 0
  const fullRead = core.SessionInstruments.prototype.read
  core.SessionInstruments.prototype.read = async function(...args) { reads++; return fullRead.apply(this, args) }
  t.after(() => { core.SessionInstruments.prototype.read = fullRead })
  const other = actualAgent('other'), outside = runner('other-child', 'other')
  f.agents.set('other', other); f.agents.set(outside.id, outside); ownership.set(outside, other)
  await read()
  assert.equal(reads, 0, 'exact other-root proof is not a dependency of this owner body')
  f.agents.delete(outside.id); await read()
  assert.equal(reads, 0)
})
