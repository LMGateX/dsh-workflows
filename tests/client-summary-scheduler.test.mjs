import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import vm from 'node:vm'
import { buildClient } from '../scripts/build-client.mjs'
import { PRIMITIVES_ID, clientPrimitives } from './fixtures/client-primitives.mjs'

const built = process.env.DSH_CONTROLS_CLIENT_BUNDLE ? { code: await readFile(process.env.DSH_CONTROLS_CLIENT_BUNDLE, 'utf8') } : await buildClient()
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)) }
const version = 'a'.repeat(64)
const ok = value => ({ ok: true, value })
function summary(sessionId, display = {}) {
  return { sessionId, caller: { kind: 'user', principalId: 'user:operator', sessionId: null },
    instance: { instrumentInstanceId: 'instance-' + sessionId, ownerSessionId: sessionId, controlWorkspaceId: 'W' },
    policy: { configurationRevision: 1, controlWorkspaceId: 'W', workspaceVerified: true, extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true,
      display: { header: true, inputSummary: false, rightPanel: true, sessionList: true, timeline: true, ...display } },
    records: { businessRevision: 1, viewerRevision: 0, summary: { countingScope: 'instance', pendingUserDecisionCount: 1 } }, health: [] }
}
const current = sessionId => ({ sessionId, status: 'current', version, summary: summary(sessionId) })
function harness() {
  let now = 1_000, next = 0, registration
  const timers = new Map(), listeners = new Set()
  const document = { visibilityState: 'visible', addEventListener(_name, listener) { listeners.add(listener) }, removeEventListener(_name, listener) { listeners.delete(listener) } }
  const context = vm.createContext({ window: { __ModuleLoader__: { load(value) { registration = value } } }, document, AbortController, TextEncoder,
    Date: class extends Date { static now() { return now } },
    setTimeout(fn, ms) { const id = ++next; timers.set(id, { fn, due: now + ms }); return id }, clearTimeout(id) { timers.delete(id) }, queueMicrotask })
  vm.runInContext(built.code, context)
  const primitives = clientPrimitives({ createElement: () => ({}) })
  const client = registration.factory(name => { if (name === 'react') return {}; if (name === PRIMITIVES_ID) return primitives; throw new Error('Unexpected request ' + name) })
  const wire = value => vm.runInContext('JSON.parse(' + JSON.stringify(JSON.stringify(value)) + ')', context)
  return { client, timers, document, listeners, now: () => now,
    advance(ms) { now += ms },
    scheduler: (read, ...options) => new client.SummaryScheduler((request, signal) => Promise.resolve(read(request, signal)).then(wire), ...options),
    cache: (read, ...options) => new client.SessionObserverCache((id, signal) => Promise.resolve(read(id, signal)).then(wire), ...options),
    async tick(ms = 0) { const target = now + ms; for (;;) {
      const next = [...timers].filter(([, value]) => value.due <= target).sort((a, b) => a[1].due - b[1].due)[0]
      if (!next) break
      now = Math.max(now, next[1].due); timers.delete(next[0]); next[1].fn(); await settle()
    } now = target; await settle() },
    async visibility(value) { document.visibilityState = value; for (const listener of [...listeners]) listener(); await settle() },
  }
}

test('one scheduler batches distinct held sessions at 32 with two flights and same-session sharing', async t => {
  const h = harness(), requests = []
  assert.equal(typeof h.client.SummaryScheduler, 'function')
  const scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  const releases = Array.from({ length: 65 }, (_, i) => scheduler.observe('s' + i).retain())
  releases.push(scheduler.observe('s0').retain())
  t.after(() => { for (const release of releases) release(); scheduler.dispose() })
  await h.tick()
  assert.equal(requests.length, 2, 'no more than two batch RPCs are in flight')
  assert(requests.every(row => row.request.sessions.length === 32))
  const sent = requests.flatMap(row => row.request.sessions.map(row => row.sessionId))
  assert.equal(new Set(sent).size, 64)
  assert.equal(sent.filter(id => id === 's0').length, 1)
  requests[0].resolve(ok({ rows: requests[0].request.sessions.map(row => current(row.sessionId)) }))
  await settle(); await h.tick()
  assert.equal(requests.length, 3)
  assert.equal(requests[2].request.sessions.length, 1)
  for (const row of requests.slice(1)) row.resolve(ok({ rows: row.request.sessions.map(row => current(row.sessionId)) }))
  await settle(); await h.tick()
  assert.equal(scheduler.observe('s0').getSnapshot().status, 'ready', JSON.stringify(scheduler.observe('s0').getSnapshot()))
  assert.equal(h.timers.size, 1, 'all session deadlines share a single timer')
})

test('release cancels a flight when its last generation-matching member leaves after another member refreshes', async t => {
  const h = harness(), requests = []
  const scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  const a = scheduler.observe('A'), b = scheduler.observe('B'), releaseA = a.retain(), releaseB = b.retain()
  t.after(() => { releaseA(); releaseB(); scheduler.dispose() })
  await h.tick(); assert.equal(requests.length, 1)
  a.refresh()
  assert.equal(requests[0].signal.aborted, false, 'B still needs this batch')
  releaseB()
  assert.equal(requests[0].signal.aborted, true, 'superseded A is held but no longer needs the old batch')
  await h.tick(); assert.equal(requests.length, 1, 'ignored cancellation does not settle or detach a physical request')
  requests[0].resolve(ok({ rows: [current('A'), current('B')] }))
  await settle(); await h.tick()
  assert.equal(a.getSnapshot().status, 'unknown', 'the superseded old A result cannot become current')
  assert.equal(requests.length, 2)
  assert.deepEqual(JSON.parse(JSON.stringify(requests[1].request.sessions)), [{ sessionId: 'A' }])
  requests[1].resolve(ok({ rows: [current('A')] })); await settle()
  assert.equal(a.getSnapshot().status, 'ready')
})

