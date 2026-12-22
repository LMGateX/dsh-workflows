import assert from 'node:assert/strict'
import { sdk } from './runtime-host.mjs'
import { createTestSession } from './session-sdk.mjs'
import { clock } from './inbox-stats.mjs'

// runtime-host selects source or DSH_MATTPOCOCK_BUNDLE_ROOT and keeps SDK
// identity (including NativeSession instanceof) consistent with the service.
const { createDeliveryService } = await import('../../src/controls/delivery-service.ts')
const owner = 'fixture-owner'
const header = { version: 4, id: owner, createdAt: 1700000000000, cwd: '/isolated/workspace', isSeeded: false }

export function children(size) {
  return Array.from({ length: size }, (_, i) => ({ ...header, id: 'child-' + String(i + 1).padStart(30, '0'),
    createdAt: header.createdAt + i + 1, origin: 'subagent', parentSession: owner, delegationDepth: 1 }))
}

// Only child lookups reach JSONL. The parent is a native append-only Session;
// its durability acknowledgments, grant context and CAS table are local fixtures.
export async function receiver(kids, stat, mixed = false) {
  const session = createTestSession(owner, [], header)
  const agent = { id: owner, session }, online = new Map()
  const catalog = kids.map((child, i) => {
    if (mixed && i % 2) online.set(child.id, { header: child })
    const name = `member-${i}`
    session.append('subagent/catalog', { version: 3, childId: child.id, childCreatedAt: child.createdAt,
      mode: 'continuable', name, label: 'Archived' })
    return { id: child.id, createdAt: child.createdAt, mode: 'continuable', name }
  })
  let counts, revision = 0, configured = false, row, step = 0
  const read = session.readEvents.bind(session)
  session.readEvents = async (from, to) => {
    counts.events += to - from
    return read(from, to)
  }
  const ctx = {
    agents: { get: id => id === owner ? agent : undefined },
    sessions: { get: id => id === owner ? session : online.get(id), flush: async () => true },
    sessionPersistence: { async stat(id, options) {
      if (id === owner) return { header, eventCount: session.seq, revision: String(session.seq) }
      counts.stat++
      const snap = await stat(id, options)
      if (snap?.header.parentSession === owner && snap.header.id === id) counts.hits++
      return snap
    } },
    sessionQuery: { async observeSession() {
      counts.observations++
      return { source: 'live', header: session.header, inheritedEventCount: 0, cursor: session.seq - 1,
        projections: { values: { get subagentCatalog() { counts.catalog++; return catalog } } },
        [Symbol.dispose]() { counts.disposals++ } }
    } },
    get(name) { return this[name] }, logger: () => ({ info() {} }),
  }
  const cut = { instance: { ownerSessionId: owner, instrumentInstanceId: 'I', controlWorkspaceId: 'W' },
    coordinator: true, ownerCreatedAt: header.createdAt, leadRef: 'lead', actorRef: 'lead', proof: 'fixture',
    current: () => true, verify: async () => {}, commit: async fn => fn() }
  const table = { get: () => row, put: async (_, v) => { row = v }, update: async (_, fn) => { row = fn(row) } }
  const service = createDeliveryService(ctx, { withDeliveryContext: (c, id, s, w, fn) => fn(cut) },
    async () => table, async () => ({ forWorkspace: () => ({ revision, configured, epoch: 'fixture', valid: () => true }) }),
    async () => {})
  await service.ready()
  const caller = { kind: 'agent', principalId: 'agent:' + owner, sessionId: owner }
  async function sample(run) {
    counts = { stat: 0, hits: 0, events: 0, observations: 0, catalog: 0, disposals: 0 }
    const signal = AbortSignal.timeout(90000)
    const stop = clock()
    const value = await run(signal)
    const time = stop()
    assert.equal(counts.hits, counts.stat)
    assert.equal(counts.disposals, counts.observations)
    return { value, ...time, ...counts }
  }
  const invoke = request => sample(signal => service.invoke('inbox', caller, owner, request, signal))
  async function prepare(enabled, claimed = []) {
    if (configured !== enabled) { configured = enabled; revision++ }
    const result = await sample(async signal => {
      await service.synchronize(caller, 'W', signal)
      const offered = service.names(agent, owner, 'W').includes('workflows_inbox')
      assert.equal(offered, revision !== 0)
      assert.equal(row?.route?.ranges.at(-1)?.end === null, enabled)
      return service.propose(caller, signal, 1, offered, false, claimed)
    })
    const proposal = result.value
    if (revision) assert(proposal?.valid() && !proposal.missing && proposal.reuse && proposal.handoff)
    else assert.equal(proposal, undefined)
    const messages = proposal?.handoff.apply(claimed) ?? claimed
    assert.equal(messages.length, claimed.length)
    const data = { turn: 1, step: ++step }
    session.append('step/start', data)
    for (const message of messages) session.append('user/message', message, { surfaceOp: 'append' })
    session.append('step/end', data)
    return { ...result, messages }
  }
  function claim() {
    const mail = sdk.createUserMessage({ source: { kind: 'agent-message', form: 'relay', senderSessionId: kids[0].id },
      content: [{ type: 'text', text: `sentinel-${step}` }] })
    const splice = (inserted, removedCount) => session.append('agent/inbox/spliced', { target: 'next-step', start: 0, inserted, removedCount })
    splice([mail], 0)
    splice([], 1)
    return mail
  }
  return { prepare, invoke, claim, mixed, cold: kids.length - online.size }
}

