import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { mountedFixture, core, sdk, policy, signal, deferred } from './fixtures/runtime-host.mjs'
import { SupervisionLedger } from '../src/controls/supervision-ledger.ts'
const { decideSupervisionTrigger, initialSupervisionDocument } = await import('../src/controls/supervision-audit.ts')
const { INITIAL_SUPERVISION_CONFIG, resolveSupervisionSettings } = await import('../src/controls/supervision-config.ts')

const hour = 3_600_000, now = Date.UTC(2026, 0, 2)
const roots = { deliverableRoots: ['src'], supportRoots: ['notes'], excludeGlobs: ['notes/generated'] }
const ticketRef = { workflowId: 'flow', ticketId: 'T1' }
const event = (ledger, callId, at, path, tool = 'write', tickets = [ticketRef]) =>
  ledger.record({ ownerSessionId: 'root', sessionId: 'child', callId, rootCallId: 'ptc-outer', at, arguments: { path }, tool, tickets })

test('24h owner and ticket write facts survive the latest-50 event preview', () => {
  const ledger = new SupervisionLedger()
  event(ledger, 'outside', now - 25 * hour, 'src/outside.ts')
  event(ledger, 'product', now - 5 * hour, 'src/product.ts')
  event(ledger, 'support', now - 2 * hour, 'notes/support.md', 'write', [])
  event(ledger, 'excluded', now - hour, 'notes/generated/noise.md')
  for (let i = 0; i < 50; i++) event(ledger, 'read-' + i, now - 50 + i, 'notes/read-' + i, 'read')
  const result = ledger.summary('root', roots, now)
  assert.equal(result.events, 53)
  assert.equal(result.recent.length, 50)
  assert.ok(result.recent.every(row => row.read))
  assert.equal(result.dropped, 0)
  assert.equal(result.productWrites, 1)
  assert.equal(result.supportWrites, 1)
  assert.deepEqual(result.productFiles, ['src/product.ts'])
  assert.deepEqual(result.supportFiles, ['notes/support.md'])
  assert.equal(result.lastProductAt, new Date(now - 5 * hour).toISOString())
  assert.equal(result.noProductHours, 5)
  assert.equal(result.unattributedWrites, 1)
  assert.deepEqual(result.tickets.map(row => [row.ticketId, row.productWrites, row.supportWrites, row.lastProductAt]), [['T1', 1, 0, result.lastProductAt]])
  assert.equal(ledger.summary('another-owner', roots, now).productWrites, 0)
})

test('support surge requires distinct support writes since a proved, old-enough product write', () => {
  const settings = resolveSupervisionSettings({ ...INITIAL_SUPERVISION_CONFIG, defaults: { enabled: true, ...roots } }, 'W')
  const state = initialSupervisionDocument('root', 'W', now)
  for (const [label, productAt, supportAt, supportTool, expected] of [
    ['unknown', null, now - hour, 'write', null],
    ['just too recent', now - settings.fastWindowMinutes * 60_000 + 1, now - hour, 'write', null],
    ['old support before product', now - 5 * hour, now - 6 * hour, 'write', null],
    ['reads only', now - 5 * hour, now - hour, 'read', null],
    ['support writes after known progress', now - 5 * hour, now - hour, 'write', 'suspicion'],
  ]) {
    const ledger = new SupervisionLedger()
    if (productAt !== null) event(ledger, 'product', productAt, 'src/product.ts')
    for (let i = 0; i < 10; i++) event(ledger, 'support-' + i, supportAt + i, 'notes/report-' + i, supportTool)
    for (let i = 0; i < 50; i++) event(ledger, 'read-' + i, now - 50 + i, 'notes/read-' + i, 'read')
    const summary = ledger.summary('root', roots, now, 24, undefined, settings.fastWindowMinutes)
    assert.equal(summary.noProductHours === null, productAt === null, label)
    assert.equal(decideSupervisionTrigger(state, settings, summary, now), expected, label)
    assert.equal(decideSupervisionTrigger(state, settings, summary, now, 'off'), null, label)
  }
})