for (const outcome of ['transport failure', 'deadline', 'late success']) test('a reacquired summary lease starts in a free slot and ignores old ' + outcome, async t => {
  const h = harness(), requests = []
  const scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  const a = scheduler.observe('A'), releaseOld = a.retain()
  t.after(() => scheduler.dispose())
  await h.tick(); assert.equal(requests.length, 1)
  await h.tick(1000); releaseOld(); assert.equal(requests[0].signal.aborted, true)
  const releaseNew = a.retain(); t.after(releaseNew)
  await h.tick()
  assert.equal(requests.length, 2, 'new hold lifetime reads immediately in the other physical slot')
  assert.deepEqual(JSON.parse(JSON.stringify(requests[1].request.sessions)), [{ sessionId: 'A' }])
  assert.equal(a.getSnapshot().status, 'unknown'); assert.equal(a.getSnapshot().error, null)
  const b = scheduler.observe('B'); t.after(b.retain())
  await h.tick(); assert.equal(requests.length, 2, 'the obsolete aborted transport still owns its physical slot')
  if (outcome === 'deadline') {
    await h.tick(9000)
    assert.equal(a.getSnapshot().error, null, 'an obsolete deadline cannot fail an in-flight new lease')
    assert.equal(requests.length, 2, 'reaching the old deadline does not release its physical slot')
  }
  if (outcome === 'transport failure') requests[0].resolve({ ok: false, error: { code: 'gateway/unavailable', message: 'obsolete lease transport error' } })
  else requests[0].resolve(ok({ rows: [current('A')] }))
  await settle(); await h.tick()
  assert.equal(a.getSnapshot().status, 'unknown', 'obsolete success or failure cannot publish to a new lease')
  assert.equal(a.getSnapshot().error, null)
  assert.equal(requests.length, 3, 'only the unrelated waiting Session enters the newly vacated slot')
  assert.equal(requests[2].request.sessions[0].sessionId, 'B')
  requests[1].resolve(ok({ rows: [current('A')] })); await settle(); await h.tick()
  assert.equal(a.getSnapshot().status, 'ready', 'old-flight cleanup cannot detach the new same-Session flight')
  await h.tick(5000); assert.equal(requests.length, 4)
  assert.equal(requests[3].request.sessions[0].version, version, 'the new lease refresh does not inherit old backoff or a previous invalidation')
})

test('reacquiring a released batch member waits for physical settlement without cancelling its old siblings', async t => {
  const h = harness(), requests = []
  const scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  t.after(() => scheduler.dispose())
  const a = scheduler.observe('A'), b = scheduler.observe('B'), releaseOld = a.retain()
  t.after(b.retain()); await h.tick()
  assert.deepEqual(Array.from(requests[0].request.sessions, row => row.sessionId), ['A', 'B'])
  t.after(scheduler.observe('C').retain()); await h.tick(); assert.equal(requests.length, 2)
  releaseOld(); assert.equal(requests[0].signal.aborted, false, 'B still needs the old batch')
  t.after(a.retain()); await h.tick(); assert.equal(requests.length, 2)
  requests[1].resolve(ok({ rows: [current('C')] })); await settle(); await h.tick()
  assert.equal(requests.length, 3, 'new A does not wait for B once another physical slot settles')
  assert.deepEqual(Array.from(requests[2].request.sessions, row => row.sessionId), ['A'])
  requests[0].resolve(ok({ rows: [current('A'), current('B')] })); await settle(); await h.tick()
  assert.equal(b.getSnapshot().status, 'ready'); assert.equal(a.getSnapshot().status, 'unknown')
  requests[2].resolve(ok({ rows: [current('A')] })); await settle(); await h.tick()
  assert.equal(a.getSnapshot().status, 'ready')
})

test('full snapshot handles acquire lazily, share across render gaps and survive idle TTL/LRU eviction', async t => {
  const h = harness(); let reads = 0
  assert.equal(typeof h.client.SessionObserverCache, 'function')
  const cache = h.cache(id => { reads++; const s = summary(id); return ok({ ...s, policyGrants: { schemaVersion: 1, revision: 0, grants: [] }, policy: { ...s.policy, features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null } }, records: null, windows: null, resources: [], capabilities: [], health: [] }) }, 0, 60_000, 4)
  t.after(() => cache.dispose())
  const handles = Array.from({ length: 150 }, (_, i) => cache.observe('s' + i))
  assert.equal(cache.size, 0, 'render/inject faces retain only lightweight lazy handles')
  const pinned = cache.observe('pinned'), unsubscribe = pinned.subscribe(() => {})
  const releases = handles.map(handle => handle.retain())
  await settle(); assert.equal(reads, 150)
  const shared = cache.observe('s0'), releaseShared = shared.retain()
  await settle(); assert.equal(reads, 150)
  for (const release of releases) release()
  assert.equal(shared.getSnapshot().status, 'ready', 'one remaining holder keeps its shared snapshot')
  releaseShared()
  assert(cache.size <= 5, 'at most four idle entries plus the mounted subscriber')
  await h.tick(60_001)
  const reused = handles[0].retain(), newSameSession = cache.observe('s0').retain()
  await settle(); assert.equal(reads, 151, 'an old native/render handle reacquires the current shared registry entry')
  assert(cache.size <= 2, 'expired idle entries are reclaimed on the next registry access')
  reused(); newSameSession(); unsubscribe()
})

test('root policy observation discovers other-client changes with bounded polling and one foreground refresh', async t => {
  const h = harness(); let reads = 0
  const observer = new h.client.PolicyObserver(() => { reads++; return Promise.resolve(h.wire(ok({ revision: reads, extensionEnabled: false, defaults: {}, workspaceOverrides: {} }))) })
  t.after(() => observer.dispose())
  await observer.refresh(); assert.equal(reads, 1)
  await h.tick(29_999); assert.equal(reads, 1)
  await h.tick(1); assert.equal(reads, 2)
  await h.visibility('hidden'); await h.tick(59_999); assert.equal(reads, 2)
  await h.tick(1); assert.equal(reads, 3)
  await h.visibility('visible'); await h.tick(); assert.equal(reads, 4)
  await h.visibility('visible'); await h.tick(); assert.equal(reads, 4)
  observer.dispose(); assert.equal(h.timers.size, 0); assert.equal(h.listeners.size, 0)
})

test('partial batch release preserves other holders while last-holder cancellation fences late replies', async t => {
  const h = harness(), requests = [], scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  t.after(() => scheduler.dispose())
  const a = scheduler.observe('A'), b = scheduler.observe('B'), releaseA = a.retain(), releaseAlsoA = a.retain(), releaseB = b.retain()
  await h.tick(); assert.equal(requests.length, 1)
  releaseA(); assert.equal(requests[0].signal.aborted, false)
  releaseAlsoA(); assert.equal(requests[0].signal.aborted, false, 'B still requires this batch')
  const reacquireA = a.retain()
  requests[0].resolve(ok({ rows: [current('A'), current('B')] })); await settle(); await h.tick()
  assert.equal(a.getSnapshot().status, 'unknown', 'old A generation cannot publish into a reacquired lease')
  assert.equal(b.getSnapshot().status, 'ready')
  assert.equal(requests.length, 2); assert.equal(requests[1].request.sessions[0].sessionId, 'A')
  reacquireA(); assert.equal(requests[1].signal.aborted, true)
  requests[1].resolve(ok({ rows: [current('A')] })); await settle(); await h.tick()
  assert.equal(a.getSnapshot().status, 'unknown'); assert.equal(a.getSnapshot().error, null, 'cancellation is not a visible read error')
  releaseB(); assert.equal(h.timers.size, 0)
})

