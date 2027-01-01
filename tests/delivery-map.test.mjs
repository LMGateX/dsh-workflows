import { mappingFixture } from './fixtures/mapping.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { core, seedLegacyHistory, fixture, mountedFixture, caller, operator, policy, signal, workflow } from './fixtures/runtime-host.mjs'
const { openDeliveryMap } = await import('../src/controls/delivery-map.ts')

const mapping = { workflowId: 'flow', batch: 'B07', source: 'plans/B07/delivery.md', section: 'delivery',
  rows: 'nodes', key: ['batch', 'node'], revision: 'revision', handles: { D01: 'legacy' },
  display: { title: 'title', stage: 'events[].kind', owner: 'events[].owner', reason: 'events[].reason' },
  occupancy: { acquire: ['claimed'], retain: ['dispatched', 'transferred', 'received', 'submitted', 'accepted'],
    release: ['return_verified'], idle: ['unassigned'], overlay: ['hold', 'lifted', 'superseded'] } }
const bind = { action: 'map', operationId: 'bind', expectedRevision: 0, mapping }
const original = "## delivery\n```yaml\nrecord_schema: 3\nbatch: \"B07\"\nplan_rev: \"r4\"\ntarget: \"integration\"\nrevision: 1\nnodes: [{\"node\":\"D01\",\"title\":\"Example\",\"events\":[{\"kind\":\"unassigned\",\"by\":\"lead\",\"ref\":\"D01:1\"},{\"kind\":\"claimed\",\"by\":\"lead\",\"assignment_rev\":\"a1\",\"ref\":\"D01:2\"},{\"kind\":\"dispatched\",\"owner\":\"alice\",\"session\":\"s1\",\"workspace_ref\":\"tree1\",\"assignment_rev\":\"a1\",\"ref\":\"D01:3\"},{\"kind\":\"received\",\"assignment_rev\":\"a1\",\"ref\":\"D01:4\"},{\"kind\":\"transferred\",\"assignment_rev\":\"a2\",\"previous_rev\":\"a1\",\"by\":\"lead\",\"handoff_ref\":\"handoff1\",\"owner\":\"bob\",\"session\":\"s2\",\"workspace_ref\":\"tree2\",\"ref\":\"D01:5\"},{\"kind\":\"hold\",\"assignment_rev\":\"a2\",\"by\":\"lead\",\"scope\":\"all\",\"event_ref\":\"D01:5\",\"reason\":\"Pending decision\",\"ref\":\"D01:6\"}]},{\"node\":\"D02\",\"title\":\"Peer\",\"events\":[{\"kind\":\"unassigned\",\"by\":\"lead\",\"ref\":\"D02:1\"}]}]\n```"

async function seedHistory(f) {
  await f.apply('put-workflow', { value: { title: workflow.title, axes: [] } })
  await f.apply('put-task-reference', { localTicketId: 'legacy', value: { locator: 'history-only:D01', source: { kind: 'unverified' } } })
  await f.apply('set-task-progress', { localTicketId: 'legacy', value: { status: 'delivered' } })
}

async function ready(t) {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  f.text = original
  f.ports.readDeliverySource = async (instance, path) => {
    assert.equal(instance.controlWorkspaceId, 'W')
    assert.equal(path, mapping.source)
    return { root: '/test', text: f.text }
  }
  f.map = (request = bind, id = 'root') => f.runtime.deliveryMap(operator, id, request, signal())
  f.observe = () => f.runtime.readObservedSession(operator, 'root', signal())
  return f
}

const document = (revision, nodes, batch = 'B07') => ['## delivery', '```json', JSON.stringify({ batch, revision, nodes }), '```'].join('\n')
const claimed = node => ({ node, events: [{ kind: 'claimed' }] })

const detach = { action: 'unmap', operationId: 'detach', batch: 'B07', expectedRevision: 1 }
const rebind = { ...bind, operationId: 'bind-again', expectedRevision: 2 }

test('detach does not erase the source watermark or grant another owner a binding', async t => {
  const f = await ready(t)
  await f.map()
  const latest = document(5, ['D01', 'D02', 'D03'].map(claimed))
  f.text = latest
  assert.equal((await f.observe()).deliveryMap.used, 3)
  await f.map(detach)
  await f.reopen()
  for (const owner of ['root', 'other']) {
    const request = owner === 'root' ? rebind : bind
    const empty = await f.map({ action: 'mapped' }, owner)
    assert.equal(empty.configuration, owner === 'root' ? 2 : 0)
    assert.deepEqual(empty.sources, [])
    for (f.text of [original, latest.replace('claimed', 'unassigned'), document(6, ['D01', 'D02'].map(claimed))]) {
      await assert.rejects(f.map(request, owner), { code: 'revision-conflict' })
    }
  }
  f.text = latest
  assert.equal((await f.map(bind, 'other')).configuration, 1)
  assert.equal((await f.map(rebind)).configuration, 3)
  f.text = latest.replace('"revision":5', '"revision":6')
  assert.equal((await f.map({ action: 'mapped' }, 'other')).sources[0].revision, 6)
  f.text = latest
  const stale = (await f.observe()).deliveryMap
  assert.equal(stale.sources[0].status, 'stale')
  assert.equal(stale.used, null)
  assert.deepEqual(stale.rows, [])
})

for (const checkout of [undefined, { read: 'working-tree', branch: 'main' }]) {
  test(`table refresh locates the first conflicting row without exposing values (${checkout?.read ?? 'default'})`, async t => {
    const f = await ready(t)
    f.ports.readDeliverySource = async () => ({ root: '/test', text: f.text, token: 'a'.repeat(40) + ':tree' })
    await f.map({ ...bind, mapping: checkout ? { ...mapping, checkout } : mapping })
    for (const [nodes, reason] of [
      [[claimed('D01'), claimed('D01')], 'duplicate node at row 2'],
      [[claimed('D01'), { node: 'D02', events: [{ kind: 'claimed' }, { kind: 'private' }] }], 'unknown or inconsistent occupancy at row 2 event 2'],
      [[claimed('D02')], 'unresolved handle at position 1'],
    ]) {
      f.text = document(2, nodes)
      const view = (await f.observe()).deliveryMap
      assert.equal(view.sources[0].status, 'unavailable')
      assert.match(view.sources[0].issue, new RegExp(`^rule [0-9a-f]{12}: ${reason}$`))
      assert.equal(view.used, null)
      assert.deepEqual(view.rows, [])
      assert.doesNotMatch(JSON.stringify(await f.map({ action: 'mapped' })), /private|rule |issue|D01/)
    }
  })
}

test('redeclaring selectors cannot reinterpret the same source or conceal a lost node', async t => {
  const f = await ready(t)
  const nodes = ['D01', 'D02'].map(node => ({ ...claimed(node), alias: node, shadow: [{ kind: 'return_verified' }] }))
  const input = (revision, rows) => ['## delivery', '```json', JSON.stringify({ batch: 'B07', revision, alternate: 20,
    archive: nodes, nodes: rows }), '```'].join('\n')
  f.text = input(8, nodes)
  await f.map()
  const change = { ...bind, operationId: 'change', expectedRevision: 1 }
  await assert.rejects(f.map({ ...change, mapping: { ...mapping, display: { stage: 'shadow[].kind' } } }), { code: 'revision-conflict' })
  await f.map(detach)
  for (const override of [{ revision: 'alternate' }, { key: ['batch', 'alias'] }, { rows: 'archive' },
    { display: { ...mapping.display, stage: 'shadow[].kind' } }, { occupancy: { release: ['claimed'] } }]) {
    await assert.rejects(f.map({ ...rebind, mapping: { ...mapping, ...override } }), { code: 'revision-conflict' })
  }
  f.text = input(9, nodes.slice(0, 1))
  await assert.rejects(f.map({ ...bind, mapping: { ...mapping, rows: 'archive' } }, 'other'), { code: 'revision-conflict' })
  f.text = input(7, nodes)
  await assert.rejects(f.map({ ...bind, mapping: { ...mapping, revision: 'alternate' } }, 'other'), { code: 'revision-conflict' })
  f.text = input(9, nodes)
  assert.equal((await f.map(bind, 'other')).configuration, 1)
})

const sha = text => createHash('sha256').update(text).digest('hex')
// The old domain used a session-specific name and normalized field order in operation hashes.
async function legacyBinding(f, revision, prior = mapping, nodes = ['D01', 'D02'].map(claimed)) {
  const { instance } = await f.observe()
  const key = sha(JSON.stringify([instance.controlWorkspaceId, instance.instrumentInstanceId, instance.ownerSessionId]))
  const path = 'delivery_map_' + key.slice(0, 40)
  const text = document(revision, nodes)
  const normalized = { ...prior, display: { stage: prior.display.stage, ...prior.display } }
  const hash = sha(JSON.stringify(['map', 0, 'B07', normalized]))
  const seed = { schemaVersion: 1, revision: 2, key, configuration: 1,
    bindings: [{ mapping: normalized, rootHash: sha('/test'), nodes: ['D01', 'D02'], revision, hash: sha(text.split('\n')[2]) }],
    receipts: [{ operationId: 'bind', hash, appliedRevision: 1 }] }
  const legacy = new core.MemoryVersionedStorage(value => value, seed)
  f.units.set(path, legacy)
  await f.reopen()
  return { legacy, seed, text }
}

