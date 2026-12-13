// Usage after building candidate lib in an isolated checkout:
// DSH_CONTROLS_HOST_ROOT="$DSH_INSTALL_DIR" node --expose-gc tests/fixtures/storage-cost-probe.mjs
// Optional tags: windows, windows_hot, windows_checkpoint, runtime_bindings, history, instruments.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDomainInstrumentStorage } from '../../lib/controls/instrument-storage.js'
import { parseInstrumentDocument } from '../../lib/controls/instrument-state.js'
import { parseHistoryDocument } from '../../lib/controls/history.js'
import { parseRuntimeDocument } from '../../lib/controls/runtime-state.js'
import { createDomainVersionedStorage } from '../../lib/controls/versioned-storage.js'
import { createDomainWindowStorage, parseWindowDocument } from '../../lib/controls/windows.js'
import { author, body, historyRows, instance, runtimeBindings, windowCheckpoint, windowTickets } from './parser-work-fixtures.mjs'
import { loadStorageSdk } from './storage-sdk.mjs'

assert(process.env.DSH_CONTROLS_HOST_ROOT, 'set the exact SDK root')
assert(global.gc, 'run with --expose-gc')
const { DomainFacility, defineDomain, domainTable, JsonStorageBackend, z } = await loadStorageSdk(process.env.DSH_CONTROLS_HOST_ROOT)
const args = new Set(process.argv.slice(2))
const multi = (n, make) => Object.fromEntries(Array.from({ length: 32 }, (_, i) => ['instance-' + i, make(i, i === 0 ? 4 : n)]))
const rowAdapter = (create, table) => {
  const storage = create(table)
  return { read: () => storage.read('instance-0'), compareAndSwap: (...args) => storage.compareAndSwap('instance-0', ...args) }
}
const instrument = (i, n) => ({
  schemaVersion: 1, ...instance(i), revision: n,
  events: Array.from({ length: n }, (_, j) => ({
    revision: j + 1, recordedAt: 1, author: author(i),
    command: { operationId: 'op-' + j, expectedRevision: j, workflowId: 'flow',
      ...(j === 0 ? { action: 'put-workflow', value: { title: 'Synthetic', axes: [] } }
        : { action: 'put-decision', decisionId: 'decision-' + j % 16, value: { status: 'open', question: body(j), pending: true } }),
    },
  })),
})
const windows = {
  name: 'windows', rows: n => multi(n, windowTickets), parse: parseWindowDocument, wrap: table => rowAdapter(createDomainWindowStorage, table),
  next: prior => windowTickets(0, prior.revision + 1), sizes: [556],
}
const nextRevision = prior => ({ ...prior, revision: prior.revision + 1 })
const cases = [
  windows,
  { ...windows, name: 'windows_hot', rows: n => ({ 'instance-0': windowTickets(0, n) }), sizes: [1024] },
  { ...windows, name: 'windows_checkpoint', rows: n => ({ 'instance-0': windowCheckpoint(n) }), sizes: [1024],
    next: prior => {
      const { tickets, operations } = windowTickets(0, prior.tickets.length + 1)
      return { ...nextRevision(prior), tickets, operations: [{ ...operations.at(-1), revision: prior.revision + 1 }] }
    },
  },
  { name: 'runtime_bindings', rows: n => ({ state: runtimeBindings(n) }), parse: parseRuntimeDocument, next: nextRevision, sizes: [3800, 4850] },
  { name: 'history', rows: n => ({ state: historyRows(n) }), parse: parseHistoryDocument, next: nextRevision, sizes: [9100] },
  { name: 'instruments', rows: n => multi(n, instrument), parse: parseInstrumentDocument, wrap: table => rowAdapter(createDomainInstrumentStorage, table),
    next: prior => instrument(0, prior.revision + 1), sizes: [690] },
]
for (const arg of args) assert(cases.some(c => c.name === arg), 'unknown benchmark tag: ' + arg)
const now = () => performance.now()
const elapsed = start => now() - start
const median = values => +[...values].sort((a, b) => a - b)[Math.floor(values.length / 2)].toFixed(2)
const root = await mkdtemp(join(tmpdir(), 'mattpocock-json-cost-'))
async function trial(c, name, bytes, file) {
  global.gc()
  const backend = new JsonStorageBackend(root)
  const host = new DomainFacility({ storage: { backend: { get: () => backend } }, emit() {}, logger: { warn() {}, error() {} } }, { backend: 'json' })
  const realParse = JSON.parse, realStringify = JSON.stringify, realClone = global.structuredClone
  let jsonMs = 0, schemaMs = 0, cloneMs = 0, cloneCalls = 0, adapterMs = 0, serializeMs = 0
  try {
    JSON.parse = function (text, ...args) {
      if (typeof text !== 'string' || text.length < bytes * 0.9) return realParse(text, ...args)
      const start = now()
      try { return realParse(text, ...args) } finally { jsonMs += elapsed(start) }
    }
    JSON.stringify = function (value, ...args) {
      if (value?.unit?.name !== name) return realStringify(value, ...args)
      const start = now()
      try { return realStringify(value, ...args) } finally { serializeMs += elapsed(start) }
    }
    global.structuredClone = function (value, ...args) {
      const start = now(); cloneCalls++
      try { return realClone(value, ...args) } finally { cloneMs += elapsed(start) }
    }
    const schema = z.unknown().transform(value => {
      const start = now()
      try { return c.parse(value) } finally { schemaMs += elapsed(start) }
    })
    const coldStart = now()
    const domain = await host.open(defineDomain({ name, version: 1, tables: { records: domainTable(schema) } }))
    const openMs = elapsed(coldStart)
    const table = domain.table('records')
    const adapter = c.wrap ? c.wrap(table) : createDomainVersionedStorage(table, 'state', value => {
      const start = now()
      try { return c.parse(value) } finally { adapterMs += elapsed(start) }
    })
    const firstStart = now()
    const prior = await adapter.read()
    const firstMs = elapsed(firstStart), firstCloneMs = cloneMs, firstCloneCalls = cloneCalls, firstAdapterMs = adapterMs
    const hotStart = now()
    for (let i = 0; i < 10_000; i++) assert.equal(await adapter.read(), prior)
    const hot10000Ms = elapsed(hotStart)
    const next = c.next(prior)
    const casStart = now()
    const heartbeat = new Promise(resolve => setTimeout(() => resolve(elapsed(casStart)), 0))
    assert.equal(await adapter.compareAndSwap(prior.revision, next), true)
    const casMs = elapsed(casStart), heartbeatMs = await heartbeat
    assert.equal((await adapter.read()).revision, prior.revision + 1)
    return { openMs, jsonMs, schemaMs, firstMs, firstCloneMs, firstCloneCalls, firstAdapterMs, hot10000Ms, casMs,
      casCloneMs: cloneMs - firstCloneMs, casCloneCalls: cloneCalls - firstCloneCalls, casAdapterMs: adapterMs - firstAdapterMs,
      serializeMs, heartbeatMs, afterBytes: (await stat(file)).size }
  } finally {
    JSON.parse = realParse; JSON.stringify = realStringify; global.structuredClone = realClone
    await host.closeAll()
    await backend.close()
  }
}
// Only timings are printed; exact synthetic fixture media is discarded.
// The heartbeat measures a timer’s actual event-loop delay during CAS, not a timeout or CPU cap.
try {
  for (const c of cases) for (const n of c.sizes) {
    if (args.size && !args.has(c.name)) continue
    const name = 'mattpocock_' + c.name + '_' + n, file = join(root, name + '.json')
    const input = JSON.stringify({ unit: { name, version: 1 }, global: null, tables: { records: c.rows(n) } }, null, 2) + '\n'
    const bytes = Buffer.byteLength(input), medians = []
    for (let i = 0; i < 3; i++) {
      await writeFile(file, input)
      medians.push(await trial(c, name, bytes, file))
    }
    process.stdout.write(JSON.stringify({ case: c.name, size: n, bytes,
      ...Object.fromEntries(Object.keys(medians[0]).map(key => [key, median(medians.map(row => row[key]))])),
    }) + '\n')
  }
} finally {
  await rm(root, { recursive: true, force: true })
}