test('refresh cancels a wholly superseded batch immediately but preserves a partially valid batch', async t => {
  const h = harness(), requests = []
  const scheduler = h.scheduler((request, signal) => new Promise((resolve, reject) => {
    requests.push({ request, signal, resolve })
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  }))
  t.after(() => scheduler.dispose())
  const a = scheduler.observe('A'), b = scheduler.observe('B'), releaseA = a.retain(), releaseB = b.retain()
  t.after(() => { releaseA(); releaseB() })
  await h.tick(); assert.equal(requests.length, 1)
  scheduler.refresh('A')
  assert.equal(requests[0].signal.aborted, false, 'B still has a live matching generation in this batch')
  scheduler.refresh()
  assert.equal(requests[0].signal.aborted, true, 'an entirely superseded batch must cancel its actual transport, not wait for its deadline')
  await settle(); await h.tick()
  assert.equal(h.now(), 1000, 'cooperative replacement does not wait for the ten-second deadline')
  assert.equal(requests.length, 2)
  assert.equal(a.getSnapshot().error, null); assert.equal(b.getSnapshot().error, null, 'supersession cancellation is not a visible read error')
  requests[1].resolve(ok({ rows: [current('A'), current('B')] })); await settle(); await h.tick()
  assert.equal(a.getSnapshot().status, 'ready'); assert.equal(b.getSnapshot().status, 'ready')
})

test('foreground restoration merges a timely in-flight summary until explicit invalidation', async t => {
  const h = harness(), requests = []
  const scheduler = h.scheduler((request, signal) => new Promise(resolve => {
    requests.push({ request, signal, resolve })
    signal.addEventListener('abort', () => resolve({ ok: false, error: { code: 'gateway/cancelled', message: 'cancelled' } }), { once: true })
  }))
  t.after(() => scheduler.dispose())
  const a = scheduler.observe('A'), release = a.retain('foreground'); t.after(release)
  await h.tick()
  for (let i = 0; i < 2; i++) { await h.visibility('hidden'); await h.visibility('visible'); await h.tick() }
  assert.equal(requests[0].signal.aborted, false, 'visibility alone does not invalidate a timely input request')
  assert.equal(requests.length, 1, 'resuming twice merges the same request')
  requests[0].resolve(ok({ rows: [current('A')] })); await settle(); await h.tick()
  assert.equal(a.getSnapshot().status, 'ready')
  await h.tick(5000); assert.equal(requests.length, 2)
  scheduler.refresh('A', true)
  assert.equal(requests[1].signal.aborted, true, 'explicit invalidation still sends cancellation')
  await settle(); await h.tick(); assert.equal(requests.length, 3)
  assert.equal(a.getSnapshot().status, 'unknown')
  assert.equal(a.getSnapshot().error, null, 'native gateway cancellation is not presented as a read failure')
  assert.equal(Object.hasOwn(requests[2].request.sessions[0], 'version'), false, 'explicit invalidation drops the previous authorized baseline')
})

test('visible input uses a spare slot instead of waiting for unrelated members of its hidden batch', async t => {
  const h = harness(), requests = [], scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  t.after(() => scheduler.dispose())
  await h.visibility('hidden')
  const input = scheduler.observe('input'), list = scheduler.observe('list')
  t.after(input.retain('foreground')); t.after(list.retain())
  await h.tick()
  assert.deepEqual(Array.from(requests[0].request.sessions, row => row.sessionId), ['input', 'list'])
  await h.visibility('visible'); await h.tick()
  assert.equal(requests.length, 2, 'visible input is not logically stuck behind its background batch')
  assert.deepEqual(Array.from(requests[1].request.sessions, row => row.sessionId), ['input'])
  assert.equal(requests[0].signal.aborted, false, 'list readers still need their physical batch')
  requests[1].resolve(ok({ rows: [{ ...current('input'), summary: summary('input', { inputSummary: true }) }] }))
  await settle(); await h.tick()
  assert.equal(input.getSnapshot().value.policy.display.inputSummary, true)
  assert.equal(list.getSnapshot().status, 'unknown')
  requests[0].resolve(ok({ rows: [{ sessionId: 'input', status: 'unavailable', reason: 'access-denied' }, current('list')] }))
  await settle(); await h.tick()
  assert.equal(input.getSnapshot().value.policy.display.inputSummary, true, 'the former generation cannot withdraw the newer confirmation')
  assert.equal(list.getSnapshot().status, 'ready')
  assert.equal(requests.length, 2)
})

test('visible input retries an expired hidden singleton without counting its transport as settled', async t => {
  const h = harness(), requests = [], scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  t.after(() => scheduler.dispose())
  await h.visibility('hidden')
  const input = scheduler.observe('input'); t.after(input.retain('foreground'))
  await h.tick(); assert.equal(requests.length, 1)
  h.advance(10_001) // resume after the physical deadline, before a suspended timer runs
  await h.visibility('visible'); await h.tick()
  assert.equal(requests[0].signal.aborted, true)
  assert.equal(requests.length, 2, 'the foreground recovery uses the spare slot despite the expired transport')
  assert.equal(requests[1].request.sessions[0].sessionId, 'input')
  assert.match(input.getSnapshot().error, /timed out/)
  const list = scheduler.observe('list'); t.after(list.retain())
  await h.tick(); assert.equal(requests.length, 2, 'abort alone has not opened a third physical slot')
  requests[0].resolve(ok({ rows: [current('input')] })); await settle(); await h.tick()
  assert.equal(input.getSnapshot().status, 'unknown', 'the expired response cannot restore input')
  assert.equal(requests.length, 3, 'actual settlement makes one slot available')
  assert.equal(requests[2].request.sessions[0].sessionId, 'list')
  requests[1].resolve(ok({ rows: [current('input')] })); await settle(); await h.tick()
  assert.equal(input.getSnapshot().status, 'ready')
})

test('visibility recovery does not show a confirmation beyond its visible lifetime', async t => {
  const h = harness(), requests = [], scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  t.after(() => scheduler.dispose())
  const input = scheduler.observe('input'); t.after(input.retain('foreground'))
  await h.tick()
  requests[0].resolve(ok({ rows: [current('input')] })); await settle(); await h.tick()
  assert.equal(input.getSnapshot().status, 'ready')
  await h.visibility('hidden'); await h.tick(15_001)
  assert.equal(requests.length, 1, 'hidden polling keeps its existing slow interval')
  await h.visibility('visible')
  assert.match(input.getSnapshot().error, /confirmation expired/, 'hidden cadence does not extend the foreground authorization')
  await h.tick()
  assert.equal(requests.length, 2)
  assert.equal(Object.hasOwn(requests[1].request.sessions[0], 'version'), false)
})