test('successful and rejected previews leave a cold legacy sidecar and workspace untouched', async t => {
  const f = await ready(t)
  const { legacy, seed, text } = await legacyBinding(f, 7)
  f.text = text
  const workspace = () => f.units.get('delivery_workspace_' + sha('W').slice(0, 40))?.read()
  assert.equal(await workspace(), undefined)
  const request = { action: 'preview', mapping, expectedRevision: 1 }
  await assert.rejects(f.map({ ...request, expectedRevision: 0 }), { code: 'revision-conflict' })
  assert.equal(await workspace(), undefined)
  assert.equal((await f.map(request)).revision, 7)
  assert.equal(await workspace(), undefined)
  assert.deepEqual(await legacy.read(), seed)
  await f.map(detach)
  assert.ok(await workspace())
})

test('two worktree paths reading the same Git branch blob share one interpretation watermark', async t => {
  const f = await ready(t)
  f.ports.readDeliverySource = async () => ({ root: '/test', text: original, token: 'a'.repeat(40) + ':observation' })
  const selected = { ...mapping, checkout: { read: 'git', branch: 'main' } }
  await f.map({ ...bind, mapping: selected })
  await f.map(detach)
  await f.reopen()
  const alias = { ...selected, source: '.agents/worktrees/desk/' + selected.source }
  const changed = { ...alias, display: { ...mapping.display, title: 'other' } }
  await assert.rejects(f.map({ ...rebind, mapping: changed }), { code: 'revision-conflict' })
  await assert.rejects(f.map({ ...bind, mapping: changed }, 'other'), { code: 'revision-conflict' })
  assert.equal((await f.map({ ...rebind, mapping: alias })).configuration, 3)
  const otherBranch = { ...changed, checkout: { read: 'git', branch: 'release' } }
  assert.equal((await f.map({ ...bind, mapping: otherBranch }, 'other')).configuration, 1)
})

test('a failed preview is never a failed durable write on the next request', async t => {
  const f = await ready(t)
  await f.runtime.preStep(caller('root'), signal())
  f.ports.readDeliverySource = async () => { throw new Error('compute-unavailable') }
  await assert.rejects(f.map({ action: 'preview', mapping, expectedRevision: 0 }), /compute-unavailable/)
  const messages = await f.runtime.preStep(caller('root'), signal())
  const text = messages.flatMap(message => message.content.map(part => part.text)).join('')
  assert.match(text, /Instrument state/)
  assert.doesNotMatch(text, /durability-commit-failed|state unknown/)
})

test('worker admission failures before a map CAS do not report unknown durability', async t => {
  const f = await ready(t)
  await f.runtime.preStep(caller('root'), signal())
  f.ports.compute = { async project() { throw new Error('compute-unavailable') } }
  await assert.rejects(f.map(), /compute-unavailable/)
  const messages = await f.runtime.preStep(caller('root'), signal())
  const text = messages.flatMap(message => message.content.map(part => part.text)).join('')
  assert.doesNotMatch(text, /durability-commit-failed|state unknown/)
  assert.match(text, /Instrument state/)
  assert.equal((await f.map({action: 'mapped'})).configuration, 0)
})

test('preview cannot reinterpret an unconverted legacy pause at the same source', async t => {
  const f = await ready(t)
  const prior = { ...mapping, display: { stage: 'phase' },
    occupancy: { acquire: [], retain: ['hold'], release: [], idle: ['blocked'], overlay: [] } }
  const nodes = [{ node: 'D01', phase: 'hold' }, { node: 'D02', phase: 'blocked' }]
  const { text } = await legacyBinding(f, 1, prior, nodes)
  f.text = text
  await assert.rejects(f.map({ action: 'preview', mapping: prior, expectedRevision: 1 }), { code: 'revision-conflict' })
  assert.equal(await f.units.get('delivery_workspace_' + sha('W').slice(0, 40))?.read(), undefined)
  assert.equal((await f.observe()).deliveryMap.progress.blocked, 2)
})

test('an agent cannot recover a detached revision or diagnostics via a denied rebind', async t => {
  const f = await controlFixture(t)
  await f.map({ ...bind, mapping: grouped })
  await f.map({ ...detach, batch: grouped.batch })
  f.text = journal.replace('Juice', 'sensitive')
  const command = { ...rebind, mapping: grouped }
  await assert.rejects(f.runtime.deliveryMap(caller('root'), 'root', command, signal()),
    { code: 'revision-conflict', message: 'delivery mapping changed; read mapped again' })
  assert.deepEqual((await f.map({ action: 'mapped' })).sources, [])
})

test('invalid user previews name the attempted rule and first bad coordinate only', async t => {
  const f = await ready(t)
  f.text = document(1, [claimed('private'), claimed('private')])
  await assert.rejects(f.map({ action: 'preview', mapping, expectedRevision: 0 }),
    { code: 'invalid-input', message: /^rule [0-9a-f]{12}: duplicate node at row 2$/ })
  assert.equal((await f.map({ action: 'mapped' })).configuration, 0)
})

test('a human preview after detach distinguishes regression and drift without revealing stored observations', async t => {
  const f = await controlFixture(t)
  await f.map({ ...bind, mapping: grouped })
  await f.map({ ...detach, batch: grouped.batch })
  await f.reopen()
  const store = f.units.get('delivery_workspace_' + sha('W').slice(0, 40))
  const before = await store.read()
  const preview = { action: 'preview', mapping: grouped, expectedRevision: 2 }
  for (const [text, problem] of [
    [journal.replace('Juice', 'sensitive'), 'content changed at same revision'],
    [journal.replace(/- published_in: 3[\s\S]*?(?=- published_in: 2)/, ''), 'revision regressed'],
  ]) {
    f.text = text
    await assert.rejects(f.map(preview), error => {
      assert.equal(error.code, 'revision-conflict')
      assert.match(error.message, new RegExp(`^rule [0-9a-f]{12}: ${problem}$`))
      return true
    })
    assert.deepEqual(await store.read(), before)
    assert.deepEqual((await f.map({ action: 'mapped' })).sources, [])
  }
})

test('refresh distinguishes same-revision drift, rollback and lost node without exposing contents', async t => {
  const f = await controlFixture(t)
  await f.map({ ...bind, mapping: grouped })
  f.text = journal.replace('Juice', 'sensitive')
  const changed = (await f.observe()).deliveryMap.sources[0]
  assert.match(changed.issue, /rule [0-9a-f]{12}: content changed at revision 3/)
  assert.doesNotMatch(changed.issue, /sensitive/)
  f.text = journal.replace(/- published_in: 3[\s\S]*?(?=- published_in: 2)/, '')
  assert.match((await f.observe()).deliveryMap.sources[0].issue, /revision regressed from 3 to 2/)
  f.text = journal.replace('node: serve', 'node: press').replace('events:', 'events:\n- published_in: 4\n  items:\n  - {id: last, seq: 6, node: press, kind: claimed}')
  assert.match((await f.observe()).deliveryMap.sources[0].issue, /missing prior node/)
})

test('revocation during mapped read cannot advance the prior source version', async t => {
  const f = await ready(t)
  await f.map()
  const read = f.ports.readDeliverySource
  let epoch = 1
  f.ports.deliveryModeEpoch = () => epoch
  f.ports.readDeliverySource = async () => {
    epoch++
    return { root: '/test', text: original.replace('revision: 1', 'revision: 2') }
  }
  await assert.rejects(f.map({ action: 'mapped' }))
  f.ports.readDeliverySource = read
  const view = await f.map({ action: 'mapped' })
  assert.deepEqual([view.sources[0].status, view.sources[0].revision], ['current', 1])
})

test('a cold legacy binding remains a barrier even when the first operation is detach without source access', async t => {
  const f = await ready(t)
  const { legacy, seed, text } = await legacyBinding(f, 7)
  f.text = ''
  assert.equal((await f.map(detach)).configuration, 2)
  await f.reopen()
  assert.deepEqual(await legacy.read(), seed)
  assert.equal((await f.map()).replayed, true)
  assert.equal((await f.observe()).deliveryMap, undefined)
  f.text = original
  await assert.rejects(f.map(bind, 'other'), { code: 'revision-conflict' })
  await assert.rejects(f.map(rebind), { code: 'revision-conflict' })
  f.text = text
  assert.equal((await f.map(rebind)).appliedRevision, 3)
})

test('an unreadable legacy source preserves the last known version for the next authorized owner', async t => {
  const f = await ready(t)
  const { text } = await legacyBinding(f, 8)
  f.text = ''
  assert.equal((await f.observe()).deliveryMap.sources[0].status, 'unavailable')
  f.text = original
  await assert.rejects(f.map(bind, 'other'), { code: 'revision-conflict' })
  assert.equal((await f.observe()).deliveryMap.sources[0].status, 'stale')
  f.text = text
  assert.equal((await f.observe()).deliveryMap.used, 2)
  assert.equal((await f.map()).replayed, true)
})