test('suspicion uses its own support threshold, not the alert delivery thresholds', () => {
  const ledger = new SupervisionLedger()
  event(ledger, 'product', now - 3 * hour, 'src/product.ts')
  for (let i = 0; i < 5; i++) event(ledger, 'support-' + i, now - hour + i, 'notes/report-' + i)
  const state = initialSupervisionDocument('root', 'W', now)
  const decide = (supportWriteThreshold, delivery, fastWindowMinutes = 90) => {
    const settings = resolveSupervisionSettings({ ...INITIAL_SUPERVISION_CONFIG, defaults: { enabled: true, ...roots, supportWriteThreshold, delivery, fastWindowMinutes } }, 'W')
    return decideSupervisionTrigger(state, settings, ledger.summary('root', roots, now, 24, undefined, fastWindowMinutes), now)
  }
  assert.equal(decide(5, { alertMinNoProductHours: 12, alertMinSupportFiles: 100 }), 'suspicion')
  assert.equal(decide(6, { alertMinNoProductHours: 1, alertMinSupportFiles: 1 }), null)
  assert.equal(decide(5, { alertMinNoProductHours: 1, alertMinSupportFiles: 1 }, 30), null, 'older support cannot satisfy the fast window')
})

test('one opt-in boundary for a new observer never enters complete Runtime projection', { timeout: 4000, skip: !process.env.DSH_CONTROLS_HOST_ROOT }, async t => {
  const suffix = 'supervision_state_' + createHash('sha256').update('root').digest('hex').slice(0, 32)
  const config = { schemaVersion: 1, revision: 0, defaults: { enabled: true, dryRun: true, deliverableRoots: ['src'] }, workspaceOverrides: {} }
  const committed = deferred()
  let full = 0, records = 0, windows = 0
  const f = await mountedFixture(t, { seedUnits: new Map([
    ['workflows_supervision_config', new Map([['state', config]])],
    ['workflows_' + suffix, new Map([['state', initialSupervisionDocument('root', 'W', now)]])],
  ]), runtimeCreated(runtime, ports) {
    const fullRead = runtime.readSession.bind(runtime)
    runtime.readSession = (...args) => { full++; return fullRead(...args) }
    for (const [storage, count] of [[ports.instrumentStorage, () => records++], [ports.windowStorage, () => windows++]]) {
      const read = storage.read.bind(storage)
      storage.read = (...args) => { count(); return read(...args) }
    }
    const open = ports.openUnitStorage.bind(ports)
    ports.openUnitStorage = async (name, parse) => {
      const store = await open(name, parse)
      if (name !== suffix) return store
      const write = store.compareAndSwap.bind(store)
      return { read: store.read.bind(store), async compareAndSwap(...args) {
        const result = await write(...args)
        if (result && args[1].episodes.length > 0) committed.resolve(args[1].episodes.at(-1))
        return result
      } }
    }
  } })
  await f.saveEnabledFixturePolicy(policy())
  const result = Object.freeze({ isError: false, value: null, content: [] })
  await f.ctx.waterfall('tools/post-execute', { agent: f.root, signal: signal(), name: 'write', callId: 'scheduled-write', arguments: { path: 'src/work.ts' } }, result, async () => ({ kind: 'accept' }))
  const episode = await committed.promise
  assert.equal(episode.trigger, 'scheduled')
  assert.equal(episode.evidence.productWrites, 1)
  assert.equal(episode.delivery, 'none')
  t.diagnostic(JSON.stringify({ full, records, windows }))
  assert.deepEqual({ full, records, windows }, { full: 0, records: 0, windows: 0 })
})

const options = { skip: !process.env.DSH_CONTROLS_HOST_ROOT }
const marker = 'SYNTHETIC_PRIVATE_BACKEND_VALUE'
const modelRead = (f, query) => f.execute('workflows_record', { request: { action: 'read', ...(query ? { query } : {}) } })
test('typed model adapter hides backend payload but preserves real abort and native tool output', options, async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const failure = new Error('backend failure ' + marker)
  Object.assign(failure, { code: marker, reason: marker })
  f.runtime.readModelCurrent = async () => { throw failure }
  const response = await modelRead(f)
  assert.equal(response.isError, true)
  assert.equal(JSON.stringify(response).includes(marker), false)
  const abort = new Error('caller abort identity')
  const controller = new AbortController()
  f.runtime.readModelCurrent = async () => { controller.abort(abort); throw failure }
  const tool = f.ctx.tools.get('workflows_record')
  await assert.rejects(tool.execute({ request: { action: 'read' } }, { agent: f.root, signal: controller.signal, concludeTurn() {}, deferContext() {} }), error => error === abort)
  f.ctx.tools.register(sdk.defineTool({ name: 'fixture_native_failure', description: 'Independent native tool fixture', parameters: {},
    output: { schema: { type: 'json' }, render: () => [] }, async execute() { throw failure } }))
  const native = await f.execute('fixture_native_failure')
  assert.equal(native.isError, true)
  assert.match(native.error.message, new RegExp(marker))
})