test('whole-batch supersession preserves both physical slots until abort-ignoring transports settle', async t => {
  const h = harness(), requests = [], scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  t.after(() => scheduler.dispose())
  for (let i = 0; i < 65; i++) scheduler.observe('s' + i).retain()
  await h.tick(); assert.equal(requests.length, 2)
  scheduler.refresh(); assert(requests.every(row => row.signal.aborted))
  await h.tick(5000); assert.equal(requests.length, 2, 'abort must not prematurely release a physical concurrency slot')
  requests[0].resolve(ok({ rows: requests[0].request.sessions.map(row => current(row.sessionId)) })); await settle(); await h.tick()
  assert.equal(requests.length, 3, 'settlement releases exactly one of the two occupied slots')
  assert.equal(scheduler.observe('s0').getSnapshot().status, 'unknown', 'the settled superseded reply remains generation-fenced')
  assert.equal(scheduler.observe('s0').getSnapshot().error, null)
  assert.equal(requests[2].signal.aborted, false)
})

test('unchanged reuses only its requested matching current version without publishing a cloned snapshot', async t => {
  const h = harness(), requests = []; let mode = 'current'
  const scheduler = h.scheduler(request => { requests.push(request); return ok({ rows: mode === 'current' ? [current('A')] : [{ sessionId: 'A', status: 'unchanged', version: mode === 'wrong' ? 'b'.repeat(64) : version }] }) })
  t.after(() => scheduler.dispose())
  const a = scheduler.observe('A'), release = a.retain(); t.after(release)
  await h.tick(); const ready = a.getSnapshot()
  assert.equal(ready.status, 'ready')
  mode = 'unchanged'; await h.tick(5000)
  assert.equal(requests[1].sessions[0].version, version)
  assert.equal(a.getSnapshot(), ready, 'unchanged retains the exact validated state object')
  mode = 'wrong'; await h.tick(5000)
  assert.equal(a.getSnapshot().status, 'unknown'); assert.match(a.getSnapshot().error, /matching current base/)
  mode = 'unchanged'; await h.tick(5000)
  assert.equal(Object.hasOwn(requests[3].sessions[0], 'version'), false, 'no validated base is sent after invalidation')
  assert.equal(a.getSnapshot().status, 'unknown')
})

for (const order of ['timer-first', 'receipt-first']) test('one timely matching unchanged after expiry immediately obtains a shared current read: ' + order, async t => {
  const h = harness(), requests = []
  const scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  const a = scheduler.observe('A'), b = scheduler.observe('A')
  t.after(a.retain()); t.after(b.retain()); t.after(() => scheduler.dispose())
  await h.tick(); requests[0].resolve(ok({ rows: [current('A')] })); await settle()
  assert.equal(a.getSnapshot().status, 'ready')
  h.advance(8000); await h.tick() // The refresh was due at 5 s, but did not dispatch until 8 s.
  assert.equal(requests.length, 2); assert.equal(requests[1].request.sessions[0].version, version)
  if (order === 'timer-first') await h.tick(7000)
  else h.advance(7000)
  assert.equal(a.getSnapshot().status, 'unknown', 'old authorization expires at 15 s while the new request is still live')
  assert.equal(b.getSnapshot(), a.getSnapshot()); assert.match(a.getSnapshot().error, /confirmation expired/)
  h.advance(200)
  requests[1].resolve(ok({ rows: [{ sessionId: 'A', status: 'unchanged', version }] })); await settle(); await h.tick()
  assert.equal(requests.length, 3, 'no additional five-second wait after a legal unchanged without its base')
  assert.deepEqual(JSON.parse(JSON.stringify(requests[2].request.sessions)), [{ sessionId: 'A' }])
  assert.match(a.getSnapshot().error, /confirmation expired/, 'no prior bodies or extra error are published during the recovery read')
  requests[2].resolve(ok({ rows: [current('A')] })); await settle(); await h.tick()
  assert.equal(a.getSnapshot().status, 'ready'); assert.equal(b.getSnapshot(), a.getSnapshot())
  assert.equal(requests.length, 3); assert.equal(h.timers.size, 1)
})

test('the delayed foreground input does not send a conditional version without a full request budget', async t => {
  const h = harness(), requests = []
  const scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  const a = scheduler.observe('A'); t.after(a.retain('foreground')); t.after(() => scheduler.dispose())
  await h.tick(); requests[0].resolve(ok({ rows: [current('A')] })); await settle()
  assert.equal(a.getSnapshot().status, 'ready')
  h.advance(8000); await h.tick()
  assert.deepEqual(JSON.parse(JSON.stringify(requests[1].request.sessions)), [{ sessionId: 'A' }], 'the 10 s request deadline would outlive the 7 s confirmation left at dispatch')
  await h.tick(7000); assert.equal(a.getSnapshot().status, 'unknown'); assert.match(a.getSnapshot().error, /confirmation expired/)
  await h.tick(200); requests[1].resolve(ok({ rows: [current('A')] })); await settle(); await h.tick()
  const recovered = a.getSnapshot(); assert.equal(recovered.status, 'ready'); assert.equal(requests.length, 2)
  await h.tick(5000)
  assert.equal(requests[2].request.sessions[0].version, version, 'a normal on-time poll keeps the bandwidth hint')
  h.advance(9900); requests[2].resolve(ok({ rows: [{ sessionId: 'A', status: 'unchanged', version }] })); await settle(); await h.tick()
  assert.equal(a.getSnapshot(), recovered, 'a matching unchanged 100 ms before the confirmation deadline preserves the exact snapshot')
  assert.equal(requests.length, 3); assert.equal(h.timers.size, 1)
})

for (const [name, receiptAt, result, error] of [
  ['wrong version', 15_200, ok({ rows: [{ sessionId: 'A', status: 'unchanged', version: 'b'.repeat(64) }] }), /matching current base/],
  ['revocation', 15_200, ok({ rows: [{ sessionId: 'A', status: 'unavailable', reason: 'access denied' }] }), /access denied/],
  ['transport error', 15_200, { ok: false, error: { code: 'gateway/unavailable', message: 'offline' } }],
  ['true request timeout', 18_001, ok({ rows: [{ sessionId: 'A', status: 'unchanged', version }] }), /confirmation expired/],
]) test('an expired conditional read does not fast-retry after ' + name, async t => {
  const h = harness(), requests = []
  const scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  t.after(() => scheduler.dispose())
  const a = scheduler.observe('A'); t.after(a.retain())
  await h.tick(); requests[0].resolve(ok({ rows: [current('A')] })); await settle()
  h.advance(8000); await h.tick()
  assert.equal(requests[1].request.sessions[0].version, version)
  await h.tick(receiptAt - 8000)
  requests[1].resolve(result); await settle(); await h.tick()
  const view = a.getSnapshot(); assert.equal(view.status, 'unknown'); assert(view.error)
  if (error) assert.match(view.error, error)
  assert.equal(requests[1].signal.aborted, name === 'true request timeout')
  assert.equal(requests.length, 2, 'ordinary failures do not schedule the special retry')
  const elapsedSinceFailure = name === 'true request timeout' ? 1 : 0
  await h.tick(4999 - elapsedSinceFailure); assert.equal(requests.length, 2)
  await h.tick(1); assert.equal(requests.length, 3)
  assert.deepEqual(JSON.parse(JSON.stringify(requests[2].request.sessions)), [{ sessionId: 'A' }])
})

