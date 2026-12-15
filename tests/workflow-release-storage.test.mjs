import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MemoryVersionedStorage } from '../lib/controls/versioned-storage.js'
import { createWorkflowHost, parseWorkflowDocument } from '../lib/workflows/host.js'

const release = { id: 'one', name: 'Team', path: '/team', versioned: true, subdir: 'v1.0.0' }
const candidate = { ...release, id: 'two', subdir: 'v2.0.0-rc.1' }
const ordinary = { id: 'plain', name: 'Plain', path: '/team', subdir: 'v1.0.0' }
const select = (primary, extras = []) => ({ primary, extras, winners: {} })
const settings = (sources, binding = null, fallback = select('matt')) => ({ library: { sources, fallback }, binding })

function connect(store = new MemoryVersionedStorage(parseWorkflowDocument), beforeWrite) {
  return createWorkflowHost(async () => store, async () => undefined, new AbortController().signal, beforeWrite,
    async () => new Map([['W', new Set(['live'])]]))
}

test('a release ID identifies one parent and version; ordinary sources cannot convert in place', async () => {
  const host = connect()
  const initial = await host.save('W', settings([release, ordinary]), 0)
  for (const replacement of [
    { ...release, path: '/other' }, { ...candidate, id: release.id },
    { ...release, hideCompanions: true },
    { ...ordinary, id: release.id }, { ...release, id: ordinary.id },
  ]) {
    await assert.rejects(host.save('W', settings([replacement]), 1), /new source ID/)
  }
  assert.deepEqual(await host.read('W'), initial)
  await host.save('W', settings([release, candidate, { ...ordinary, path: '/other' }]), 1)
  assert.equal((await host.read('W')).binding, null)
})

test('release usage includes defaults, overrides and anonymous restored session pins until switched', async () => {
  const store = new MemoryVersionedStorage(parseWorkflowDocument)
  const writer = connect(store)
  const both = [release, candidate]
  await writer.save('hidden', settings(both, select('matt', ['one']), select('one')), 0)
  await assert.rejects(writer.save('hidden', settings([candidate]), 1), /still referenced: one/)
  await writer.bind('history', select('matt', ['one']), 'hidden')
  await writer.bind('live', select('two'), 'W')
  const host = connect(new MemoryVersionedStorage(parseWorkflowDocument, structuredClone(await store.read())))
  assert.deepEqual(await host.impact(), { inheritingWorkspaceIds: ['W'], usage: {
    one: ['default', 'workspace:?', 'session:?'], two: ['session:live'], matt: ['workspace:?', 'session:?'],
  } })
  await host.save('hidden', settings(both, select('two')), 1)
  await assert.rejects(host.save('W', settings([candidate]), 2), /still referenced: one/)
  assert.deepEqual(await host.session('history', 'hidden'), select('matt', ['one']))
  await host.bind('history', select('two'), 'hidden')
  await host.save('W', settings([candidate]), 2)
  assert.deepEqual(await host.session('live', 'W'), select('two'))
})

test('a concurrent first pin blocks release deletion on retry without changing ordinary revocation', async () => {
  const store = new MemoryVersionedStorage(parseWorkflowDocument)
  const host = connect(store)
  await host.save('W', settings([ordinary, release]), 0)
  await host.bind('old', select('plain'), 'W')
  const editor = connect(store, () => host.bind('new', select('one'), 'W'))
  await assert.rejects(editor.save('W', settings([]), 1), /still referenced: one/)
  assert.deepEqual(await host.session('old', 'W'), select('plain'))
  await host.save('W', settings([release]), 1)
  assert.deepEqual(await host.session('old', 'W'), select(null))
  assert.deepEqual(await host.session('new', 'W'), select('one'))
})