test('losing a workspace CAS cannot publish a binding or an older read over another owner', async t => {
  const f = await ready(t)
  const { instance } = await f.observe()
  const peer = { ...instance, instrumentInstanceId: 'separate', ownerSessionId: 'other' }
  const allow = async () => {}
  const open = (owner, read) => openDeliveryMap(owner, f.ports.openUnitStorage, read, signal())
  const at = revision => ({ root: '/test', text: document(revision, ['D01', 'D02'].map(claimed)) })
  const winner = await open(peer, async () => at(5))
  const lose = await open(instance, async () => {
    await winner.apply(bind, allow)
    return at(4)
  })
  await assert.rejects(lose.apply(bind, allow), { code: 'revision-conflict' })
  const check = await open(instance, async () => at(4))
  assert.equal(check.configuration, 0)
  assert.equal(await check.view(null), undefined)
  await assert.rejects(check.apply(bind, allow), { code: 'revision-conflict' })
  const current = await open(instance, async () => at(5))
  await current.apply(bind, allow)
  const advance = await open(peer, async () => at(6))
  const stale = await open(instance, async () => {
    assert.equal((await advance.view(null)).sources[0].revision, 6)
    return at(5)
  })
  await assert.rejects(stale.view(null), { code: 'revision-conflict' })
  const fresh = await open(instance, async () => at(5))
  assert.equal((await fresh.view(null)).used, null)
})

test('revocation while binding cannot advance a source mark; replay and detach also require access', async t => {
  const f = await ready(t)
  const { instance } = await f.observe()
  let authorized = true
  const authorize = async () => { if (!authorized) throw new Error('revoked') }
  const denied = await openDeliveryMap(instance, f.ports.openUnitStorage, async () => {
    authorized = false
    return { root: '/test', text: original.replace('revision: 1', 'revision: 9') }
  }, signal())
  await assert.rejects(denied.apply(bind, authorize), /revoked/)
  assert.equal((await f.map()).configuration, 1)
  const bound = await openDeliveryMap(instance, f.ports.openUnitStorage, f.ports.readDeliverySource, signal())
  await assert.rejects(bound.apply(bind, authorize), /revoked/)
  await assert.rejects(bound.apply(detach, authorize), /revoked/)
  assert.equal((await f.observe()).deliveryMap.used, 0)
})

test('source barriers are scoped by workspace and section but cannot be reset by replacing the root', async t => {
  const f = await ready(t)
  const { instance } = await f.observe()
  f.text = original.replace('revision: 1', 'revision: 9')
  await f.map()
  await f.map(detach)
  f.ports.readDeliverySource = async () => ({ root: '/moved', text: original.replace('revision: 1', 'revision: 10') })
  await assert.rejects(f.map(rebind), { code: 'revision-conflict' })
  const separate = await openDeliveryMap({ ...instance, controlWorkspaceId: 'another' }, f.ports.openUnitStorage,
    async () => ({ root: '/moved', text: original }), signal())
  assert.equal((await separate.apply(bind, async () => {})).configuration, 1)
  f.ports.readDeliverySource = async () => ({ root: '/test', text: original.replace('## delivery', '## separate') })
  assert.equal((await f.map({ ...rebind, mapping: { ...mapping, section: 'separate' } })).configuration, 3)
})

test('new nodes appear once without rebinding and remain protected against removal across restarts', async t => {
  const f = await ready(t)
  await f.map()
  f.text = document(2, ['D01', 'D02', 'D03'].map(claimed))
  const { deliveryMap } = await f.observe()
  assert.equal(deliveryMap.configuration, 1)
  assert.equal(deliveryMap.used, 3)
  assert.deepEqual(deliveryMap.rows.map(r => r.localTicketId), ['legacy', 'B07/D02', 'B07/D03'])
  await f.reopen()
  f.text = document(3, ['D01', 'D02'].map(claimed))
  assert.equal((await f.map({ action: 'mapped' })).sources[0].status, 'stale')
  assert.equal((await f.observe()).deliveryMap.used, null)
  await assert.rejects(f.map({ ...bind, expectedRevision: 1, operationId: 'drop' }), { code: 'revision-conflict' })
  f.text = document(4, ['D03', 'D02', 'D01'].map(claimed))
  assert.equal((await f.observe()).deliveryMap.used, 3)
})

test('a source replaced during the next read cannot contribute rows, totals or a watermark', async t => {
  const f = await ready(t)
  await f.map()
  const other = { ...mapping, batch: 'B08', source: 'B08/delivery.md', handles: {} }
  const idle = { node: 'D04', events: [{ kind: 'unassigned' }] }
  let second = document(1, [idle], 'B08')
  let change = false
  f.ports.readDeliverySource = async (_, source) => {
    if (source === mapping.source) return { root: '/test', text: f.text }
    if (change) {
      // A loses its claims before B acquires one. No instant held all four.
      change = false
      f.text = document(2, ['D01', 'D02'].map(node => ({ node, events: [{ kind: 'return_verified' }] })))
      second = document(2, [claimed('D04')], 'B08')
    }
    return { root: '/test', text: second }
  }
  await f.map({ ...bind, operationId: 'other', mapping: other, expectedRevision: 1 })
  f.text = document(2, ['D01', 'D02', 'D03'].map(claimed))
  change = true
  const torn = (await f.observe()).deliveryMap
  assert.equal(torn.used, null)
  assert.equal(torn.progress, null)
  assert.deepEqual(torn.sources.map(s => s.status), ['unavailable', 'current'])
  assert.deepEqual(torn.rows.map(r => r.node), ['D04'])
  await f.reopen()
  const stable = (await f.observe()).deliveryMap
  assert.equal(stable.used, 1)
  assert.deepEqual(stable.progress, { completed: 2, inProgress: 1, blocked: 0 })
  assert.deepEqual(stable.rows.map(r => r.node), ['D01', 'D02', 'D04'])
})

test('multi-source validation checks even the last root, full text and continued access', async t => {
  const f = await ready(t)
  await f.map()
  const other = { ...mapping, batch: 'B08', source: 'B08/delivery.md', handles: {} }
  const text = document(1, [claimed('D04')], 'B08')
  const stable = { root: '/test', text }
  f.ports.readDeliverySource = async () => stable
  await f.map({ ...bind, operationId: 'other', mapping: other, expectedRevision: 1 })
  for (const replacement of [{ root: '/moved', text }, { ...stable, text: '# changed\n' + text }, null]) {
    let first = true
    f.ports.readDeliverySource = async (_, source) => {
      if (source === mapping.source) return { root: '/test', text: original }
      if (first) { first = false; return stable }
      if (!replacement) throw new Error('permission withdrawn')
      return replacement
    }
    const { deliveryMap } = await f.observe()
    assert.equal(deliveryMap.used, null)
    assert.deepEqual(deliveryMap.sources.map(s => s.status), ['current', 'unavailable'])
    assert.deepEqual(deliveryMap.rows.map(r => r.node), ['D01', 'D02'])
  }
})

test('a new handle colliding with another binding invalidates the cut without committing either identity', async t => {
  const f = await ready(t)
  await f.map()
  const other = { ...mapping, batch: 'B08', source: 'B08/delivery.md', handles: { D04: 'B07/D03' } }
  f.ports.readDeliverySource = async (_, source) => ({ root: '/test', text: source === mapping.source ? f.text :
    document(1, [claimed('D04')], 'B08') })
  await f.map({ ...bind, operationId: 'other', mapping: other, expectedRevision: 1 })
  f.text = document(2, ['D01', 'D02', 'D03'].map(claimed))
  const { deliveryMap } = await f.observe()
  assert.equal(deliveryMap.used, null)
  assert.equal(deliveryMap.progress, null)
  assert.ok(deliveryMap.sources.every(s => s.status === 'stale'))
  assert.deepEqual(deliveryMap.rows, [])
  f.text = document(3, ['D01', 'D02', 'D05'].map(claimed))
  assert.equal((await f.observe()).deliveryMap.used, 4)
})

for (const explicit of [false, true]) test(`new ${explicit ? 'explicit' : 'implicit'} pauses require references without advancing the watermark`, async t => {
  const f = await ready(t)
  const config = explicit ? { ...mapping, pause: { start: ['hold'], end: ['lifted'] } } : mapping
  const source = (...events) => document(2, [{ node: 'D01', events: [{ kind: 'claimed' }, ...events] }])
  f.text = document(1, [claimed('D01')])
  await f.map({ ...bind, mapping: config })
  for (const invalid of [[{ kind: 'hold' }, { kind: 'lifted' }], [{ kind: 'hold' }],
    [{ kind: 'hold', ref: 'a' }, { kind: 'lifted' }]]) {
    f.text = source(...invalid)
    const { deliveryMap } = await f.observe()
    assert.equal(deliveryMap.sources[0].status, 'unavailable')
    assert.equal(deliveryMap.used, null)
    assert.deepEqual(deliveryMap.rows, [])
  }
  f.text = source({ kind: 'hold', ref: 'a' }, { kind: 'lifted', event_ref: 'a' })
  const { deliveryMap } = await f.observe()
  assert.equal(deliveryMap.sources[0].status, 'current')
  assert.equal(deliveryMap.used, 1)
  assert.equal(deliveryMap.progress.inProgress, 1)
})

