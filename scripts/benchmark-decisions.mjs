// pnpm build && node scripts/benchmark-decisions.mjs [100|1000|10000]
// Local decision-map benchmark. Synthetic authoritative directory + memory CAS;
// no profile, filesystem watcher, Git, UI or model. Emits JSON Lines.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Session } from 'node:inspector/promises'
import { arch, availableParallelism, cpus, platform, release, totalmem } from 'node:os'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { setImmediate, setTimeout } from 'node:timers/promises'
import { openDecisionMap } from '../lib/controls/decision-map.js'
import { MemoryVersionedStorage } from '../lib/controls/versioned-storage.js'

const mapping = { workflowId: 'flow', source: 'docs/decisions', collection: { id: 'project', branch: 'main' } }
const pending = 8, months = 24, readers = 8, repeats = 30
const report = data => console.log(JSON.stringify(data))
const now = () => performance.now()
const range = n => Array.from({ length: n }, (_, i) => i)

// Interleave months so even small batches touch old and new directories.
function member(i) {
  const month = new Date(Date.UTC(2023, i % months, 1)).toISOString().slice(0, 7)
  const number = String(1 + Math.floor(i / months)).padStart(4, '0')
  const id = `DEC-${month.replace('-', '')}01-${number}`
  const at = `${month}-01T00:00:00Z`
  const events = [`  - {kind: proposed, ref: p1, at: "${at}"}`]
  if (i >= pending) events.push('  - {kind: resolved, target: p1, at: "2025-01-01T00:00:00Z", sourceRef: reply, answer: Yes}')
  return { id, path: `${month}/${id}.yaml`, events,
    text() {
      return ['schema: 1', `id: ${id}`, `revision: ${events.length}`, 'questionRevision: 1', `createdAt: "${at}"`,
        'addressee: user', `question: Enable report ${i}?`, 'events:', ...events].join('\n')
    } }
}

function directory(size, controller) {
  const members = range(size).map(member)
  const files = new Map(members.map(m => [`${mapping.source}/${m.path}`, m.text()]))
  const root = '/project'
  let generation = 0, delta = []
  const token = () => String(generation)
  const dir = {
    members, mode: 'available',
    change(indices, event) {
      delta = indices.map(i => {
        const m = members[i]
        m.events.push(`  - {${event(i)}}`)
        files.set(`${mapping.source}/${m.path}`, m.text())
        return m.path
      })
      generation++
    },
    async cut(_, spec, signal, previous) {
      signal.throwIfAborted()
      const { io } = dir
      io.cuts++
      if (previous === undefined) io.withoutPrevious++
      if (dir.mode === 'lost' || dir.mode === 'denied') throw new Error(dir.mode)
      const current = token()
      const full = previous === undefined || previous !== current && previous !== String(generation - 1)
      const names = full ? members.map(m => m.path) : previous === current ? [] : delta.slice()
      if (full) io.enumerations++
      io.memberNames += names.length
      for (const name of names) io.nameBytes += Buffer.byteLength(name)
      return { root, identity: spec.collection.branch, token: current, ...(full ? { files: names } : { changed: names }),
        async verify(check) {
          check.throwIfAborted()
          io.verifications++
          if (dir.mode === 'revoke') dir.mode = 'denied'
          return dir.mode !== 'denied' && dir.mode !== 'lost' && token() === current
        } }
    },
    async read(_, path, signal) {
      signal.throwIfAborted()
      const text = files.get(path)
      dir.paths.add(path)
      dir.io.reads++
      dir.io.bytes += Buffer.byteLength(text)
      if (dir.mode === 'cancel') {
        controller.abort(new Error('cancel in-flight member read'))
        await setImmediate() // The already-started source returns late.
      }
      return { root, text }
    },
  }
  return dir
}

// Count calls to the actual locked YAML API, not a proxy inferred from I/O.
// Separate replay: precise coverage changes V8 optimization, so time first.
async function yamlCalls(session) {
  const { result } = await session.post('Profiler.takePreciseCoverage')
  return result.filter(script => script.url.endsWith('/yaml/dist/public-api.js'))
    .flatMap(script => script.functions).filter(fn => fn.functionName === 'parseDocument')
    .reduce((count, fn) => count + fn.ranges[0].count, 0)
}

function percentiles(samples) {
  if (!samples.length) return null
  samples.sort((a, b) => a - b)
  const at = q => samples[Math.ceil(samples.length * q) - 1]
  return { n: samples.length, p50: at(0.50), p95: at(0.95), max: at(1) }
}