test('a failed unconditional recovery does not start a loop of immediate retries', async t => {
  const h = harness(), requests = []
  const scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  t.after(() => scheduler.dispose())
  const a = scheduler.observe('A'); t.after(a.retain())
  await h.tick(); requests[0].resolve(ok({ rows: [current('A')] })); await settle()
  h.advance(8000); await h.tick(); await h.tick(7200)
  const unchanged = ok({ rows: [{ sessionId: 'A', status: 'unchanged', version }] })
  requests[1].resolve(unchanged); await settle(); await h.tick()
  assert.equal(requests.length, 3); assert.equal(Object.hasOwn(requests[2].request.sessions[0], 'version'), false)
  requests[2].resolve(unchanged); await settle(); await h.tick()
  assert.match(a.getSnapshot().error, /matching current base/)
  await h.tick(4999); assert.equal(requests.length, 3)
  await h.tick(1); assert.equal(requests.length, 4)
})

test('summary errors back off exponentially at sixty seconds, hidden at thirty seconds, and restore once', async t => {
  const h = harness(), calls = []; let failing = true
  const scheduler = h.scheduler(() => { calls.push(h.now()); return failing ? { ok: false, error: { code: 'gateway/unavailable', message: 'offline' } } : ok({ rows: [current('A')] }) })
  t.after(() => scheduler.dispose())
  const a = scheduler.observe('A'), release = a.retain(); t.after(release)
  await h.tick(); assert.equal(a.getSnapshot().status, 'unknown')
  await h.tick(4999); assert.equal(calls.length, 1)
  for (const delay of [1, 10_000, 20_000, 40_000, 60_000]) await h.tick(delay)
  assert.deepEqual(calls, [1000, 6000, 16000, 36000, 76000, 136000])
  failing = false; await h.tick(60_000); assert.equal(a.getSnapshot().status, 'ready')
  await h.visibility('hidden'); await h.tick(29_999); assert.equal(calls.length, 7)
  await h.tick(1); assert.equal(calls.length, 8)
  await h.visibility('visible'); await h.tick(); assert.equal(calls.length, 9)
  await h.visibility('visible'); await h.tick(); assert.equal(calls.length, 9)
  await h.tick(5000); assert.equal(calls.length, 10, 'successful recovery resets the normal cadence')
})

for (const [name, reply] of [
  ['missing row', () => ({ rows: [] })],
  ['duplicate row', () => ({ rows: [current('A'), current('A')] })],
  ['unrequested row', () => ({ rows: [current('B')] })],
  ['cross-session summary', () => ({ rows: [{ ...current('A'), summary: summary('B') }] })],
  ['unchanged without base', () => ({ rows: [{ sessionId: 'A', status: 'unchanged', version }] })],
  ['oversize batch', () => ({ rows: [{ ...current('A'), summary: { ...summary('A'), caller: { kind: 'user', principalId: 'x'.repeat(300_000), sessionId: null } } }] })],
]) test('untrusted summary stays unknown: ' + name, async t => {
  const h = harness(), scheduler = h.scheduler(() => ok(reply()))
  t.after(() => scheduler.dispose())
  const a = scheduler.observe('A'), release = a.retain(); t.after(release)
  await h.tick(); assert.equal(a.getSnapshot().status, 'unknown'); assert.equal(a.getSnapshot().value, null); assert(a.getSnapshot().error)
})

for (const order of ['reply-first', 'timer-first']) test('summary deadline is enforced at read and settlement in ' + order + ' order', async t => {
  const h = harness(), requests = [], published = []
  const scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  t.after(() => scheduler.dispose())
  const a = scheduler.observe('A'); t.after(a.retain()); t.after(a.subscribe(() => { published.push(a.getSnapshot()) }))
  await h.tick(); assert.equal(requests.length, 1)
  requests[0].resolve(ok({ rows: [current('A')] })); await settle()
  assert.equal(a.getSnapshot().status, 'ready')
  await h.tick(5000); assert.equal(requests.length, 2); published.length = 0
  h.advance(10_001) // Advance the observable clock without running a queued timer.
  if (order === 'timer-first') {
    assert.equal(a.getSnapshot().status, 'unknown', 'render cannot read old counts while the timeout callback is still queued')
    await h.tick()
  }
  requests[1].resolve(ok({ rows: [current('A')] })); await settle()
  assert.equal(a.getSnapshot().status, 'unknown', 'a legal but late receipt cannot publish a ready summary')
  assert.equal(a.getSnapshot().value, null); assert.match(a.getSnapshot().error, /timed out/)
  assert.equal(published.length, 1, 'only one expiry is published, with no transient ready frame')
  assert.equal(published[0].status, 'unknown')
  assert.equal(requests[1].signal.aborted, true)
  await h.tick(5000); assert.equal(requests.length, 3)
  assert.deepEqual(JSON.parse(JSON.stringify(requests[2].request.sessions)), [{ sessionId: 'A' }], 'the next read cannot use the timed-out baseline')
  requests[2].resolve(ok({ rows: [current('A')] })); await settle()
  assert.equal(a.getSnapshot().status, 'ready')
})

test('a superseded pending poll clears stale ready data and its known version at the attached flight deadline', async t => {
  const h = harness(), requests = []
  const scheduler = h.scheduler((request, signal) => {
    if (requests.length === 0) { requests.push({ request, signal }); return ok({ rows: [current('A')] }) }
    return new Promise(resolve => requests.push({ request, signal, resolve }))
  })
  t.after(() => scheduler.dispose())
  const a = scheduler.observe('A'), release = a.retain(); t.after(release)
  await h.tick(); assert.equal(a.getSnapshot().status, 'ready')
  await h.tick(5000); assert.equal(requests[1].request.sessions[0].version, version)
  scheduler.refresh('A'); assert.equal(requests[1].signal.aborted, true)
  assert.equal(a.getSnapshot().status, 'ready', 'last confirmation may remain while a real read is still pending')
  await h.tick(10_000)
  assert.equal(a.getSnapshot().status, 'unknown', 'deadline invalidates the attached holder even though refresh changed its generation')
  assert.equal(a.getSnapshot().value, null); assert.match(a.getSnapshot().error, /timed out/)
  assert.equal(requests.length, 2, 'an ignored abort still occupies its physical slot until settlement')
  requests[1].resolve(ok({ rows: [current('A')] })); await settle(); await h.tick()
  assert.equal(a.getSnapshot().status, 'unknown', 'a late expired reply cannot restore stale ready data')
  await h.tick(5000); assert.equal(requests.length, 3)
  assert.equal(Object.hasOwn(requests[2].request.sessions[0], 'version'), false, 'the timeout removed the old conditional baseline')
  requests[2].resolve(ok({ rows: [current('A')] })); await settle(); await h.tick()
  assert.equal(a.getSnapshot().status, 'ready')
})