test('only the authorized legacy binding can resume an anonymous pause', async t => {
  const f = await ready(t)
  const nodes = [{ node: 'D01', events: [{ kind: 'claimed' }, { kind: 'hold' }] }, claimed('D02')]
  const { text } = await legacyBinding(f, 1, mapping, nodes)
  f.text = text
  assert.equal((await f.observe()).deliveryMap.progress.blocked, 1)
  nodes[0].events.push({ kind: 'lifted' })
  f.text = document(2, nodes)
  assert.equal((await f.observe()).deliveryMap.progress.inProgress, 2)
  await assert.rejects(f.map(bind, 'other'), { code: 'invalid-input' })
})

test('every active pause remains identifiable with duplicate or absent reasons', async t => {
  const f = await ready(t)
  const events = [{ kind: 'claimed' }, { kind: 'hold', ref: 'A', reason: 'Waiting' },
    { kind: 'hold', ref: 'B', reason: 'Waiting' }, { kind: 'hold', ref: 'C' }]
  const update = revision => { f.text = document(revision, [{ node: 'D01', events }]) }
  update(1)
  await f.map()
  assert.equal((await f.observe()).deliveryMap.rows[0].reason, '[A] Waiting · [B] Waiting · [C] —')
  events.push({ kind: 'lifted', event_ref: 'A' })
  update(2)
  assert.equal((await f.observe()).deliveryMap.rows[0].reason, '[B] Waiting · [C] —')
  events.push({ kind: 'lifted', event_ref: 'B' })
  update(3)
  assert.equal((await f.observe()).deliveryMap.rows[0].reason, '[C] —')
  events.push({ kind: 'lifted', event_ref: 'C' })
  update(4)
  assert.equal((await f.observe()).deliveryMap.rows[0].reason, null)
})

test('claimed and unclaimed nodes use no T while paused; only the final lift resumes claimed work', async t => {
  const f = await ready(t)
  const events = [
    { kind: 'claimed' }, { kind: 'hold', ref: 'a', reason: 'first' }, { kind: 'hold', ref: 'b', reason: 'second' },
  ]
  const update = revision => { f.text = document(revision, [{ node: 'D01', events },
    { node: 'D02', events: [{ kind: 'unassigned' }, { kind: 'hold', ref: 'c', reason: 'waiting' }] }]) }
  update(1)
  await f.map()
  const both = (await f.observe()).deliveryMap
  assert.equal(both.used, 0)
  assert.deepEqual(both.progress, { completed: 0, inProgress: 0, blocked: 2 })
  assert.equal(both.rows[0].reason, '[a] first · [b] second')
  events.push({ kind: 'lifted', event_ref: 'a' }, { kind: 'transferred', owner: 'eve' })
  update(2)
  const partial = (await f.observe()).deliveryMap
  assert.equal(partial.used, 0)
  assert.deepEqual(partial.rows.map(r => [r.status, r.reason]), [['blocked', '[b] second'], ['blocked', '[c] waiting']])
  assert.ok(partial.rows.every(row => !('held' in row)))
  // The blocker is resolved, but the workflow keeps the last pause until resume is approved.
  events.push({ kind: 'superseded', reason: 'Awaiting resume approval' })
  update(3)
  await f.reopen()
  const waiting = (await f.observe()).deliveryMap
  assert.equal(waiting.used, 0)
  assert.equal(waiting.rows[0].status, 'blocked')
  events.push({ kind: 'lifted', event_ref: 'b' })
  update(4)
  const lifted = (await f.observe()).deliveryMap
  assert.equal(lifted.used, 1)
  assert.equal(lifted.rows[0].reason, null)
  assert.deepEqual(lifted.progress, { completed: 0, inProgress: 1, blocked: 1 })
  events.push({ kind: 'return_verified' })
  update(5)
  assert.equal((await f.observe()).deliveryMap.used, 0)
})

test('custom pause and resume fields survive replay and reject ambiguous or dangling references', async t => {
  const f = await ready(t)
  const custom = { ...mapping, display: { stage: 'log[].step', reason: 'log[].why' },
    occupancy: { acquire: ['work'], overlay: ['stop', 'go', 'hold'] },
    pause: { start: ['stop'], end: ['go'], ref: 'key', target: 'link' } }
  const log = [{ step: 'work' }, { step: 'stop', key: 'A', why: 'wait' }, { step: 'stop', key: 'B', why: 'still waiting' },
    { step: 'go', link: 'A' }]
  const update = (...extra) => { f.text = document(1 + extra.length, [{ node: 'D01', log: [...log, ...extra] }]) }
  update()
  const request = { ...bind, mapping: custom }
  await f.map(request)
  await f.reopen()
  assert.equal((await f.map(request)).replayed, true)
  assert.equal((await f.observe()).deliveryMap.rows[0].reason, '[B] still waiting')
  for (const bad of [{ step: 'go', link: 'A' }, { step: 'go', link: 'unknown' }, { step: 'go' },
    { step: 'stop', key: 'A' }, { step: 'stop' }]) {
    update(bad)
    assert.equal((await f.observe()).deliveryMap.progress, null)
  }
  update({ step: 'go', link: 'B' }, { step: 'hold' })
  assert.equal((await f.observe()).deliveryMap.rows[0].status, 'inProgress', 'only declared terms are pauses')
})

test('pre-upgrade single-field pauses retain their historical meaning after migration and refresh', async t => {
  const f = await ready(t)
  const prior = { ...mapping, display: { stage: 'phase' },
    occupancy: { acquire: [], retain: ['hold'], release: [], idle: ['blocked'], overlay: [] } }
  const nodes = [{ node: 'D01', phase: 'hold' }, { node: 'D02', phase: 'blocked' }]
  const { legacy, seed, text } = await legacyBinding(f, 1, prior, nodes)
  f.text = text
  assert.deepEqual((await f.observe()).deliveryMap.rows.map(r => r.status), ['blocked', 'blocked'])
  f.text = document(2, nodes)
  assert.equal((await f.observe()).deliveryMap.progress.blocked, 2)
  await f.reopen()
  assert.equal((await f.map({ ...bind, mapping: prior })).replayed, true)
  const { deliveryMap } = await f.observe()
  assert.deepEqual(deliveryMap.rows.map(r => r.status), ['blocked', 'blocked'])
  assert.equal(deliveryMap.used, 0)
  assert.deepEqual(await legacy.read(), seed)
})

test('unconfigured pause names in base classes are ordinary values for new mappings', async t => {
  const f = await ready(t)
  const phases = { ...mapping, display: { stage: 'phase' }, occupancy: { retain: ['hold'], idle: ['blocked'] } }
  f.text = document(1, [{ node: 'D01', phase: 'hold' }, { node: 'D02', phase: 'blocked' }])
  await f.map({ ...bind, mapping: phases })
  await f.reopen()
  const { deliveryMap } = await f.observe()
  assert.deepEqual(deliveryMap.rows.map(r => r.status), ['inProgress', 'idle'])
  assert.equal(deliveryMap.used, 1)
})

test('single-field paused nodes are blocked even when retained, not active or completed', async t => {
  const f = await ready(t)
  const phases = { ...mapping, display: { stage: 'phase' },
    pause: { start: ['hold'], end: [] },
    occupancy: { retain: ['hold', 'editing'], release: ['published'], idle: ['queued'] } }
  f.text = ['## delivery', '```json', JSON.stringify({ batch: 'B07', revision: 1,
    nodes: [{ node: 'D01', phase: 'hold' }, { node: 'D02', phase: 'editing' },
      { node: 'D03', phase: 'published' }, { node: 'D04', phase: 'queued' }] }), '```'].join('\n')
  await f.map({ ...bind, mapping: phases })
  const { deliveryMap } = await f.observe()
  assert.equal(deliveryMap.used, 1)
  assert.deepEqual(deliveryMap.progress, { completed: 1, inProgress: 1, blocked: 1 })
  assert.deepEqual(deliveryMap.rows.map(r => r.status), ['blocked', 'inProgress', 'completed', 'idle'])
  const page = await f.map({ action: 'mapped' })
  assert.deepEqual(Object.keys(page).sort(), ['configuration', 'next', 'sources', 'version'])
  assert.deepEqual(Object.keys(page.sources[0]).sort(), ['batch', 'readAt', 'revision', 'source', 'status'])
})

test('owner binds a batch once; task rows and T read the same fresh revision without reserving host tickets', async t => {
  const f = await ready(t)
  const saved = await f.map()
  assert.equal(saved.appliedRevision, 1)
  const view = await f.observe()
  assert.equal(view.deliveryMap.used, 0)
  assert.deepEqual(view.deliveryMap.rows.map(r => [r.node, r.localTicketId, r.stage, r.owner, r.reason, r.status]), [
    ['D01', 'legacy', 'hold', 'bob', '[D01:6] Pending decision', 'blocked'],
    ['D02', 'B07/D02', 'unassigned', null, null, 'idle'],
  ])
  f.text = original.replace('revision: 1', 'revision: 2').replace('"ref":"D01:6"}', '"ref":"D01:6"},{"kind":"superseded","ref":"D01:7"}')
  const paused = (await f.observe()).deliveryMap
  assert.equal(paused.rows[0].stage, 'superseded')
  assert.equal(paused.rows[0].status, 'blocked', 'the last event alone does not determine the group')
  assert.equal(paused.rows[0].reason, '[D01:6] Pending decision')
  f.text = original.replace('revision: 1', 'revision: 3').replace('hold', 'accepted')
  assert.equal((await f.observe()).deliveryMap.used, 1)
  assert.equal((await f.observe()).deliveryMap.rows[0].status, 'inProgress')
  f.text = original.replace('revision: 1', 'revision: 4').replace('hold', 'return_verified')
  assert.equal((await f.observe()).deliveryMap.used, 0)
  await f.reopen()
  const page = await f.map({ action: 'mapped' })
  assert.equal(page.sources[0].revision, 4)
  assert.equal(page.sources[0].status, 'current')
  assert.equal((await f.observe()).deliveryMap.rows[0].status, 'completed')
})