// Linux ru_maxrss can retain the launcher’s pre-exec peak. VmHWM covers
// this process image, not just the current phase. Pass one size for isolation.
function peakRssKiB() {
  const status = readFileSync('/proc/self/status', 'utf8')
  return Number(/^VmHWM:\s+(\d+)\s+kB$/m.exec(status)[1])
}

// Queue = ready to dispatch on the next event-loop turn. Display = ready
// to resolved view (including queue), not painting or a DSH runtime queue.
async function measure(action) {
  const queue = [], complete = []
  async function request(fn, count = 1) {
    const ready = now()
    await setImmediate()
    return Promise.all(range(count).map(async () => {
      queue.push(now() - ready)
      try { return await fn() } finally { complete.push(now() - ready) }
    }))
  }
  const lag = monitorEventLoopDelay({ resolution: 1 })
  lag.enable()
  await setTimeout(2) // Arm before synchronous work. Drain one tick after it.
  lag.reset()
  const before = process.memoryUsage(), start = now(), cpu = process.cpuUsage()
  try {
    await action(request)
    const elapsedMs = now() - start, { user, system } = process.cpuUsage(cpu), after = process.memoryUsage()
    await setTimeout(2)
    return { elapsedMs, userUs: user, systemUs: system, rssBefore: before.rss, rssAfter: after.rss,
      heapBefore: before.heapUsed, heapAfter: after.heapUsed, processPeakRssKiB: peakRssKiB(),
      queueMs: percentiles(queue), completeMs: percentiles(complete),
      eventLoopDelayMs: lag.count ? { n: lag.count, p50: lag.percentile(50) / 1e6, p95: lag.percentile(95) / 1e6, max: lag.max / 1e6 } : null }
  } finally { lag.disable() }
}