for (const target of ['A', undefined]) test('a real transport failure clears attached ready data after ' + (target === undefined ? 'whole-batch' : 'partial') + ' supersession', async t => {
  const h = harness(), requests = []
  const scheduler = h.scheduler((request, signal) => {
    if (requests.length === 0) { requests.push({ request, signal }); return ok({ rows: [current('A'), current('B')] }) }
    return new Promise(resolve => requests.push({ request, signal, resolve }))
  })
  t.after(() => scheduler.dispose())
  const a = scheduler.observe('A'), b = scheduler.observe('B'), releaseA = a.retain(), releaseB = b.retain()
  t.after(() => { releaseA(); releaseB() })
  await h.tick(); assert.equal(a.getSnapshot().status, 'ready'); assert.equal(b.getSnapshot().status, 'ready')
  await h.tick(5000); scheduler.refresh(target)
  requests[1].resolve({ ok: false, error: { code: 'gateway/unavailable', message: 'wire is unavailable' } }); await settle()
  assert.equal(a.getSnapshot().status, 'unknown', 'a superseded generation must not keep a ready state after its attached transport really fails')
  assert.equal(b.getSnapshot().status, 'unknown')
  assert(a.getSnapshot().error); assert(b.getSnapshot().error)
  await h.tick(5000)
  assert.equal(requests.length, 3)
  assert(requests[2].request.sessions.every(row => !Object.hasOwn(row, 'version')), 'real failure clears every attached conditional baseline')
  requests[2].resolve(ok({ rows: [current('A'), current('B')] })); await settle(); await h.tick()
  assert.equal(a.getSnapshot().status, 'ready'); assert.equal(b.getSnapshot().status, 'ready')
})

test('noncooperative timed-out transports cannot exceed two outstanding requests or publish late', async t => {
  const h = harness(), requests = [], scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  t.after(() => scheduler.dispose())
  for (let i = 0; i < 65; i++) scheduler.observe('s' + i).retain()
  await h.tick(); await h.tick(10_000)
  assert.equal(requests.length, 2); assert(requests.every(row => row.signal.aborted))
  await h.tick(60_000); assert.equal(requests.length, 2, 'timed-out promises still occupy the physical concurrency budget until settled')
  requests[0].resolve(ok({ rows: requests[0].request.sessions.map(row => current(row.sessionId)) })); await settle(); await h.tick()
  assert.equal(scheduler.observe('s0').getSnapshot().status, 'unknown')
  assert.equal(requests.length, 3)
})

test('a warm row waiting for both occupied slots expires once and gets a fair current read on settlement', async t => {
  const h = harness(), requests = []
  let park = false
  const reply = request => ok({ rows: request.sessions.map(row => current(row.sessionId)) })
  const scheduler = h.scheduler((request, signal) => {
    requests.push({ request, signal })
    return park ? new Promise(resolve => { requests.at(-1).resolve = resolve }) : reply(request)
  })
  t.after(() => scheduler.dispose())
  const rows = Array.from({ length: 65 }, (_, i) => scheduler.observe('s' + i))
  for (const row of rows) t.after(row.retain())
  const waiting = rows.at(-1), notifications = []
  await h.tick(); assert.equal(requests.length, 3); assert(rows.every(row => row.getSnapshot().status === 'ready'))
  t.after(waiting.subscribe(() => { notifications.push(waiting.getSnapshot()) }))
  park = true; await h.tick(5000); assert.equal(requests.length, 5)
  assert(requests.slice(3).every(({ request }) => request.sessions.length === 32 && request.sessions.every(row => row.sessionId !== 's64')))
  h.advance(10_001)
  assert.equal(waiting.getSnapshot().status, 'unknown', 'the waiting row has a deadline even without its own flight or a delivered timer')
  assert.equal(waiting.getSnapshot().value, null)
  await h.tick(60_000); assert.equal(requests.length, 5); assert.equal(notifications.length, 1)
  assert(rows.every(row => row.getSnapshot().status === 'unknown'))
  assert(requests.slice(3).every(row => row.signal.aborted)); assert.equal(h.timers.size, 0, 'expired waiters do not spin the timer while transport ignores cancellation')
  requests[3].resolve(reply(requests[3].request)); await settle(); await h.tick()
  assert.equal(requests.length, 6, 'one physical settlement releases exactly one slot')
  assert.deepEqual(JSON.parse(JSON.stringify(requests[5].request.sessions[0])), { sessionId: 's64' }, 'the overdue unsent row goes first without an expired conditional base')
  requests[5].resolve(reply(requests[5].request)); await settle()
  assert.equal(waiting.getSnapshot().status, 'ready'); assert.equal(notifications.length, 2)
})

for (const count of [1, 64, 65]) test(`one foreground Session has an isolated poll with ${count} warm holders`, async t => {
  const h = harness(), requests = []; let parked = false
  const reply = request => ok({ rows: request.sessions.map(row => current(row.sessionId)) })
  const scheduler = h.scheduler((request, signal) => {
    const call = { request, signal }; requests.push(call)
    return parked ? new Promise(resolve => { call.resolve = resolve }) : reply(request)
  })
  t.after(() => scheduler.dispose())
  const ids = Array.from({ length: count }, (_, i) => 's' + i), selected = ids.at(-1)
  for (const id of ids) t.after(scheduler.observe(id).retain())
  await h.tick(); const start = requests.length; assert.equal(start, Math.ceil(count / 32))
  const input = scheduler.observe(selected), view = input.getSnapshot(); assert.equal(view.status, 'ready')
  const releaseInput = input.retain('foreground')
  t.after(scheduler.observe(selected).retain('foreground')); releaseInput()
  parked = true; await h.tick(5000)
  const poll = requests[start]
  assert.deepEqual(JSON.parse(JSON.stringify(poll.request.sessions)), [{ sessionId: selected, version }])
  assert.equal(requests.length - start, count === 1 ? 1 : 2, 'a slow list batch can occupy the other slot')
  assert(requests.slice(start + 1).every(({ request }) => request.sessions.length === 32 && request.sessions.every(row => row.sessionId !== selected)))
  poll.resolve(ok({ rows: [{ sessionId: selected, status: 'unchanged', version }] })); await settle(); await h.tick()
  assert.equal(input.getSnapshot(), view); assert.equal(h.timers.size, 1)
  assert.deepEqual(requests.slice(start).map(({ request }) => request.sessions.length), count === 1 ? [1] : [1, 32, count - 33])
  assert.equal(requests.slice(start).flatMap(({ request }) => request.sessions).filter(row => row.sessionId === selected).length, 1, 'all holders of one Session share the foreground poll')
})

