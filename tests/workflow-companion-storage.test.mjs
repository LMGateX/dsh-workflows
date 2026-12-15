import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MemoryVersionedStorage } from '../lib/controls/versioned-storage.js'
import { createWorkflowHost, parseWorkflowDocument } from '../lib/workflows/host.js'

const one = { id: 'one', name: 'Team', path: '/team/releases', versioned: true, subdir: 'v1.0.0' }
const two = { ...one, id: 'two', subdir: 'v2.0.0', hideCompanions: true }
const three = { ...one, id: 'three', subdir: 'v3.0.0' }
const plain = { id: 'plain', path: one.path, name: 'Plain' }
const git = (source, branch) => ({ ...source, id: branch + source.id, git: { branch, commit: 'a'.repeat(40), tree: 'b'.repeat(40) } })
const hide = sourceId => ({ sourceId, hideCompanions: true })
const hidden = item => ({ ...item, hideCompanions: true })
const shown = item => ({ ...item, hideCompanions: false })
const select = primary => ({ primary, extras: [], winners: {} })
const settings = (sources, binding = null, fallback = select('matt')) => ({ library: { sources, fallback }, binding })
const connect = (store = new MemoryVersionedStorage(parseWorkflowDocument), beforeWrite) =>
  createWorkflowHost(async () => store, async () => undefined, new AbortController().signal, beforeWrite)
const historical = sources => new MemoryVersionedStorage(parseWorkflowDocument, { revision: 1, settingsRevision: 1,
  library: settings(sources).library, workspaces: {}, sessions: {} })

test('explicit policy updates the whole release family only and preserves references across restart', async () => {
  const other = git(one, 'next')
  const main = [git(one, 'main'), git(two, 'main')]
  const store = historical([one, two, plain, other, ...main])
  const host = connect(store)
  const workspace = { ...select('two'), follow: ['two'] }
  await host.save('W', settings([one, two, plain, other, ...main], workspace, select('mainone')), 1)
  const pinned = { ...select('one'), sessionMode: 'pin' }
  await host.bind('S', pinned, 'W')
  const before = await host.usage()
  const disk = [hidden(one), two, plain, other]
  await host.save('W', settings([...disk, ...main], workspace, select('mainone')), 2, hide('two'))
  const expected = settings([...disk, main[0], shown(main[1])], workspace, select('mainone'))
  const saved = await host.save('W', expected, 3, { sourceId: 'mainone', hideCompanions: false })
  assert.equal(saved.revision, 4)
  const restored = connect(new MemoryVersionedStorage(parseWorkflowDocument, structuredClone(await store.read())))
  assert.deepEqual((await restored.read('W')).library, expected.library)
  assert.deepEqual((await restored.read('W')).binding, workspace)
  assert.deepEqual(await restored.session('S', 'W'), pinned)
  assert.deepEqual(await restored.usage(), before)
  await assert.rejects(restored.save('W', settings([two, plain, other, main[0], shown(main[1])], workspace, select('mainone')), 4), /still referenced/)
})

test('policy saves cannot piggyback partial changes, removals, retargeting or bindings', async () => {
  const host = connect(historical([one, three, plain]))
  const original = await host.read('W')
  const all = [hidden(one), hidden(three), plain]
  await assert.rejects(host.save('W', settings(all), 1), /new source ID/)
  for (const value of [settings([hidden(one), three, plain]), settings(all.slice(0, 2)), settings([...all, two]),
    settings([hidden(one), { ...hidden(three), path: '/other' }, plain]), settings([hidden(one), hidden(three), hidden(plain)]),
    settings(all, select('one')), settings(all, null, select('one')), settings(all.toReversed())]) {
    await assert.rejects(host.save('W', value, 1, hide('one')), /entire selected/)
  }
  for (const policy of [hide('missing'), hide('plain'), { sourceId: 'one' }, { sourceId: 'one', hideCompanions: 'true' }]) {
    await assert.rejects(host.save('W', settings(all), 1, policy), { code: 'invalid-input' })
  }
  assert.deepEqual(await host.read('W'), original)
})

test('ordinary saves can retain or remove legacy mixed releases but not create or extend a mixed family', async () => {
  const fresh = connect()
  await assert.rejects(fresh.save('W', settings([one, two]), 0), /unify companion/)
  const host = connect(historical([one, two]))
  await host.save('W', settings([one, two, plain]), 1)
  for (const additions of [[one, two, three], [two, hidden(three)], [one, two, hidden(three)]]) {
    await assert.rejects(host.save('W', settings(additions), 2), /unify companion/)
  }
  await host.save('W', settings([one]), 2)
  await assert.rejects(host.save('W', settings([one, two]), 3), /unify companion/)
  await host.save('W', settings([one, shown(two)]), 3)
  await host.save('W', settings([]), 4)
})

test('policy CAS retries retain concurrent pins but fail closed when a new version is registered', async () => {
  const store = historical([one])
  const host = connect(store)
  const pin = select('one')
  const raced = connect(store, () => host.bind('S', pin, 'W'))
  await raced.save('W', settings([hidden(one)]), 1, hide('one'))
  assert.deepEqual(await host.session('S', 'W'), pin)
  const stale = connect(store, () => host.save('W', settings([hidden(one), two]), 2))
  await assert.rejects(stale.save('W', settings([shown(one)]), 2, { sourceId: 'one', hideCompanions: false }),
    { code: 'revision-conflict' })
  assert.deepEqual((await host.read('W')).library.sources, [hidden(one), two])
})