async function benchmark(size, session) {
  const pass = session ? 'coverage' : 'timing'
  const instance = { controlWorkspaceId: `${pass}-${size}`, instrumentInstanceId: 'bench', ownerSessionId: 'owner' }
  const controller = new AbortController(), dir = directory(size, controller)
  const stores = new Map()
  async function open(name, parse) {
    if (!stores.has(name)) stores.set(name, new MemoryVersionedStorage(parse))
    return stores.get(name)
  }
  let map, observed
  const all = range(size), initial = range(pending), reopened = initial.map(i => i + pending)
  const snapshot = (view, indices, firstStatus) => {
    observed = { pending: view.pending, status: view.sources[0].status }
    assert.equal(view.pending, indices.length)
    assert.equal(view.sources[0].status, 'current')
    assert.deepEqual(view.rows.map(r => r.decisionId).sort(), indices.map(i => dir.members[i].id).sort())
    assert.equal(view.rows.find(r => r.decisionId === dir.members[indices[0]].id).value.status, firstStatus)
  }
  function unknown(view) {
    observed = { pending: view.pending, status: view.sources[0].status }
    assert.equal(view.pending, null)
    assert.notEqual(view.sources[0].status, 'current')
    assert.deepEqual(view.rows, [])
  }
  const totals = { enumerations: 0, reads: 0, bytes: 0, userUs: 0, systemUs: 0, elapsedMs: 0 }
  async function phase(name, indices, action, exactParses = indices.length) {
    dir.paths = new Set()
    observed = undefined
    dir.io = { cuts: 0, withoutPrevious: 0, verifications: 0, enumerations: 0, memberNames: 0, nameBytes: 0, reads: 0, bytes: 0 }
    const metrics = await measure(action)
    const io = { ...dir.io, duplicateReads: dir.io.reads - dir.paths.size }
    const parses = session ? await yamlCalls(session) : undefined
    report({ size, pass, name, ...observed, ...io, ...(session ? { parses } : metrics) })
    for (const key of Object.keys(totals)) totals[key] += io[key] ?? metrics[key]
    assert.equal(io.reads, indices.length, `${name}: body reads`)
    assert.equal(io.duplicateReads, 0, `${name}: duplicate member work`)
    assert.ok(indices.every(i => dir.paths.has(`${mapping.source}/${dir.members[i].path}`)), `${name}: unrelated reads`)
    if (indices !== all) assert.equal(io.enumerations, 0, `${name}: unexpected enumeration`)
    if (session && exactParses !== null) assert.equal(parses, exactParses, `${name}: YAML parses`)
    if (session) assert.ok(parses <= io.reads, `${name}: unrelated YAML parses`)
    return io
  }

  const bind = await phase('cold-bind', all, async request => {
    await request(async () => {
      map = await openDecisionMap(instance, open, dir.read, controller.signal, dir.cut)
      await map.apply({ action: 'map', operationId: 'bind', mapping, expectedRevision: 0 }, async () => {})
    })
  })
  assert.equal(bind.enumerations, 1)
  const peer = { ...instance, ownerSessionId: 'peer', instrumentInstanceId: 'peer' }
  const peerMap = () => openDecisionMap(peer, open, dir.read, controller.signal, dir.cut)
  await phase('independent-bind', all, async request => {
    await request(async () => (await peerMap()).apply({action:'map',operationId:'peer-bind',mapping,expectedRevision:0},async()=>{}))
  })
  map = await openDecisionMap(instance, open, dir.read, controller.signal, dir.cut)
  const hot = await phase('unchanged', [], async request => {
    for (let i = 0; i < repeats; i++) snapshot((await request(() => map.view()))[0], initial, 'proposed')
  })
  assert.equal(hot.memberNames, 0)
  const idle = await phase('idle-100ms', [], async () => setTimeout(100))
  assert.equal(idle.cuts, 0)
  await phase('concurrent-hot', [], async request => {
    for (const view of await request(() => map.view(), readers)) snapshot(view, initial, 'proposed')
  })
  // Same-cut full read is the control for incremental reads. Directory ports
  // may issue a cut per caller; full body work must be shared.
  const full = await phase('concurrent-recheck', all, async request => {
    for (const view of await request(() => map.view(true), readers)) snapshot(view, initial, 'proposed')
  }, null)
  assert.equal(full.enumerations, full.cuts)
  assert.equal(full.withoutPrevious, full.cuts)
  const partial = target => `kind: partial, target: ${target}, at: "2025-03-01T00:00:00Z", sourceRef: part, answer: A, remaining: B`
  dir.change([0], () => partial('p1'))
  await phase('one-partial', [0], async request => {
    snapshot((await request(() => map.view()))[0], initial, 'partial')
  })
  await phase('second-reader-one-partial', [0], async request => {
    snapshot((await request(async () => (await peerMap()).view()))[0], initial, 'partial')
  })
  const batch = [...initial, ...reopened]
  dir.change(batch, i => i < pending
    ? 'kind: resolved, target: p1, at: "2025-04-01T00:00:00Z", sourceRef: final, answer: Yes'
    : 'kind: reopened, target: p1, at: "2025-02-01T00:00:00Z", sourceRef: correction, ref: p2')
  await phase('batch-close-reopen', batch, async request => {
    snapshot((await request(() => map.view()))[0], reopened, 'reopened')
  })

  dir.change([pending], () => partial('p2'))
  dir.mode = 'lost'
  await phase('lost-coverage', [], async request => unknown((await request(() => map.view()))[0]))
  dir.mode = 'available'
  const recovery = await phase('recover-full', all, async request => {
    snapshot((await request(() => map.view(true)))[0], reopened, 'partial')
  }, null)
  assert.equal(recovery.enumerations, 1)
  assert.equal(recovery.withoutPrevious, 1)
  dir.mode = 'revoke'
  const revoked = await phase('revoke-at-verify', [], async request => unknown((await request(() => map.view()))[0]))
  assert.ok(revoked.verifications > 0)
  await phase('denied', [], async request => unknown((await request(() => map.view()))[0]))
  dir.mode = 'available'
  await phase('reauthorize', all, async request => {
    snapshot((await request(() => map.view(true)))[0], reopened, 'partial')
  }, null)
  dir.change([pending + 1], () => partial('p2'))
  dir.mode = 'cancel'
  await phase('cancel-in-flight', [pending + 1], async request => {
    await assert.rejects(request(() => map.view()), reason => controller.signal.aborted && reason === controller.signal.reason)
  }, null)
  if (!session) report({ size, pass, name: 'measured-total-including-rechecks', ...totals })
}

const sizes = [100, 1000, 10000]
const args = process.argv.slice(2)
assert.ok(!args.length || args.length === 1 && sizes.map(String).includes(args[0]), 'expected 100, 1000 or 10000')
const selected = args.length ? [Number(args[0])] : sizes
report({ scope: 'openDecisionMap; synthetic memory cuts, not disk, Git, DSH queues or GUI',
  metadata: 'memberNames and nameBytes count supplied relative names only, not stat calls',
  latency: 'queueMs: next-turn dispatch; completeMs: ready to view or receipt, including dispatch',
  node: process.version, os: platform(), release: release(), arch: arch(), cpu: cpus()[0]?.model,
  parallelism: availableParallelism(), memoryBytes: totalmem(), selected, months, pending, repeats, readers })
for (const size of selected) await benchmark(size)
const session = new Session()
session.connect()
try {
  await session.post('Profiler.enable')
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: false })
  for (const size of selected) await benchmark(size, session)
  await session.post('Profiler.stopPreciseCoverage')
} finally { session.disconnect() }
