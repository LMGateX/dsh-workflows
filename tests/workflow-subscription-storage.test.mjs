import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { MemoryVersionedStorage } from '../lib/controls/versioned-storage.js'
import { createWorkflowHost, parseWorkflowDocument, sourceBirth } from '../lib/workflows/host.js'

const local = { id: 'disk', name: 'Team', path: '/team/releases', versioned: true, subdir: 'v1.0.0' }
const one = { ...local, id: 'one', git: { branch: 'main', commit: 'a'.repeat(40), tree: 'b'.repeat(40) } }
const two = { ...one, id: 'two', subdir: 'v2.0.0', git: { ...one.git, commit: 'c'.repeat(40), tree: 'd'.repeat(40) } }
const select = (primary, options = {}) => ({ primary, extras: [], winners: {}, ...options })
const settings = (sources, binding = null, fallback = select('matt')) => ({ library: { sources, fallback }, binding })
const connect = (store = new MemoryVersionedStorage(parseWorkflowDocument), beforeWrite) =>
  createWorkflowHost(async () => store, async () => undefined, new AbortController().signal, beforeWrite)

test('Git subscriptions coexist with disk versions but cannot retarget IDs or discard individual releases', async () => {
  const host = connect()
  const other = { ...one, id: 'other', git: { ...one.git, branch: 'next' } }
  const saved = await host.save('W', settings([local, one, two, other]), 0)
  for (const git of [{ ...one.git, branch: 'new' }, { ...one.git, commit: two.git.commit }, { ...one.git, tree: two.git.tree }]) {
    await assert.rejects(host.save('W', settings([local, { ...one, git }, two, other]), 1), /new source ID/)
  }
  await assert.rejects(host.save('W', settings([local, two, other]), 1), /entire Git workflow subscription/)
  assert.deepEqual(await host.read('W'), saved)
  await host.bind('old', select('one', { sessionMode: 'pin' }), 'W')
  await assert.rejects(host.save('W', settings([local, other]), 1), /still referenced/)
  await host.bind('old', select('disk', { sessionMode: 'follow' }), 'W')
  await host.save('W', settings([local, other]), 1)
  assert.deepEqual((await host.read('W')).library.sources, [local, other])
})

test('only selected releases may follow; session mode never enters workspace or default settings', async () => {
  const host = connect()
  const sources = [one, { id: 'plain', name: 'Plain', path: '/plain' }]
  for (const binding of [select('one', { sessionMode: 'follow' }), select('plain', { follow: ['plain'] }),
    select('matt', { follow: ['matt'] }), select('matt', { follow: ['one'] }), select('one', { follow: ['missing'] })]) {
    await assert.rejects(host.save('W', settings(sources, binding), 0))
    await assert.rejects(host.save('W', settings(sources, null, binding), 0))
  }
  await host.save('W', settings(sources, select('plain', { extras: ['one'], follow: ['one'] })), 0)
  await assert.rejects(host.bind('S', select('plain', { follow: ['plain'] }), 'W'))
  assert.equal(await host.session('S', 'W'), undefined)
})

test('first binding and later automatic follow cannot overwrite a concurrent explicit pin', async () => {
  for (const session of [undefined, select('one', { sessionMode: 'follow' })]) {
    const store = new MemoryVersionedStorage(parseWorkflowDocument)
    const writer = connect(store)
    await writer.save('W', settings([one, two], select('two', { follow: ['two'] })), 0)
    if (session) await writer.bind('S', session, 'W')
    const pinned = select('one', { sessionMode: 'pin' })
    const follower = connect(store, () => writer.bind('S', pinned, 'W'))
    const update = select('two', { sessionMode: 'follow' })
    await assert.rejects(follower.bind('S', update, 'W', { session, revision: 1 }), { code: 'revision-conflict' })
    const recovered = connect(new MemoryVersionedStorage(parseWorkflowDocument, structuredClone(await store.read())))
    assert.deepEqual(await recovered.session('S', 'W'), pinned)
    await recovered.bind('S', update, 'W', { session: pinned, revision: 1 })
    assert.deepEqual(await recovered.session('S', 'W'), update)
    assert.equal((await recovered.read('W')).revision, 1)
  }
})

test('automatic follow retries against the saved settings revision, not the session-only document revision', async () => {
  const store = new MemoryVersionedStorage(parseWorkflowDocument)
  const host = connect(store)
  const stale = connect(store, () => host.save('W', settings([one]), 0))
  await assert.rejects(stale.bind('S', select('matt', { sessionMode: 'follow' }), 'W', { session: undefined, revision: 0 }),
    { code: 'revision-conflict' })
  assert.equal(await host.session('S', 'W'), undefined)
})

test('release registration identity survives cold reads, stays private and rejects corrupt generations', async () => {
  const legacy = { revision: 1, settingsRevision: 1, library: settings([one]).library, workspaces: {}, sessions: {} }
  const store = new MemoryVersionedStorage(parseWorkflowDocument, legacy)
  const host = connect(store)
  const saved = await host.save('W', settings([one, two]), 1)
  assert.equal(Object.hasOwn(saved, 'sourceBirths'), false)
  assert.deepEqual(saved.library.sources, [one, two])
  await host.save('W', settings([one, two], select('one')), 2)
  const data = structuredClone(await store.read())
  assert.deepEqual(data.sourceBirths, { two: 2 })
  const cold = connect(new MemoryVersionedStorage(parseWorkflowDocument, data))
  assert.deepEqual((await cold.read('W')).library, saved.library)
  for (const sourceBirths of [{ two: 0 }, { two: 4 }, { missing: 2 }])
    assert.throws(() => parseWorkflowDocument({ ...data, sourceBirths }), /source birth/)
})

test('a legacy release cannot be reclaimed by registering an ordinary directory at the same path', async () => {
  const legacy = { revision: 1, settingsRevision: 1, library: settings([local]).library, workspaces: {}, sessions: {} }
  const store = new MemoryVersionedStorage(parseWorkflowDocument, legacy)
  const host = connect(store)
  await host.save('W', settings([]), 1)
  const plain = { id: local.id, name: local.name, path: `${local.path}/${local.subdir}` }
  await host.save('W', settings([plain]), 2)
  const copy = structuredClone(await store.read())
  assert.deepEqual(copy.sourceBirths, { disk: 3 })
  const cold = connect(new MemoryVersionedStorage(parseWorkflowDocument, copy))
  assert.equal(sourceBirth((await cold.read('W')).library.sources[0]), 3)
})

const previousRoot = process.env.DSH_WORKFLOWS_V023_ROOT
test('the 0.23 reader rejects new registration metadata without altering the saved binding', {
  skip: !previousRoot && 'requires the separate 0.23.0 package',
}, async () => {
  const previous = await import(pathToFileURL(join(previousRoot, 'lib/workflows/host.js')))
  const store = new MemoryVersionedStorage(parseWorkflowDocument)
  await connect(store).save('W', settings([local], select('disk')), 0)
  const copy = structuredClone(await store.read())
  assert.throws(() => previous.parseWorkflowDocument(copy), /sourceBirths|unknown|unexpected/)
  assert.deepEqual(parseWorkflowDocument(copy), await store.read())
})