test('model overview and health page retain unknown coverage without raw source diagnostics', options, async t => {
  let broken = false
  const f = await mountedFixture(t, { runtimeCreated(_runtime, ports) {
    const read = ports.instrumentStorage.read.bind(ports.instrumentStorage)
    ports.instrumentStorage.read = (...args) => { if (broken) throw new core.ControlsError('invalid-state', 'backend failure ' + marker); return read(...args) }
  } })
  await f.saveEnabledFixturePolicy(policy())
  broken = true
  const overview = await modelRead(f)
  assert.equal(overview.isError, false)
  assert.equal(overview.value.records, null)
  assert.equal(overview.value.collections.ticket, undefined)
  for (const kind of ['workflow', 'task-reference']) {
    assert.equal(overview.value.collections[kind].coverage, 'unknown')
    assert.equal(overview.value.collections[kind].total, null)
  }
  assert.equal(JSON.stringify(overview).includes(marker), false)
  const page = await modelRead(f, { kind: 'health', limit: 100 })
  assert.equal(page.isError, false)
  assert.ok(page.value.rows.some(row => row.scope === 'records' && row.status === 'unknown' && row.reason === 'invalid-state'))
  assert.equal(JSON.stringify(page).includes(marker), false)
})

test('scope-specific surge does not borrow product time from another lane', () => {
  const settings = resolveSupervisionSettings({ ...INITIAL_SUPERVISION_CONFIG, defaults: { enabled: true, ...roots } }, 'W')
  const state = initialSupervisionDocument('root', 'W', now)
  const ledger = new SupervisionLedger()
  event(ledger, 'other-lane-product', now - 5 * hour, 'src/other.ts', 'write', [{ workflowId: 'flow', ticketId: 'T2' }])
  for (let i = 0; i < 10; i++) event(ledger, 'support-' + i, now - hour + i, 'notes/report-' + i)
  const owner = ledger.summary('root', roots, now, 24, undefined, settings.fastWindowMinutes)
  const lane = ledger.summary('root', roots, now, 24, ticketRef, settings.fastWindowMinutes)
  assert.equal(owner.noProductHours, 5)
  assert.equal(decideSupervisionTrigger(state, settings, owner, now), 'suspicion')
  assert.equal(lane.noProductHours, null)
  assert.equal(decideSupervisionTrigger(state, settings, owner, now, 'auto', lane), null)
})