test('owner tool and user Remote share one delivery binding, receipts and source health', async t => {
  const f = await mappingFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await f.openMapping()
  f.mounted.ports.readDeliverySource = async () => ({ root: '/fixture', text: original })
  const run = (request, id) => f.documentMapping({ kind: 'delivery', ...request }, id)
  const agent = async request => {
    const result = await f.execute('workflows_mapping', { request })
    assert.notEqual(result.isError, true, result.error?.message)
    assert.deepEqual(JSON.parse(result.content[0].text), result.value)
    return result.value
  }
  const first = await agent({ action: 'mapped' })
  assert.equal(first.configuration, 0)
  assert.deepEqual(first.sources, [])
  const saved = await agent(bind)
  assert.equal(saved.kind, 'receipt')
  assert.equal(saved.appliedRevision, 1)
  assert.equal(saved.replayed, false)
  const current = await agent({ action: 'mapped' })
  assert.equal(current.configuration, 1)
  assert.equal(current.sources[0].status, 'current')
  assert.deepEqual(current.sources[0].mapping.display, mapping.display)
  assert.doesNotMatch(JSON.stringify(current), /handoff1|bob|Pending decision|"(used|capacity|progress)"/)
  assert.equal((await run(bind)).replayed, true)
  await assert.rejects(run({ ...bind, action: 'unmap' }))
  const page = await run({ action: 'mapped' })
  assert.equal(page.sources[0].status, 'current')
  assert.equal(page.configuration, 1)
  assert.doesNotMatch(JSON.stringify(page), /handoff1|bob|D01|Pending decision|"(used|capacity|rows|total|stage|held|progress|available)"/)
  for (const action of ['reserve', 'release', 'reacquire', 'sync']) await assert.rejects(run({ action }))
  await assert.rejects(run({ action: 'mapped' }, f.child.id), { code: 'access-denied' })
  const removed = await run({ action: 'unmap', operationId: 'stop', batch: 'B07', expectedRevision: 1 })
  assert.equal(removed.appliedRevision, 2)
  assert.deepEqual((await run({ action: 'mapped' })).sources, [])
  assert.equal((await run(bind)).replayed, true)
  assert.deepEqual((await run({ action: 'mapped' })).sources, [])
})