test('a newly foreground due Session takes the next free slot and yields the next contested turn to the list', async t => {
  const h = harness(), requests = []; let parked = false
  const reply = request => ok({ rows: request.sessions.map(row => current(row.sessionId)) })
  const scheduler = h.scheduler((request, signal) => {
    const call = { request, signal }; requests.push(call)
    return parked ? new Promise(resolve => { call.resolve = resolve }) : reply(request)
  })
  t.after(() => scheduler.dispose())
  for (let i = 0; i < 65; i++) t.after(scheduler.observe('s' + i).retain())
  await h.tick(); assert.equal(requests.length, 3)
  parked = true; await h.tick(5000); assert.equal(requests.length, 5)
  const input = scheduler.observe('s64'); t.after(input.retain('foreground'))
  scheduler.refresh('s0'); await h.tick()
  assert.equal(requests.length, 5, 'priority does not steal either occupied physical slot')
  assert(requests.slice(3).every(({ signal }) => !signal.aborted), 'priority does not split or replace an in-flight list batch')
  requests[3].resolve(reply(requests[3].request)); await settle(); await h.tick()
  assert.equal(requests.length, 6)
  assert.deepEqual(Array.from(requests[5].request.sessions, row => row.sessionId), ['s64'], 'a pending input is not put behind or into a slow list batch')
  input.refresh(); await h.tick()
  assert.equal(requests[5].signal.aborted, true); assert.equal(requests.length, 6, 'even the cancelled input still owns its slot until settlement')
  requests[5].resolve(reply(requests[5].request)); await settle(); await h.tick()
  assert.equal(requests.length, 7)
  assert.deepEqual(Array.from(requests[6].request.sessions, row => row.sessionId), ['s0'], 'a queued list Session has a turn despite another pending input read')
  requests[6].resolve(reply(requests[6].request)); await settle(); await h.tick()
  assert.equal(requests.length, 8)
  assert.deepEqual(Array.from(requests[7].request.sessions, row => row.sessionId), ['s64'])
  assert.equal(h.timers.size, 1)
})

for (const overlap of [false, true]) test('foreground handoff ' + (overlap ? 'keeps the list turn while a foreground seat remains' : 'does not inherit a list turn after the last foreground seat releases'), async t => {
  const h = harness(), requests = []; let parked = false
  const reply = request => ok({ rows: request.sessions.map(row => current(row.sessionId)) })
  const scheduler = h.scheduler((request, signal) => {
    const call = { request, signal }; requests.push(call)
    return parked ? new Promise(resolve => { call.resolve = resolve }) : reply(request)
  })
  t.after(() => scheduler.dispose())
  for (let i = 0; i < 65; i++) t.after(scheduler.observe('s' + i).retain())
  await h.tick(); assert.equal(requests.length, 3)
  parked = true; await h.tick(5000); assert.equal(requests.length, 5)
  const releaseFirst = scheduler.observe('activeA').retain('foreground'); t.after(releaseFirst)
  scheduler.refresh('s0'); await h.tick(); assert.equal(requests.length, 5)
  requests[3].resolve(reply(requests[3].request)); await settle(); await h.tick()
  assert.equal(requests.length, 6)
  assert.deepEqual(Array.from(requests[5].request.sessions, row => row.sessionId), ['activeA'])
  const next = scheduler.observe('s64')
  if (overlap) t.after(next.retain('foreground'))
  releaseFirst()
  if (!overlap) t.after(next.retain('foreground'))
  await h.tick(); assert.equal(requests.length, 6, 'aborting the first input does not free its physical slot')
  assert.equal(requests[5].signal.aborted, true)
  requests[5].resolve(reply(requests[5].request)); await settle(); await h.tick()
  assert.equal(requests.length, 7)
  assert.deepEqual(Array.from(requests[6].request.sessions, row => row.sessionId), overlap ? ['s0'] : ['s64'])
})

test('rapidly replacing the foreground Session still dispatches a queued list batch within three available slots', async t => {
  const h = harness(), requests = []; let parked = false
  const reply = request => ok({ rows: request.sessions.map(row => current(row.sessionId)) })
  const scheduler = h.scheduler((request, signal) => {
    const call = { request, signal }; requests.push(call)
    return parked ? new Promise(resolve => { call.resolve = resolve }) : reply(request)
  })
  t.after(() => scheduler.dispose())
  for (let i = 0; i < 65; i++) t.after(scheduler.observe('s' + i).retain())
  await h.tick(); assert.equal(requests.length, 3)
  parked = true; await h.tick(5000); assert.equal(requests.length, 5)
  let release = scheduler.observe('inputA').retain('foreground'); t.after(release)
  scheduler.refresh('s0')
  const dispatchAfter = async index => {
    requests[index].resolve(reply(requests[index].request)); await settle(); await h.tick()
    return Array.from(requests.at(-1).request.sessions, row => row.sessionId)
  }
  assert.deepEqual(await dispatchAfter(3), ['inputA'])
  for (const [id, call, expected] of [['inputB', 5, ['inputB']], ['inputC', 6, ['s64', 's0']]]) {
    release(); assert.equal(requests[call].signal.aborted, true)
    release = scheduler.observe(id).retain('foreground'); t.after(release)
    await h.tick(); assert.equal(requests.length, call + 1, 'a cancelled transport must actually settle before slot reuse')
    assert.deepEqual(await dispatchAfter(call), expected)
  }
  assert.deepEqual(await dispatchAfter(7), ['inputC'], 'input proceeds after the protected list turn')
})

test('one millisecond of poll jitter converts only the isolated input receipt to current', async t => {
  const measurements = []
  for (const jitterMs of [0, 1]) {
    const h = harness(), calls = []
    const scheduler = h.scheduler(request => {
      const reply = ok({ rows: request.sessions.map(row => row.version === version ? { sessionId: row.sessionId, status: 'unchanged', version } : current(row.sessionId)) })
      calls.push({ request, reply }); return reply
    })
    t.after(() => scheduler.dispose())
    for (let i = 0; i < 64; i++) t.after(scheduler.observe('s' + i).retain())
    t.after(scheduler.observe('s63').retain('foreground'))
    await h.tick(); assert.equal(calls.length, 3)
    h.advance(5000 + jitterMs); await h.tick()
    const poll = calls.slice(3), input = poll[0]
    assert.deepEqual(poll.map(call => call.request.sessions.length), [1, 32, 31])
    assert.equal(input.request.sessions[0].sessionId, 's63')
    assert.equal(input.request.sessions[0].version, jitterMs === 0 ? version : undefined)
    assert.equal(input.reply.value.rows[0].status, jitterMs === 0 ? 'unchanged' : 'current')
    assert(poll.slice(1).every(({ request, reply }) => request.sessions.every(row => row.version === version) && reply.value.rows.every(row => row.status === 'unchanged')))
    measurements.push({ jitterMs, rpc: poll.length, totalResponseBytes: poll.reduce((bytes, call) => bytes + Buffer.byteLength(JSON.stringify(call.reply)), 0),
      listResponseBytes: poll.slice(1).reduce((bytes, call) => bytes + Buffer.byteLength(JSON.stringify(call.reply)), 0) })
  }
  assert.equal(measurements[1].listResponseBytes, measurements[0].listResponseBytes)
  console.log('summary-input-jitter-matrix', JSON.stringify(measurements))
})