for (const [label, dryRun, delivery, expected] of [
  ['initializes fresh state with dry-run surge', true, {}, 'none'],
  ['keeps suspicion as a card below the delivery file threshold', false, { alertMinSupportFiles: 11 }, 'card'],
  ['keeps suspicion as a card below the delivery time threshold', false, { alertMinNoProductHours: 6 }, 'card'],
  ['keeps suspicion as a card when alert delivery is configured card-only', false, { alert: 'card' }, 'card'],
  ['pushes an advisory alert when both independent delivery gates are met', false, {}, 'card+agent'],
]) test('mounted supervision ' + label, { ...options, timeout: 4000 }, async t => {
  const suffix = 'supervision_state_' + createHash('sha256').update('root').digest('hex').slice(0, 32)
  const config = { schemaVersion: 1, revision: 0, defaults: { enabled: true, dryRun, checkIntervalMinutes: 20, scheduledIntervalMinutes: 240, fastWindowMinutes: 90,
    reviewer: { routeMode: 'explicit', provider: 'fixture', model: 'fixture' }, delivery, ...roots }, workspaceOverrides: {} }
  const opened = deferred(), initialized = deferred(), committed = deferred(), slotReserved = deferred()
  const injected = [], reviews = []
  const f = await mountedFixture(t, { seedUnits: new Map([['workflows_supervision_config', new Map([['state', config]])]]), configureBeforeMount({ ctx, root }) {
    root.inject = message => injected.push(message)
    ctx.provide('llm', { async *stream(request) {
      reviews.push(request)
      yield { type: 'text-delta', text: JSON.stringify({ verdict: 'suspicion', severity: 'alert', observed: 'fixture support surge', possibleIssue: 'fixture possible issue', confidence: 0.6 }) }
    } })
  }, runtimeCreated(runtime, ports) {
    const facts = runtime.readSupervisionFacts.bind(runtime)
    let checks = 0
    runtime.readSupervisionFacts = (...args) => {
      if (++checks === 2) slotReserved.resolve()
      return facts(...args)
    }
    const open = ports.openUnitStorage.bind(ports)
    ports.openUnitStorage = async (name, parse) => {
      const store = await open(name, parse)
      if (name !== suffix) return store
      opened.resolve(store)
      const write = store.compareAndSwap.bind(store)
      return { read: store.read.bind(store), async compareAndSwap(...args) {
        const result = await write(...args)
        if (result) (args[0] === 0 ? initialized : committed).resolve(args[1])
        return result
      } }
    }
  } })
  await f.saveEnabledFixturePolicy(policy())
  let clock = Date.now()
  t.mock.method(Date, 'now', () => clock)
  const allowed = Object.freeze({ kind: 'accept' })
  const post = async (callId, path, name = 'write', isError = false) => {
    const result = Object.freeze({ isError, value: null, content: [] })
    const decision = await f.ctx.waterfall('tools/post-execute', { agent: f.root, signal: signal(), name, callId, arguments: { path } }, result, async () => allowed)
    assert.equal(decision, allowed, 'supervision never changes the native result')
  }
  await post('product-write', 'src/first.ts')
  const store = await opened.promise
  assert.equal((await initialized.promise).revision, 1)
  assert.equal((await store.read()).episodes.length, 0)
  clock += 230 * 60_000
  await post('failed-product-write', 'src/unproved.ts', 'write', true)
  // Put the support burst after the prior check's captured clock, even if it is still reading.
  await slotReserved.promise
  clock += 60_000
  for (let i = 0; i < 10; i++) await post('support-' + i, 'notes/report-' + i + '.md')
  assert.equal((await store.read()).episodes.length, 0)
  clock += 19 * 60_000
  await post('next-check', 'notes/read', 'read')
  const { episodes } = await committed.promise
  assert.equal(episodes.length, 1)
  assert.equal(episodes[0].trigger, 'suspicion')
  assert.equal(episodes[0].delivery, expected)
  await f.runtime.serializePolicyPermission(async () => undefined)
  assert.equal(reviews.length, dryRun ? 0 : 1)
  assert.equal(injected.length, expected === 'card+agent' ? 1 : 0)
  assert.equal(episodes[0].evidence.productWrites, 1)
  assert.equal(episodes[0].evidence.supportWrites, 10)
  assert.equal(episodes[0].evidence.noProductHours, 4.17)
})

test('a newer dropped write leaves the retained product gap unknown', () => {
  const ledger = new SupervisionLedger()
  event(ledger, 'later-product', now - hour, 'src/newer.ts')
  event(ledger, 'older-product', now - 5 * hour, 'src/older.ts')
  for (let i = 0; i < 10; i++) event(ledger, 'support-' + i, now - 1, 'notes/report-' + i)
  for (let i = 0; i < 1989; i++) event(ledger, 'read-' + i, now, 'notes/read', 'read')
  const summary = ledger.summary('root', roots, now, 24, undefined, 90)
  assert.equal(summary.fastSupport.filesAfterProduct, null)
  assert.equal(summary.dropped, 1)
  assert.equal(summary.lastProductAt, new Date(now - 5 * hour).toISOString())
  assert.equal(summary.noProductHours, null)
  assert.equal(summary.tickets[0].noProductHours, null)
  assert.equal(summary.supportFilesAfterProduct, null)
})