test('a local .agents worktree file feeds the same compact and detailed T; moved, stale and missing data are unknown', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires the real SDK filesystem',
}, async t => {
  const { createRequire } = await import('node:module')
  const { pathToFileURL } = await import('node:url')
  const { mkdtemp, mkdir, readFile, writeFile, symlink, rm } = await import('node:fs/promises')
  const { dirname, join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const load = createRequire(join(process.env.DSH_CONTROLS_HOST_ROOT, 'package.json'))
  const { default: LocalFs } = await import(pathToFileURL(load.resolve('@deepseek-ai/dsh-fs-local')).href)
  const root = await mkdtemp(join(tmpdir(), 'delivery-map-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = '.agents/worktrees/integration/docs/' + mapping.source
  const file = join(root, source)
  await mkdir(dirname(file), { recursive: true })
  const events = [{ kind: 'claimed' }, { kind: 'hold', ref: 'D01:6' }]
  const nodes = [{ node: 'D01', events }, { node: 'D02', events: [{ kind: 'unassigned' }] }]
  const paused = document(1, nodes)
  await writeFile(file, paused)
  const f = await mappingFixture(t, { workspacePath: root, async configureBeforeMount({ ctx }) {
    await ctx.plugin(LocalFs, { cwd: root, diffBasisMaxBytes: 10485760 })
    ctx.provide('sandboxPolicy', { resolve: () => ({ mode: 'workspace-write', workspaceRoot: root }) })
  } })
  await f.saveEnabledFixturePolicy(policy(undefined, { display: { inputSummary: true } }))
  await f.openMapping()
  const run = request => f.documentMapping({ kind: 'delivery', ...request })
  const full = () => f.runtime.readObservedSession(operator, 'root', signal())
  const compact = () => f.runtime.readInputProgress(operator, 'root', signal())
  const result = await run({ ...bind, mapping: { ...mapping, source } })
  assert.equal(result.appliedRevision, 1)
  assert.equal((await full()).deliveryMap.used, 0)
  assert.equal((await full()).deliveryMap.sources[0].source, source)
  assert.deepEqual((await compact()).deliveryMap, { used: 0, capacity: 2, total: 2,
    sources: [{ batch: 'B07', source }], progress: { completed: 0, inProgress: 0, blocked: 1 } })
  assert.equal(await readFile(file, 'utf8'), paused)
  events.push({ kind: 'lifted', event_ref: 'D01:6' })
  await writeFile(file, document(2, nodes))
  assert.equal((await compact()).deliveryMap.used, 1)
  assert.equal((await full()).deliveryMap.used, 1)
  events.push({ kind: 'return_verified' })
  await writeFile(file, document(3, nodes))
  assert.equal((await compact()).deliveryMap.used, 0)
  assert.deepEqual((await compact()).deliveryMap.progress, { completed: 1, inProgress: 0, blocked: 0 })
  await writeFile(file, paused)
  assert.equal((await full()).deliveryMap.sources[0].status, 'stale')
  assert.equal((await compact()).deliveryMap.used, null)
  assert.equal((await compact()).deliveryMap.progress, null)
  await rm(file)
  assert.equal((await full()).deliveryMap.sources[0].status, 'unavailable')
  await writeFile(join(root, 'other.md'), document(4, nodes))
  await symlink(join(root, 'other.md'), file)
  assert.equal((await full()).deliveryMap.used, null)

  await run(detach)
  const yaml = join(root, control.source)
  await mkdir(dirname(yaml), { recursive: true })
  await writeFile(yaml, journal)
  const bound = await f.execute('workflows_mapping', { request: { ...bind, operationId: 'journal', expectedRevision: 2, mapping: control } })
  assert.notEqual(bound.isError, true, bound.error?.message)
  const config = (await f.execute('workflows_mapping', { request: { action: 'mapped' } })).value
  assert.equal(config.sources[0].mapping.mode, 'control')
  assert.equal(config.sources[0].revision, 3)
  assert.doesNotMatch(JSON.stringify(config), /Juice|"progress"|"used"/)
  assert.equal((await run({ action: 'mapped' })).configuration, 3)
  const summary = (await compact()).deliveryMap
  assert.deepEqual([summary.mode, summary.used, summary.total, summary.progress], ['control', null, null, null])
  assert.equal(summary.sources[0].status, 'current')
  assert.ok(summary.sources[0].readAt > 0)
  assert.equal((await full()).deliveryMap.rows[0].stage, 'received')
  assert.equal(await readFile(yaml, 'utf8'), journal)
  await rm(yaml)
  assert.deepEqual((await compact()).deliveryMap.sources, [{ batch: control.batch, source: control.source, status: 'unavailable', readAt: null }])
  assert.deepEqual((await full()).deliveryMap.rows, [])
})

test('no explicit sync or reacquisition can override a returned node', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  let text = original.replace('hold', 'claimed')
  f.mounted.ports.readDeliverySource = async () => ({ root: '/fixture', text })
  const map = request => f.runtime.deliveryMap(operator, 'root', request, signal())
  const observe = () => f.runtime.readObservedSession(operator, 'root', signal())
  await map(bind)
  const command = { action: 'sync', operationId: 'start', expectedRevision: 1, batch: 'B07', node: 'D01', revision: 1 }
  await assert.rejects(map(command), { code: 'invalid-input' })
  assert.equal(f.runtime.applyTicketWindow, undefined)
  const before = await observe()
  const write = await f.execute('workflows_record', { request: { action: 'apply', command: {
    action: 'set-task-progress', operationId: 'progress', expectedRevision: before.records.businessRevision,
    workflowId: 'flow', localTicketId: 'legacy', value: { status: 'delivered' },
  } } })
  assert.equal(write.isError, true)
  assert.equal(write.error.info.code, 'UNKNOWN_TOOL')
  assert.equal((await observe()).records.businessRevision, before.records.businessRevision)
  assert.equal((await observe()).deliveryMap.used, 1)
  text = original.replace('revision: 1', 'revision: 2').replace('hold', 'return_verified')
  await assert.rejects(map({ ...command, revision: 2, generation: 1 }), { code: 'invalid-input' })
  assert.equal((await observe()).deliveryMap.used, 0)
  await assert.rejects(map({ ...command, action: 'reacquire', generation: 1 }), { code: 'invalid-input' })
  assert.equal((await observe()).deliveryMap.used, 0)
})

test('named Markdown sources retain the unique section and fenced block contract', async t => {
  const f = await ready(t), source = '.agents/worktrees/name/交付进展.md'
  f.ports.readDeliverySource = async () => ({ root: '/test', text: f.text })
  await f.map({ ...bind, mapping: { ...mapping, source } })
  assert.equal((await f.observe()).deliveryMap.rows[0].stage, 'hold')
  f.text = original + '\n' + original
  assert.equal((await f.observe()).deliveryMap.sources[0].status, 'unavailable')
})

for (const suffix of ['yaml', 'yml']) test(`bare .${suffix} binds one whole document and protects its revision`, async t => {
  const f = await ready(t), source = 'plans/进度.' + suffix
  const { section, ...fields } = mapping
  f.ports.readDeliverySource = async () => ({ root: '/test', text: f.text })
  const body = original.split('\n').slice(2, -1).join('\n')
  f.text = body
  const request = { ...bind, mapping: { ...fields, source } }
  await f.map(request)
  assert.equal((await f.observe()).deliveryMap.rows[0].owner, 'bob')
  assert.equal((await f.map({ ...bind, mapping: { ...fields, source, section: 'root' } })).replayed, true)
  await assert.rejects(f.map({ ...bind, mapping: { ...fields, source, section } }), { code: 'invalid-input' })
  for (const invalid of [original, body + '\n---\n{}', body + '\nbatch: B07', body + '\n#' + 'x'.repeat(1024 * 1024),
    body.replace('revision: 1', 'revision: 0'), body.replace('batch:', 'key:'), body + '\nextra: &a 1\ncopy: *a']) {
    f.text = invalid
    assert.equal((await f.observe()).deliveryMap.sources[0].status, 'unavailable')
  }
  f.text = body + '\n# different bytes'
  assert.equal((await f.observe()).deliveryMap.sources[0].status, 'stale')
})

const control = { mode: 'control', workflowId: 'flow', batch: 'orchard', source: 'plans/delivery.yaml' }
// delivery-reference/1: descending publications; sequence increases within each publication.
const journal = [
  'schema: delivery-reference/1', 'source: P', 'role: P', 'actor: Pear', 'plan: orchard', 'events:',
  '- published_in: 3', '  items:',
  '  - {seq: 4, id: P:4, kind: display, node: press, label: Juice}',
  '  - {seq: 5, id: P:5, kind: claimed, node: serve, scan: M:2}',
  '- published_in: 2', '  items:',
  '  - {seq: 2, id: P:2, kind: dispatched, node: press, ref: sent}',
  '  - {seq: 3, id: P:3, kind: received, node: press, ref: taken}',
  '- published_in: 1', '  items:',
  '  - {seq: 1, id: P:1, kind: claimed, node: press, scan: M:1}',
].join('\n')

async function controlFixture(t) {
  const f = await ready(t)
  f.text = journal
  f.ports.readDeliverySource = async (_, path) => ({ root: '/test', text: path === control.source ? f.text : original })
  return f
}

const journalFields = {"batch":"plan","groups":"events","items":"items","publication":"published_in","sequence":"seq","node":"node","stage":"kind","id":"id","target":"for","title":"label","owner":"owner","reason":"reason","states":{"idle":["unassigned"],"inProgress":["claimed","adopted","dispatched","received","submitted","integrated","rejected","accepted"],"completed":["return_verified"],"hold":["hold"],"lift":["lifted"],"label":["display"],"ignore":["amend","permit_correction","review_route"],"transfer":["transferred"]}}
const grouped = { workflowId: 'flow', batch: 'orchard', source: control.source, projection: journalFields }

test('one source projects known holds and unclassified titles without assuming capacity or a task grant', async t => {
  const f = await controlFixture(t)
  await f.save(policy(undefined, { display: { inputSummary: true } }))
  f.text = journal.replace('kind: claimed, node: serve', 'kind: display, label: Pending, node: serve')
  await f.map({ ...bind, mapping: grouped })
  await f.reopen()
  const { instance, deliveryMap: view } = await f.observe()
  assert.deepEqual(view.partial, { total: 2, inProgress: 1, unknown: 1, blocked: 0, completed: 0, idle: 0 })
  assert.equal(view.used, null)
  assert.equal(view.progress, null)
  const compact = await f.runtime.readInputProgress(operator, 'root', signal())
  assert.deepEqual(compact.deliveryMap.partial, view.partial)
  const config = await f.map({ action: 'mapped' })
  assert.equal(config.sources[0].status, 'current')
  assert.doesNotMatch(JSON.stringify(config), /partial|Pending|Juice|blocked|unknown|progress/)
  const maps = await openDeliveryMap(instance, f.ports.openUnitStorage.bind(f.ports), f.ports.readDeliverySource, signal())
  assert.equal(maps.includes('flow', 'orchard/press'), false)
  assert.equal((await maps.taskSources()).lookup('flow', 'orchard/serve'), undefined)
  f.text = journal.replace('kind: claimed, node: serve', 'kind: hold, reason: Wait, node: serve')
  const stale = (await f.observe()).deliveryMap
  assert.equal(stale.sources[0].status, 'stale')
  assert.equal(stale.partial, undefined)
})

test('upgrading a dispatch reference requires an explicit same-cut handoff and retains its watermark', async t => {
  const f = await controlFixture(t)
  await f.map({ ...bind, mapping: control })
  const request = { ...bind, operationId: 'upgrade', expectedRevision: 1, mapping: grouped }
  await assert.rejects(f.map(request), { code: 'revision-conflict' })
  const transfer = { ...request, upgrade: { source: control.source, revision: 3 } }
  await assert.rejects(f.map({ action: 'preview', mapping: grouped, expectedRevision: 1,
    upgrade: { source: control.source, revision: 2 } }), { code: 'revision-conflict' })
  await assert.rejects(f.map(transfer), { code: 'revision-conflict' })
  const check = await f.map({ action: 'preview', mapping: grouped, upgrade: transfer.upgrade, expectedRevision: 1 })
  transfer.previewPin = check.pin
  assert.equal((await f.map(transfer)).appliedRevision, 2)
  await f.reopen()
  assert.equal((await f.map(transfer)).replayed, true)
  const proof = (await f.units.get('delivery_workspace_' + sha('W').slice(0, 40)).read()).sessions[0].receipts.at(-1).conversion
  assert.equal(proof.revision, 3)
  assert.equal(proof.content, sha(journal))
  assert.notEqual(proof.before, proof.after)
  assert.match(proof.before, /^[a-f0-9]{64}$/)
  assert.match(proof.after, /^[a-f0-9]{64}$/)
  assert.equal((await f.observe()).deliveryMap.used, 2)
  f.text = journal.replace('Juice', 'changed')
  assert.equal((await f.observe()).deliveryMap.sources[0].status, 'stale')
  f.text = journal
  await assert.rejects(f.map({ ...request, operationId: 'downgrade', expectedRevision: 2, mapping: control }), { code: 'revision-conflict' })
})

test('an upgrade never reinterprets another session’s active dispatch binding', async t => {
  const f = await controlFixture(t)
  await f.map({ ...bind, mapping: control })
  const upgrade = { source: control.source, revision: 3 }
  const preview = { action: 'preview', mapping: grouped, upgrade, expectedRevision: 1 }
  const { pin } = await f.map(preview)
  await f.map({ ...bind, mapping: control }, 'other')
  await assert.rejects(f.map(preview), { code: 'revision-conflict' })
  await assert.rejects(f.map({ ...bind, operationId: 'convert', expectedRevision: 1, mapping: grouped,
    upgrade, previewPin: pin }), { code: 'revision-conflict' })
  assert.equal((await f.observe()).deliveryMap.mode, 'control')
  assert.equal((await f.map({ action: 'mapped' }, 'other')).configuration, 1)
})

test('the mapping guide can verify conversion metadata, not dashboard counts or node text', async t => {
  const f = await mappingFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await f.openMapping()
  f.mounted.ports.readDeliverySource = async () => ({ root: '/fixture', text: journal })
  const call = request => f.execute('workflows_mapping', { request })
  assert.equal((await call({ ...bind, mapping: control })).isError, false)
  const upgrade = { source: control.source, revision: 3 }
  const review = await call({ action: 'preview', expectedRevision: 1, mapping: grouped, upgrade })
  assert.equal(review.isError, false, review.error?.message)
  assert.match(review.value.pin, /^[a-f0-9]{64}$/)
  assert.doesNotMatch(JSON.stringify(review.value), /counts|total|blocked|partial|press|Juice/)
  const action = { ...bind, operationId: 'converted', expectedRevision: 1, mapping: grouped, upgrade }
  assert.equal((await call(action)).isError, true)
  assert.equal((await call({ ...action, previewPin: review.value.pin })).isError, false)
})

test('operator preview is read-only, never gives identities to an agent and pins the exact observation', async t => {
  const f = await controlFixture(t)
  const preview = { action: 'preview', mapping: grouped, expectedRevision: 0 }
  const result = await f.map(preview)
  assert.match(result.pin, /^[0-9a-f]{64}$/)
  assert.match(result.ruleVersion, /^[0-9a-f]{64}$/)
  assert.deepEqual(result.counts, { total: 2, unknown: 0, idle: 0, inProgress: 2, completed: 0, blocked: 0 })
  assert.doesNotMatch(JSON.stringify(result), /Juice|serve|press"/)
  assert.equal((await f.map({ action: 'mapped' })).configuration, 0)
  await assert.rejects(f.runtime.deliveryMap(caller('root'), 'root', preview, signal()))
  const action = { ...bind, mapping: grouped, previewPin: result.pin }
  f.text = journal.replace('Juice', 'Edited')
  await assert.rejects(f.map(action), { code: 'revision-conflict' })
  f.text = journal
  assert.equal((await f.map(action)).configuration, 1)
  assert.equal((await f.map(action)).replayed, true)
})

test('a failed refresh reports a bounded diagnosis but no business text or guessed totals', async t => {
  const f = await controlFixture(t)
  await f.map({ ...bind, mapping: grouped })
  f.text = journal.replace('kind: claimed', 'kind: do-not-expose')
  const view = (await f.observe()).deliveryMap
  assert.match(view.sources[0].issue, /unknown projection event at sequence 5/)
  for (const [changed, issue] of [
    [journal.replace('events:', 'events:\n- published_in: 4\n  items: []'), /empty publication 4/],
    [journal.replace('plan: orchard', 'plan: private-name'), /delivery batch mismatch/],
    [journal.replace('events:', 'lost:'), /invalid publication list/],
    [journal.replace('kind: claimed, node: serve', 'kind: lifted, node: serve'), /invalid pause target at sequence 5/],
    [journal.replace('id: P:4', 'missing: P:4'), /invalid event reference at sequence 4/],
    [journal.replace('node: serve', 'node: []'), /invalid node at sequence 5/],
    [journal.replace('label: Juice', 'label: []'), /invalid title at sequence 4/],
    [journal.replace('seq: 5', 'seq: bad'), /invalid sequence in publication 3 at position 2/],
  ]) {
    f.text = changed
    const failed = (await f.observe()).deliveryMap
    assert.match(failed.sources[0].issue, issue)
    assert.doesNotMatch(JSON.stringify(failed), /private-name|Juice/)
    assert.equal(failed.progress, null)
  }
  assert.doesNotMatch(JSON.stringify(view), /do-not-expose|Juice/)
  assert.equal(view.used, null)
})

test('mounted source reads use the shared worker pool, including a branch with no working copy of its file', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires the real SDK filesystem',
}, async t => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises')
  const { execFileSync } = await import('node:child_process')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const { loadSDK } = await import('./fixtures/runtime-host.mjs')
  const root = await mkdtemp(join(tmpdir(), 'checkout-mapping-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()
  git('init', '-b', 'plan')
  const path = join(root, 'log.yaml')
  await writeFile(path, journal)
  git('add', '--', 'log.yaml'); git('commit', '-m', 'plan')
  const commit = git('rev-parse', 'HEAD')
  await rm(path)
  const f = await mountedFixture(t, { workspacePath: root, async configureBeforeMount({ ctx }) {
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-fs-local')).default, { cwd: root, diffBasisMaxBytes: 10485760 })
    ctx.provide('sandboxPolicy', { resolve: () => ({ mode: 'workspace-write', workspaceRoot: root }) })
  } })
  await f.saveEnabledFixturePolicy(policy(undefined, { display: { inputSummary: true } }))
  const checkout = { read: 'git', branch: 'plan' }
  await f.documentMapping({ ...bind, kind: 'delivery', mapping: { ...grouped, checkout, source: 'log.yaml' } })
  const view = (await f.runtime.readInputProgress(operator, 'root', signal())).deliveryMap
  assert.deepEqual(view.sources[0].checkout, checkout)
  assert.equal(view.sources[0].commit, commit)
  assert.equal(view.used, 2)
  assert.ok(f.mounted.ports.compute.stats().completed >= 2)
})

test('one control journal folds dispatch by node without projecting tasks, completion or T', async t => {
  const f = await controlFixture(t)
  await f.map({ ...bind, mapping: control })
  await f.reopen()
  const { instance, deliveryMap: view } = await f.observe()
  assert.deepEqual([view.mode, view.sources[0].revision, view.progress, view.used, view.capacity], ['control', 3, null, null, null])
  assert.deepEqual(view.rows.map(r => [r.node, r.stage, r.title, r.status, r.owner]), [
    ['press', 'received', 'Juice', 'reference', null], ['serve', 'claimed', null, 'reference', null],
  ])
  const maps = await openDeliveryMap(instance, f.ports.openUnitStorage, f.ports.readDeliverySource, signal())
  assert.equal(maps.includes('flow', 'orchard/press'), false)
  assert.equal((await maps.taskSources()).lookup('flow', 'orchard/press'), undefined)
  await assert.rejects(f.map({ ...bind, operationId: 'add', expectedRevision: 1 }), { code: 'invalid-input' })
  assert.equal((await f.map({ action: 'mapped' })).configuration, 1)
})

test('control summary includes source health and read time but cannot carry task counts', async t => {
  const f = await controlFixture(t)
  await f.save(policy(undefined, { display: { inputSummary: true } }))
  const base = await f.runtime.readInputProgress(operator, 'root', signal())
  const source = { batch: control.batch, source: control.source, status: 'current', readAt: 1234 }
  const deliveryMap = { mode: 'control', sources: [source], used: null, capacity: null, total: null, progress: null }
  const parse = changes => core.parseInputProgress({ ...base, deliveryMap: { ...deliveryMap, ...changes } }).deliveryMap
  assert.deepEqual(parse({}), deliveryMap)
  for (const change of [{ capacity: 5 }, { sources: [source, source] }, { mode: 'guess' },
    { sources: [{ ...source, readAt: null }] }, { sources: [{ ...source, status: 'unavailable' }] },
    { used: 0, total: 1, progress: { completed: 1, inProgress: 0, blocked: 0 } }]) {
    assert.throws(() => parse(change), { code: 'invalid-input' })
  }
})

const prepend = (text, rev, items) => text.replace('events:', `events:\n- published_in: ${rev}\n  items:\n` +
  items.map(item => '  - ' + item).join('\n'))

test('lifting one control hold leaves other holds and never overwrites the dispatch stage', async t => {
  const f = await controlFixture(t)
  await f.map({ ...bind, mapping: control })
  f.text = prepend(journal, 4, [
    '{seq: 6, id: P:6, kind: hold, node: press, reason: A}',
    '{seq: 7, id: P:7, kind: hold, node: press, reason: B}',
    '{seq: 8, id: P:8, kind: lifted, node: press, for: P:6}',
  ])
  const paused = (await f.observe()).deliveryMap
  assert.deepEqual([paused.rows[0]?.stage, paused.rows[0]?.reason, paused.progress], ['received', '[P:7] B', null])
  f.text = prepend(f.text, 5, ['{seq: 9, id: P:9, kind: lifted, node: press, for: P:7}'])
  const lifted = (await f.observe()).deliveryMap
  assert.deepEqual([lifted.rows[0].stage, lifted.rows[0].reason, lifted.used], ['received', null, null])
  f.text = journal
  assert.equal((await f.observe()).deliveryMap.sources[0].status, 'stale')
})

test('a wrong, empty or ambiguously ordered control journal exposes no last-known rows', async t => {
  const f = await controlFixture(t)
  await f.map({ ...bind, mapping: control })
  for (const bad of [journal.replace('source: P', 'source: M'), journal.replace('role: P', 'role: N'),
    journal.replace('orchard', 'other'), journal.replace('delivery-reference/1', 'foreign'),
    journal.split('events:')[0] + 'events: []', journal.replace('published_in: 2', 'published_in: 1'),
    journal.replace('seq: 2', 'seq: 3'), journal.replace('id: P:3', 'id: P:2'), journal.replace('received', 'accepted'),
    prepend(journal, 4, []), prepend(journal, 4, ['{seq: 6, id: P:6, node: press, kind: lifted, for: P:2}'])]) {
    f.text = bad
    const view = (await f.observe()).deliveryMap
    assert.deepEqual([view.mode, view.sources[0].status, view.rows, view.used], ['control', 'unavailable', [], null])
  }
  f.text = journal.replace('Juice', 'Apple')
  assert.equal((await f.observe()).deliveryMap.sources[0].status, 'stale')
  f.text = journal
  assert.equal((await f.observe()).deliveryMap.sources[0].status, 'current')
})

test('the worktree prefix does not admit other hidden directories or ambiguous paths', async t => {
  const f = await ready(t)
  let reads = 0
  f.ports.readDeliverySource = async () => { reads++; return { root: '/test', text: original } }
  for (const source of [
    '.agents/delivery.md', '.agents/worktrees/delivery.md', 'other/.agents/worktrees/name/delivery.md',
    '.agents/worktrees/.hidden/delivery.md', '.agents/worktrees/name/.git/delivery.md',
    '.agents/worktrees/../delivery.md', '.agents/worktrees/name/./delivery.md',
    '.agents/worktrees//delivery.md', '.agents/worktrees/name/.other.md',
    '.agents/worktrees/' + 'd/'.repeat(22) + 'delivery.md',
  ]) await assert.rejects(f.map({ ...bind, mapping: { ...mapping, source } }), { code: 'invalid-input' })
  assert.equal(reads, 0)
  assert.equal((await f.map({ action: 'mapped' })).configuration, 0)
})

test('invalid selectors, alias data, ambiguous rows or missing versions fail closed without replacing the prior map', async t => {
  const f = await ready(t)
  for (const fields of [
    { source: '/tmp/delivery.md' }, { source: 'plans/../delivery.md' }, { source: 'notes.md.txt' },
    { display: { stage: 'events[].kind.toString' } }, { key: ['node', 'node'] }, { script: 'command' },
    { occupancy: { acquire: ['claimed'], release: ['claimed'] } }, { handles: { D01: 'same', D02: 'same' } },
    { handles: { D99: 'missing' } }, { batch: 'wrong' },
    { pause: { start: ['hold'], end: ['hold'] } }, { pause: { start: ['claimed'], end: ['lifted'] } },
    { pause: { start: ['hold'], end: ['lifted'], ref: '__proto__' } },
  ]) await assert.rejects(f.map({ ...bind, mapping: { ...mapping, ...fields } }))
  assert.equal((await f.map({ action: 'mapped' })).configuration, 0)
  await f.map()
  for (const text of [
    original + '\n' + original, original.replace('revision: 1', 'revision: 1\nrevision: 2'),
    original.replace('D02', 'D01'), original.replace('hold', 'completed'), original.replace('D02', 'D03'),
    original.replace('batch: "B07"', 'batch: &batch "B07"\nfoo: *batch'),
    original.replace('revision: 1', 'revision: 0'), original.replace('bob', 'someone else'),
    original.replace('nodes:', 'tasks:'), '',
  ]) {
    f.text = text
    const result = await f.map({ action: 'mapped' })
    assert.notEqual(result.sources[0].status, 'current')
    const { deliveryMap } = await f.observe()
    assert.equal(deliveryMap.used, null)
    assert.deepEqual(deliveryMap.rows, [])
    assert.equal(result.configuration, 1)
  }
  f.text = original
  assert.equal((await f.observe()).deliveryMap.used, 0)
  await assert.rejects(f.map({ ...bind, operationId: 'replace' }), { code: 'revision-conflict' })
  await assert.rejects(f.map({ ...bind, expectedRevision: 1 }), { code: 'operation-conflict' })
})

test('custom vocabulary distinguishes batches, leaves idle rows visible and refuses torn pagination', async t => {
  const f = await ready(t)
  await f.save(policy(undefined, { display: { inputSummary: true } }))
  await f.map()
  const extra = { workflowId: 'flow', batch: 'B08', source: 'B08/delivery.md', section: 'progress',
    revision: 'sequence', key: ['group', 'ref'], rows: 'essays', display: { stage: 'phase' },
    occupancy: { idle: ['pending'], retain: ['editing'], release: ['published'] } }
  let sequence = 1
  f.ports.readDeliverySource = async (_, source) => ({ root: '/test', text: source === mapping.source ? f.text :
    ['## progress', '```json', JSON.stringify({ group: 'B08', sequence, essays: Array.from({ length: 10 }, (_, index) =>
      ({ ref: 'D0' + index, phase: index === 1 ? 'editing' : 'pending' })) }), '```'].join('\n') })
  await f.map({ ...bind, operationId: 'second', expectedRevision: 1, mapping: extra })
  const first = await f.map({ action: 'mapped' })
  assert.deepEqual(first.sources.map(s => s.batch), ['B07'])
  assert.deepEqual((await f.map(first.next)).sources.map(s => s.batch), ['B08'])
  const { deliveryMap } = await f.observe()
  assert.equal(deliveryMap.used, 1)
  assert.equal(deliveryMap.rows.length, 12)
  assert.deepEqual(deliveryMap.progress, { completed: 0, inProgress: 1, blocked: 1 })
  assert.deepEqual(deliveryMap.rows.filter(r => r.status !== 'idle').map(r => [r.localTicketId, r.status]),
    [['legacy', 'blocked'], ['B08/D01', 'inProgress']])
  assert.equal((await f.map(first.next)).next, null)
  sequence++
  await assert.rejects(f.map(first.next), { code: 'revision-conflict' })
  f.text = original.replace('D02', 'other')
  assert.equal((await f.observe()).deliveryMap.used, null)
  assert.equal((await f.observe()).deliveryMap.progress, null, 'never show partial counts as the whole batch')
  const compact = (await f.runtime.readInputProgress(operator, 'root', signal())).deliveryMap
  assert.equal(compact.total, null)
  assert.deepEqual(compact.sources.map(({ batch, status }) => [batch, status]), [['B07', 'stale'], ['B08', 'current']])
})

test('binding and unbinding preserve historical identity without exposing or restoring old progress', async t => {
  const f = await ready(t)
  await seedHistory(f)
  await seedLegacyHistory(f)
  const history = request => f.runtime.historyAction(operator, 'root', request, signal())
  const identityOnly = async () => {
    const page = await history({ action: 'query', query: { kind: 'task-reference' } })
    assert.deepEqual(page.rows.map(row => row.recordId), [JSON.stringify(['flow', 'legacy'])])
    const [row] = (await history({ action: 'detail', historyIds: [page.rows[0].historyId] })).rows
    assert.equal(row.snapshot.locator, 'history-only:D01')
    assert.equal(row.snapshot.progress, undefined)
    assert.doesNotMatch(JSON.stringify(await f.runtime.preStep(caller('root'), signal())), /history-only:D01|legacy|delivered/)
  }
  await identityOnly()
  await f.map()
  await identityOnly()
  await f.map({ action: 'unmap', operationId: 'detach', expectedRevision: 1, batch: 'B07' })
  await identityOnly()
  assert.equal((await f.observe()).deliveryMap, undefined)
})

test('shrinking T below occupancy preserves all rows even with S over its reference', async t => {
  const f = await ready(t)
  f.text = document(1, ['D01', 'D02'].map(claimed))
  await f.map()
  f.nativeLive.add('one'); f.nativeLive.add('two')
  await f.save(policy({ enabled: true, ticketWindowSize: 1, runningSubagentLimit: 1 }))
  const { deliveryMap, windows } = await f.observe()
  assert.equal(windows.S.overcommitted, true)
  assert.equal(windows.S.used, 2)
  assert.deepEqual([deliveryMap.used, deliveryMap.capacity], [2, 1])
  assert.deepEqual(deliveryMap.rows.map(row => row.localTicketId), ['legacy', 'B07/D02'])
  assert.equal(f.runtime.assign, undefined)
  await assert.rejects(f.map({ action: 'mapped' }, 'old-child'), { code: 'access-denied' })
  assert.equal((await f.observe()).deliveryMap.used, 2)
})

test('only owner views see mapped progress; child sees neither documents nor same-name history', async t => {
  const f = await ready(t)
  await seedHistory(f)
  await f.save(policy(undefined, { display: { inputSummary: true } }))
  await f.map()
  f.text = document(2, [claimed('D02'), { node: 'D01', events: [{ kind: 'return_verified' }] }])
  assert.equal((await f.observe()).deliveryMap.progress.completed, 1)
  const child = await f.read('old-child')
  assert.equal(child.assignment, undefined)
  assert.equal(child.deliveryMap, undefined)
  assert.deepEqual(child.records.taskReferences, [])
  assert.deepEqual(child.records.workflows, [])
  const compact = await f.runtime.readInputProgress(operator, 'old-child', signal())
  assert.equal(compact.deliveryMap, undefined)
  assert.equal(compact.records.summary.totalTaskReferences, 0)
  assert.deepEqual(compact.records.workflows, [])
  assert.doesNotMatch(JSON.stringify([child, compact]), /history-only:D01|B07\/D02|return_verified|Pending decision/)

  f.text = ''
  assert.equal((await f.observe()).deliveryMap.used, null)
  assert.equal((await f.read('old-child')).deliveryMap, undefined)
})

test('an unchanged observed delivery cut stays immutable and reusable even across a fresh file read', async t => {
  const f = await ready(t)
  await f.map()
  const observe = () => f.runtime.readObservedSession(operator, 'root', signal())
  const first = await observe()
  assert.ok(Object.isFrozen(first.records) && Object.isFrozen(first.records.summary) && Object.isFrozen(first.records.taskReferences))
  const same = await observe()
  assert.ok(first === same, 'unchanged document and host data should retain the observation token')
  f.text = ''
  const missing = await observe()
  assert.notEqual(missing.deliveryMap.used, first.deliveryMap.used)
  assert.ok(missing === await observe(), 'same unavailable data retains the token')
  f.text = original
  assert.equal((await observe()).deliveryMap.used, 0)
})

test('T-only configuration permits binding, refresh and detach without inventing S or a fallback T', async t => {
  const f = await ready(t)
  await f.save(policy({ enabled: true, ticketWindowSize: 1 }))
  await f.map()
  const { deliveryMap } = await f.observe()
  assert.equal(deliveryMap.capacity, 1)
  assert.equal(deliveryMap.used, 0)
  await f.map({ action: 'unmap', expectedRevision: 1, operationId: 'detach', batch: 'B07' })
  const view = await f.observe()
  assert.equal(view.deliveryMap, undefined)
  assert.equal(view.windows.S.capacity, null)
  assert.deepEqual((await f.map({ action: 'mapped' })).sources, [])
})