// Separate cold/boundary steps from the steady state. Include synchronize and
// declaration in wall/CPU totals; exclude appends and report formatting.
export async function exercise(f, steps, report, mail = false) {
  async function group(state, enabled, selected) {
    const run = async () => {
      const sample = await f.prepare(enabled)
      const current = sample.value?.current ?? []
      assert.equal(current.length, selected ? 1 : 0)
      if (selected) {
        assert.equal(current[0].state, 'current')
        for (const field of ['messageId', 'itemId', 'version', 'seq', 'blocks']) assert.deepEqual(current[0][field], selected[field])
      }
      return sample
    }
    const first = await run(), warm = []
    for (let i = 0; i < steps; i++) warm.push(await run())
    report(state, warm, first)
  }
  if (!mail) {
    await group('never', false)
    await group('open', true)
    await group('closed', false)
    if (f.mixed) {
      // Exercise the actual cold/online split, even when every idle step skips it.
      const sample = await f.invoke({ action: 'list' })
      assert(sample.value.complete && !sample.value.coverage.gap)
      assert.deepEqual(sample.value.items, [])
      report('empty-list', [sample])
    }
    return
  }
  await f.prepare(true)
  const deliver = async (name, current) => {
    const original = f.claim()
    const sample = await f.prepare(true, [original])
    const [notice] = sample.messages
    assert.equal(notice.source.form, 'notice')
    assert.equal(notice.source.messageId, original.id)
    assert.equal(sample.value.current.length, current ? 1 : 0)
    if (current) assert.deepEqual(sample.value.current[0].blocks, current.blocks)
    report(name, [sample])
    return original
  }
  const list = async name => {
    const sample = await f.invoke({ action: 'list' })
    assert(sample.value.complete && !sample.value.coverage.gap)
    report(name, [sample])
    return sample.value.items
  }
  const update = async (to, items, refresh) => {
    const sample = await f.invoke({ action: 'update', operationId: to, refresh,
      changes: items.map(({ itemId, version, stateRevision }) => ({ itemId, version, expectedStateRevision: stateRevision, to })) })
    assert.deepEqual(sample.value.results.map(r => r.status), items.map(() => 'applied'))
    if (refresh) assert.deepEqual(sample.value.refresh.items, [])
    report(refresh ? 'done+refresh' : 'select', [sample])
  }
  const original = await deliver('arrival')
  await group('pending', true)
  const items = await list('list')
  assert.equal(items.length, 1)
  const [item] = items
  assert.equal(item.state, 'pending')
  assert.equal(item.messageId, original.id)
  assert.deepEqual(item.blocks, original.content)
  await update('current', items, false)
  await group('current-open', true, item)
  const other = await deliver('current+arrival', item)
  const both = await list('list-both')
  assert.deepEqual(both.map(i => i.messageId), [original.id, other.id])
  await group('current-closed', false, item)
  await update('done', both, true)
  await group('done', false)
}

export function checkCounts(state, samples, first, cold) {
  if (first) {
    const selected = state.startsWith('current-')
    assert(first.stat <= cold, `${state} boundary read ${first.stat} child headers, expected <= ${cold}`)
    for (const s of samples) {
      assert.equal(s.stat, selected ? 1 : 0, `${state}: child stat`)
      if (!selected) {
        assert.equal(s.catalog, 0, `${state}: catalog reads`)
        assert(s.events <= 2, `${state}: read ${s.events} events for two new appends`)
      }
    }
  } else {
    // Explicit operations need complete evidence. Refresh crosses the commit.
    const [s] = samples, scans = state === 'done+refresh' ? 2 : 1
    assert.equal(s.stat, cold * scans, `${state}: child stat`)
    assert.equal(s.observations, scans, `${state}: opened sources`)
  }
}