test('hiding groups input with list polls; returning visible restores priority until the last input seat releases', async t => {
  const h = harness(), requests = []
  const scheduler = h.scheduler(request => { requests.push(request); return ok({ rows: request.sessions.map(row => current(row.sessionId)) }) })
  t.after(() => scheduler.dispose())
  for (let i = 0; i < 64; i++) t.after(scheduler.observe('s' + i).retain())
  const releaseInput = scheduler.observe('s63').retain('foreground'); t.after(releaseInput)
  await h.tick()
  assert.deepEqual(requests.map(({ sessions }) => sessions.length), [1, 32, 31])
  await h.visibility('hidden'); await h.tick(29_999); assert.equal(requests.length, 3)
  await h.tick(1)
  assert.deepEqual(requests.slice(3).map(({ sessions }) => sessions.length), [32, 32], 'hidden polling keeps ordinary background batches and the slower cadence')
  await h.visibility('visible'); await h.tick()
  assert.deepEqual(requests.slice(5).map(({ sessions }) => sessions.length), [1, 32, 31])
  assert.equal(requests[5].sessions[0].sessionId, 's63'); assert.equal(h.timers.size, 1)
  releaseInput(); assert.equal(scheduler.observe('s63').getSnapshot().status, 'ready', 'the remaining list holder still shares the confirmed result')
  await h.tick(5000)
  assert.deepEqual(requests.slice(8).map(({ sessions }) => sessions.length), [32, 32])
  assert.equal(h.timers.size, 1)
})

test('summary injection handles allocate no entries and idle eviction never breaks later same-session sharing', async t => {
  const h = harness(), calls = [], scheduler = h.scheduler(request => { calls.push(request); return ok({ rows: request.sessions.map(row => current(row.sessionId)) }) })
  t.after(() => scheduler.dispose())
  const handles = Array.from({ length: 150 }, (_, i) => scheduler.observe('s' + i))
  assert.equal(scheduler.size, 0, 'unmounted native injected faces are only identity handles')
  const releases = handles.map(handle => handle.retain())
  await h.tick(); assert.equal(calls.length, 5)
  for (const release of releases) release()
  assert(scheduler.size <= 64); assert.equal(h.timers.size, 0)
  await h.tick(60_001)
  const releaseOld = handles[0].retain(), releaseNew = scheduler.observe('s0').retain()
  await h.tick(); assert.equal(calls.length, 6); assert.equal(calls[5].sessions.length, 1)
  assert.equal(handles[0].getSnapshot(), scheduler.observe('s0').getSnapshot())
  assert.equal(scheduler.size, 1, 'lazy TTL reclaims expired inactive metadata')
  releaseOld(); releaseNew()
})

test('coalesced refresh does not starve an unsent session behind a just-completed batch', async t => {
  const h = harness(), requests = [], scheduler = h.scheduler((request, signal) => new Promise(resolve => requests.push({ request, signal, resolve })))
  t.after(() => scheduler.dispose())
  for (let i = 0; i < 65; i++) scheduler.observe('s' + i).retain()
  await h.tick(); assert.equal(requests.length, 2)
  requests[0].resolve(ok({ rows: requests[0].request.sessions.map(row => current(row.sessionId)) })); await settle()
  scheduler.refresh(); scheduler.refresh(); await h.tick()
  assert.equal(requests.length, 3)
  assert(requests[2].request.sessions.some(row => row.sessionId === 's64'), 'an unsent holder takes precedence over the recently served sessions at an equal refresh deadline')
})

for (const appCount of [1, 2]) for (const holderCount of [0, 20, 150, 300]) {
  test('closed bundle scale: ' + appCount + ' independent app(s), ' + holderCount + ' mounted summary holders each', async t => {
    const apps = []
    for (let app = 0; app < appCount; app++) {
      const h = harness(), calls = []; let inFlight = 0, peak = 0
      const scheduler = h.scheduler(request => {
        inFlight++; peak = Math.max(peak, inFlight)
        const rows = request.sessions.map(row => row.version === version ? { sessionId: row.sessionId, status: 'unchanged', version } : current(row.sessionId))
        const response = ok({ rows })
        calls.push({ request: JSON.parse(JSON.stringify(request)), requestBytes: Buffer.byteLength(JSON.stringify(request)), responseBytes: Buffer.byteLength(JSON.stringify(response)) })
        return Promise.resolve(response).finally(() => { inFlight-- })
      })
      t.after(() => scheduler.dispose())
      const handles = Array.from({ length: holderCount }, (_, index) => scheduler.observe('s' + index))
      const releases = handles.map(handle => handle.retain())
      // A second UI contribution in the same app shares the same requested Session.
      if (holderCount > 0) releases.push(scheduler.observe('s0').retain())
      await h.tick()
      const snapshots = handles.map(handle => handle.getSnapshot())
      assert(snapshots.every(value => value.status === 'ready'))
      const startupCalls = calls.length, startup = calls.slice()
      assert.equal(startupCalls, Math.ceil(holderCount / 32))
      assert.equal(h.timers.size, holderCount === 0 ? 0 : 1)
      await h.tick(5000)
      assert.equal(calls.length - startupCalls, Math.ceil(holderCount / 32))
      assert(handles.every((handle, index) => handle.getSnapshot() === snapshots[index]), 'every unchanged response reuses its exact validated snapshot')
      assert(calls.slice(startupCalls).every(call => call.request.sessions.every(row => row.version === version)))
      assert(calls.every(call => call.request.sessions.length <= 32 && call.requestBytes <= 256 * 1024 && call.responseBytes <= 256 * 1024))
      assert(peak <= 2)
      const totals = rows => ({ rpc: rows.length, requestBytes: rows.reduce((sum, row) => sum + row.requestBytes, 0), responseBytes: rows.reduce((sum, row) => sum + row.responseBytes, 0) })
      apps.push({ app: app + 1, startup: totals(startup), steadyFiveSeconds: totals(calls.slice(startupCalls)), peakInFlight: peak, timers: h.timers.size })
      for (const release of releases) release()
      assert.equal(h.timers.size, 0)
    }
    assert.equal(apps.reduce((sum, app) => sum + app.startup.rpc, 0), appCount * Math.ceil(holderCount / 32), 'sharing is local to one app, never falsely global across browser clients')
    console.log('summary-scale-matrix', JSON.stringify({ appCount, mountedSummaryHoldersPerApp: holderCount, apps }))
  })
}
