import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WorkspaceControls, MemoryControlsStorage, ControlsError, INITIAL_POLICY, INITIAL_DOCUMENT,
  parsePolicyIntent, parseControlsDocument, resolvePolicy, createDomainControlsStorage } from '../lib/controls/index.js'

const denied = new Error('existing host access denied')
const code = value => error => error instanceof ControlsError && error.code === value
const enabled = overrides => ({ extensionEnabled: true, defaults: { workspace: { enabled: true },
  binding: { enabled: true }, windows: { enabled: true, ticketWindowSize: 3, runningSubagentLimit: 2 },
}, workspaceOverrides: overrides ?? {} })

function fixture(storage = new MemoryControlsStorage()) {
  const identities = new Map([
    ['A', { kind: 'owner', controlWorkspaceId: 'W' }], ['B', { kind: 'owner', controlWorkspaceId: 'W' }],
    ['C', { kind: 'owner', controlWorkspaceId: 'other' }],
    ['child', { kind: 'managed-child', parentSessionId: 'A' }],
    ['nested', { kind: 'managed-child', parentSessionId: 'child' }],
  ])
  const workspaces = new Set(['W', 'other'])
  const calls = []
  const authority = {
    async authorizePolicy(principal, access) { calls.push(['policy', principal, access]); if (principal !== 'host') throw denied },
    async authorizeSession(principal, session, access) {
      calls.push(['session', principal, session, access])
      if (principal !== 'host' && principal !== session) throw denied
    },
    async resolveSession(session) { return identities.get(session) },
    async verifyWorkspace(workspace) { return workspaces.has(workspace) },
  }
  let counter = 0
  const make = () => new WorkspaceControls(storage, authority, () => 'instance-' + ++counter)
  return { storage, authority, identities, workspaces, calls, make, core: make() }
}

test('safe installation: functionality off, accepted display defaults, no invented capacities', () => {
  const policy = resolvePolicy(INITIAL_POLICY, 'W', true)
  assert.equal(policy.extensionEnabled, false)
  assert(Object.values(policy.features).every(row => row.status === 'disabled' && !row.requested))
  assert.deepEqual(policy.windows, { ticketWindowSize: null, runningSubagentLimit: null, injectT: false })
  assert.equal(policy.sources['windows.injectT'], 'safe-initial')
  assert.deepEqual(policy.display, { header: true, inputSummary: false, rightPanel: true, sessionList: false, timeline: true })
  assert(Object.isFrozen(policy.sources))
})

test('T context is an explicit per-workspace opt-in across reopen, independent of window operation and display', async () => {
  const f = fixture()
  const before = await f.core.savePolicy('host', enabled(), 0)
  const optIn = { ...enabled({ W: { windows: { injectT: true } } }), policyVersion: 2 }
  await f.core.savePolicy('host', optIn, before.revision)
  const reopened = await f.make().readPolicy('host')
  const w = resolvePolicy(reopened, 'W', true)
  assert.deepEqual(w.windows, { ticketWindowSize: 3, runningSubagentLimit: 2, injectT: true })
  assert.equal(w.sources['windows.injectT'], 'workspace')
  assert.equal(resolvePolicy(reopened, 'other', true).windows.injectT, false)
  assert.equal(resolvePolicy(reopened, 'W', false).windows.injectT, false)
  assert.deepEqual(w.features, resolvePolicy(before, 'W', true).features)
  assert.deepEqual(w.display, resolvePolicy(before, 'W', true).display)
  const off = await f.core.savePolicy('host', { ...optIn, workspaceOverrides: { W: { windows: { injectT: false } } } }, reopened.revision)
  assert.equal(resolvePolicy(off, 'W', true).windows.injectT, false)
  assert.deepEqual(off.workspaceOverrides.W, { windows: { injectT: false } })
})

test('T context cannot be inherited, enabled with malformed input or edited for an unverified workspace', async () => {
  const f = fixture()
  const enabledT = { ...enabled({ W: { windows: { injectT: true } } }), policyVersion: 2 }
  assert.throws(() => parsePolicyIntent({ ...enabledT, defaults: { windows: { injectT: true } } }), code('invalid-input'))
  for (const injectT of [1, 'false', null]) {
    assert.throws(() => parsePolicyIntent(enabled({ W: { windows: { injectT } } })), code('invalid-input'))
  }
  f.workspaces.delete('W')
  await assert.rejects(f.core.savePolicy('host', enabledT, 0), code('unknown-workspace'))
  f.workspaces.add('W')
  const saved = await f.core.savePolicy('host', enabledT, 0)
  await assert.rejects(f.core.savePolicy('host', enabled(), 1), code('invalid-input'))
  f.workspaces.delete('W')
  await assert.rejects(f.core.savePolicy('host', { ...enabled(), policyVersion: 2 }, 1), code('unknown-workspace'))
  assert.deepEqual(await f.make().readPolicy('host'), saved)
})

test('sparse nested overrides resolve per leaf with false and independent display switches', () => {
  const policy = resolvePolicy({ ...enabled({ W: { binding: { enabled: false }, windows: { ticketWindowSize: 1 },
    display: { header: false, inputSummary: true } } }), revision: 4 }, 'W', true)
  assert.equal(policy.features.binding.requested, false)
  assert.equal(policy.features.windows.status, 'configured')
  assert.deepEqual(policy.windows, { ticketWindowSize: 1, runningSubagentLimit: 2, injectT: false })
  assert.equal(policy.sources['windows.ticketWindowSize'], 'workspace')
  assert.equal(policy.sources['windows.runningSubagentLimit'], 'global')
  assert.equal(policy.sources['display.rightPanel'], 'safe-initial')
  assert.equal(policy.display.inputSummary, true)
  assert.equal(policy.display.header, false)
})

test('unknown workspace cannot activate controls and missing capacities are not unlimited', () => {
  const policy = resolvePolicy({ ...enabled(), revision: 1 }, 'unregistered', false)
  assert.equal(policy.features.binding.status, 'unsupported')
  assert.equal(policy.features.binding.reason, 'workspace-unverified')
  const unset = resolvePolicy({ revision: 1, extensionEnabled: true, defaults: { workspace: { enabled: true }, windows: { enabled: true } }, workspaceOverrides: {} }, 'W', true)
  assert.equal(unset.features.windows.status, 'configured')
  for (const field of ['ticketWindowSize', 'runningSubagentLimit']) {
    const one = resolvePolicy({ revision: 1, extensionEnabled: true, defaults: { workspace: { enabled: true },
      windows: { enabled: true, [field]: 5 } }, workspaceOverrides: {} }, 'W', true)
    assert.equal(one.features.windows.status, 'configured')
    assert.equal(one.windows[field], 5)
  }
  assert.equal(unset.windows.runningSubagentLimit, null)
  assert.equal(unset.windows.ticketWindowSize, null)
})

test('recovery overrides require an authorized current save and verified edits including removals', async () => {
  const f = fixture()
  const intent = { ...enabled({ W: { recovery: { preference: 'space' } } }), policyVersion: 2 }
  const saved = await f.core.savePolicy('host', intent, 0)
  const remove = { ...intent, workspaceOverrides: {} }
  await assert.rejects(f.core.savePolicy('A', remove, 1), error => error === denied)
  await assert.rejects(f.core.savePolicy('host', remove, 0), code('revision-conflict'))
  await assert.rejects(f.core.savePolicy('host', enabled(), 1), code('invalid-input'))
  f.workspaces.delete('W')
  await assert.rejects(f.core.savePolicy('host', remove, 1), code('unknown-workspace'))
  await assert.rejects(f.core.savePolicy('host', { ...intent, workspaceOverrides: { W: { recovery: { mode: 'smart' } } } }, 1), code('unknown-workspace'))
  assert.deepEqual(await f.make().readPolicy('host'), saved)
  const changed = await f.core.savePolicy('host', { ...intent, extensionEnabled: false }, 1)
  assert.deepEqual(changed.workspaceOverrides, saved.workspaceOverrides)
})

test('unverified workspace and unauthorized writers cannot enable persistent use or remove its denial', async () => {
  const f = fixture()
  const saved = { ...enabled({ W: { skills: { persistentUse: false } } }), policyVersion: 2 }
  await f.core.savePolicy('host', saved, 0)
  const before = await f.storage.read()
  const enable = { ...enabled({ W: { skills: { persistentUse: true } } }), policyVersion: 2 }
  await assert.rejects(f.core.savePolicy('A', enable, 1), error => error === denied)
  await assert.rejects(f.core.savePolicy('host', enabled(), 1), code('invalid-input'))
  f.workspaces.delete('W')
  await assert.rejects(f.core.savePolicy('host', enable, 1), code('unknown-workspace'))
  await assert.rejects(f.core.savePolicy('host', { ...saved, workspaceOverrides: {} }, 1), code('unknown-workspace'))
  assert.deepEqual(await f.storage.read(), before)
  const changed = await f.core.savePolicy('host', { ...saved, extensionEnabled: false }, 1)
  assert.deepEqual(changed.workspaceOverrides, saved.workspaceOverrides, 'unrelated changes keep orphaned restrictions')
})

test('legacy conflicting leaves resolve to three effective states without rewriting intent', async () => {
  const policy = { ...enabled({ W: { skills: { enabled: false } }, 'skills-only': { workspace: { enabled: false } } }), revision: 7 }
  const f = fixture(new MemoryControlsStorage({ ...INITIAL_DOCUMENT, revision: 7, policy }))
  const disabled = (await f.core.ensureSession('host', 'nested')).policy
  assert.equal(disabled.skillsEnabled, false)
  assert.equal(disabled.collaborationEnabled, false)
  assert.equal(disabled.features.binding.reason, 'skills-disabled')
  assert.equal(disabled.workspaceEnabled, true, 'the stored workspace preference remains inherited')
  const skillsOnly = resolvePolicy(policy, 'skills-only', true)
  assert.equal(skillsOnly.skillsEnabled, true)
  assert.equal(skillsOnly.collaborationEnabled, false)
  const active = (await f.core.ensureSession('host', 'C')).policy
  assert.equal(active.skillsEnabled, true)
  assert.equal(active.collaborationEnabled, true)
  assert.equal(resolvePolicy({ ...policy, extensionEnabled: false }, 'other', true).collaborationEnabled, false)
  assert.equal(resolvePolicy(policy, 'other', false).collaborationEnabled, false)
  assert.deepEqual(await f.core.readPolicy('host'), policy)
})

test('strict config rejects invalid capacities, undeclared fields and inherited/class values', () => {
  for (const value of [0, -1, 1.5, NaN, Infinity, '2', null, undefined, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => parsePolicyIntent(enabled({ W: { windows: { ticketWindowSize: value } } })), code('invalid-input'))
  }
  assert.throws(() => parsePolicyIntent({ ...enabled(), defaults: { windows: { enabled: 'yes' } } }), code('invalid-input'))
  assert.throws(() => parsePolicyIntent({ ...enabled(), workspaceId: 'W' }), /unknown key/)
  assert.throws(() => parsePolicyIntent({ ...enabled(), defaults: { windows: { unknown: true } } }), /unknown key/)
  assert.throws(() => parsePolicyIntent({ ...enabled(), defaults: Object.create({ binding: { enabled: true } }) }), /plain object/)
})

test('opaque reserved workspace keys do not use object prototypes', () => {
  const intent = parsePolicyIntent({ ...enabled(), workspaceOverrides: JSON.parse('{"__proto__":{"binding":{"enabled":false}},"constructor":{"windows":{"ticketWindowSize":1}}}') })
  assert.equal(resolvePolicy({ ...intent, revision: 1 }, '__proto__', true).features.binding.requested, false)
  assert.equal(resolvePolicy({ ...intent, revision: 1 }, 'constructor', true).windows.ticketWindowSize, 1)
  assert.equal(resolvePolicy({ ...intent, revision: 1 }, 'toString', true).windows.ticketWindowSize, 3)
})

test('draft is detached; explicit save and removal restore inheritance; no-op keeps revision', async () => {
  const f = fixture()
  const draft = enabled({ W: { binding: { enabled: false } } })
  parsePolicyIntent(draft)
  assert.deepEqual(await f.core.readPolicy('host'), INITIAL_POLICY)
  const pending = f.core.savePolicy('host', draft, 0)
  draft.defaults.windows.ticketWindowSize = 99
  const saved = await pending
  assert.equal(saved.defaults.windows.ticketWindowSize, 3)
  assert.equal(saved.revision, 1)
  assert.throws(() => { saved.defaults.windows.ticketWindowSize = 100 }, TypeError)
  const inherited = await f.core.savePolicy('host', enabled({ W: { binding: {} } }), 1)
  assert.deepEqual(inherited.workspaceOverrides, {})
  assert.equal(resolvePolicy(inherited, 'W', true).features.binding.requested, true)
  assert.equal((await f.core.savePolicy('host', enabled(), 2)).revision, 2)
  await assert.rejects(f.core.savePolicy('host', enabled(), 1), code('revision-conflict'))
})

test('saving a Skills toggle cannot implicitly reopen collaboration through defaults or override removal', async () => {
  const f = fixture()
  const { instance } = await f.core.ensureSession('host', 'nested')
  const original = await f.core.savePolicy('host', enabled({ W: { display: { header: false } } }), 0)
  const closed = await f.core.savePolicy('host', { ...enabled({ W: { skills: { enabled: false }, display: { header: false } } }), extensionEnabled: false }, original.revision)
  assert.equal(closed.workspaceOverrides.W.workspace.enabled, false)
  const reopened = await f.core.savePolicy('host', enabled({ W: { display: { header: false } } }), closed.revision)
  assert.deepEqual(reopened.workspaceOverrides.W, { workspace: { enabled: false }, display: { header: false } })
  const view = await f.core.readSession('host', 'nested')
  assert.deepEqual(view.instance, instance)
  assert.equal(view.policy.skillsEnabled, true)
  assert.equal(view.policy.collaborationEnabled, false)
  assert.deepEqual(view.policy.windows, { ticketWindowSize: 3, runningSubagentLimit: 2, injectT: false })
  assert.equal(resolvePolicy(reopened, 'other', true).collaborationEnabled, true)
  const explicit = await f.core.savePolicy('host', enabled({ W: { workspace: { enabled: true }, display: { header: false } } }), reopened.revision)
  assert.equal(resolvePolicy(explicit, 'W', true).collaborationEnabled, true)
})

test('changing inherited Skills at the defaults cannot reopen dormant scopes or disable pinned Skills-on exceptions', async () => {
  const old = { extensionEnabled: false, revision: 7, defaults: { skills: { enabled: false }, workspace: { enabled: true }, windows: { ticketWindowSize: 5 } },
    workspaceOverrides: { W: { workspace: { enabled: true }, display: { header: false } }, other: { skills: { enabled: true } } } }
  const f = fixture(new MemoryControlsStorage({ ...INITIAL_DOCUMENT, revision: 7, policy: old }))
  const draft = { extensionEnabled: true, defaults: { workspace: { enabled: true }, windows: { ticketWindowSize: 5 } }, workspaceOverrides: old.workspaceOverrides }
  await assert.rejects(f.core.savePolicy('A', draft, 7), denied)
  await assert.rejects(f.core.savePolicy('host', draft, 6), code('revision-conflict'))
  assert.deepEqual(await f.core.readPolicy('host'), old)
  const saved = await f.core.savePolicy('host', draft, 7)
  assert.equal(resolvePolicy(saved, 'unnamed-workspace', true).collaborationEnabled, false)
  assert.equal(resolvePolicy(saved, 'W', true).collaborationEnabled, false)
  assert.equal(resolvePolicy(saved, 'other', true).collaborationEnabled, true)
  assert.deepEqual(saved.defaults, { workspace: { enabled: false }, windows: { ticketWindowSize: 5 } })
  assert.deepEqual(saved.workspaceOverrides.W, { workspace: { enabled: false }, display: { header: false } })
  assert.deepEqual(saved.workspaceOverrides.other, { workspace: { enabled: true }, skills: { enabled: true } })
})

test('concurrent saves with the same policy revision have one winner; no automatic overwrite', async () => {
  const f = fixture()
  const results = await Promise.allSettled([
    f.core.savePolicy('host', enabled(), 0),
    f.make().savePolicy('host', enabled({ W: { binding: { enabled: false } } }), 0),
  ])
  assert.equal(results.filter(row => row.status === 'fulfilled').length, 1)
  assert.equal(results.find(row => row.status === 'rejected').reason.code, 'revision-conflict')
  assert.equal((await f.core.readPolicy('host')).revision, 1)
})

test('session bookkeeping does not invalidate a policy draft or lose a concurrent save', async () => {
  const f = fixture()
  await Promise.all([f.core.ensureSession('host', 'A'), f.make().savePolicy('host', enabled(), 0)])
  const doc = await f.storage.read()
  assert.equal(doc.revision, 2)
  assert.equal(doc.policy.revision, 1)
  assert.equal(doc.instances.length, 1)
  await f.core.ensureSession('host', 'B')
  assert.equal((await f.core.readPolicy('host')).revision, 1)
  await f.core.savePolicy('host', enabled({ W: { binding: { enabled: false } } }), 1)
})

test('same-workspace independent owners and new/fork sessions get distinct stable instances', async () => {
  const f = fixture()
  f.identities.set('fork', { kind: 'owner', controlWorkspaceId: 'W' })
  const views = await Promise.all(['A', 'B', 'fork'].map(session => f.make().ensureSession('host', session)))
  assert.equal(new Set(views.map(view => view.instance.instrumentInstanceId)).size, 3)
  assert(views.every(view => view.instance.controlWorkspaceId === 'W'))
  assert.equal((await f.storage.read()).policy.revision, 0)
})

test('nested managed descendants atomically share root instance and original control workspace', async () => {
  const f = fixture()
  const nested = await f.core.ensureSession('host', 'nested')
  const owner = await f.core.readSession('host', 'A')
  const child = await f.core.readSession('host', 'child')
  assert.deepEqual(nested.instance, owner.instance)
  assert.deepEqual(child.instance, owner.instance)
  const doc = await f.storage.read()
  assert.equal(doc.revision, 1)
  assert.equal(doc.instances.length, 1)
  assert.equal(doc.associations.length, 3)
  assert.equal(nested.association.parentSessionId, 'child')
})

test('concurrent repeated ensure and a reconstructed manager do not allocate another instance', async () => {
  const f = fixture()
  const views = await Promise.all(Array.from({ length: 12 }, () => f.make().ensureSession('host', 'nested')))
  assert.equal(new Set(views.map(view => view.instance.instrumentInstanceId)).size, 1)
  const before = await f.storage.read()
  assert.deepEqual((await f.make().ensureSession('host', 'nested')).instance, views[0].instance)
  assert.deepEqual(await f.storage.read(), before)
})

test('different owner concurrent registration retains all associations', async () => {
  const f = fixture()
  for (let i = 0; i < 16; i++) f.identities.set('owner' + i, { kind: 'owner', controlWorkspaceId: 'W' })
  await Promise.all(Array.from({ length: 16 }, (_, i) => f.make().ensureSession('host', 'owner' + i)))
  const doc = await f.storage.read()
  assert.equal(doc.instances.length, 16)
  assert.equal(doc.associations.length, 16)
  assert.equal(doc.revision, 16)
})

test('policy hot changes update projections without changing instance identities or merging sessions', async () => {
  const f = fixture()
  const a = await f.core.ensureSession('host', 'A')
  const b = await f.core.ensureSession('host', 'B')
  await f.core.ensureSession('host', 'C')
  await f.core.savePolicy('host', enabled({ other: { windows: { ticketWindowSize: 1 } } }), 0)
  assert.deepEqual((await f.core.readSession('host', 'A')).instance, a.instance)
  assert.deepEqual((await f.core.readSession('host', 'B')).instance, b.instance)
  assert.equal((await f.core.readSession('host', 'A')).policy.windows.ticketWindowSize, 3)
  assert.equal((await f.core.readSession('host', 'C')).policy.windows.ticketWindowSize, 1)
  await f.core.savePolicy('host', { ...enabled(), extensionEnabled: false, defaults: { display: { header: false } } }, 1)
  assert.equal((await f.core.readSession('host', 'A')).policy.display.header, false)
  assert.equal((await f.storage.read()).instances.length, 3)
})

test('authority is mandatory; unauthorized configuration and foreign session selection fail without writes', async () => {
  const f = fixture()
  await assert.rejects(f.core.savePolicy('A', enabled(), 0), error => error === denied)
  await assert.rejects(f.core.readPolicy('A'), error => error === denied)
  await assert.rejects(f.core.ensureSession('B', 'A'), error => error === denied)
  await assert.rejects(f.core.readSession('B', 'A'), error => error === denied)
  assert.equal(await f.storage.read(), undefined)
})

test('missing caller/identity/parent and unregistered reads cannot create implicit owners', async () => {
  const f = fixture()
  await assert.rejects(f.core.ensureSession('', 'A'), code('invalid-input'))
  await assert.rejects(f.core.ensureSession('host', 'unknown'), code('unknown-session'))
  f.identities.delete('A')
  await assert.rejects(f.core.ensureSession('host', 'child'), code('unknown-session'))
  assert.equal(await f.storage.read(), undefined)
  await assert.rejects(f.core.readSession('host', 'B'), code('unknown-session'))
})

test('cycles, role changes, reparenting and workspace identity drift are rejected, not rebound', async () => {
  const f = fixture()
  const before = await f.core.ensureSession('host', 'child')
  f.identities.set('child', { kind: 'managed-child', parentSessionId: 'B' })
  await assert.rejects(f.core.ensureSession('host', 'child'), code('association-conflict'))
  f.identities.set('child', { kind: 'owner', controlWorkspaceId: 'W' })
  await assert.rejects(f.core.readSession('host', 'child'), code('association-conflict'))
  f.identities.set('child', { kind: 'managed-child', parentSessionId: 'A' })
  f.identities.set('A', { kind: 'owner', controlWorkspaceId: 'other' })
  await assert.rejects(f.core.ensureSession('host', 'child'), code('association-conflict'))
  f.identities.set('A', { kind: 'managed-child', parentSessionId: 'child' })
  await assert.rejects(f.core.ensureSession('host', 'child'), code('association-conflict'))
  assert.equal((await f.storage.read()).revision, before.documentRevision)
})

test('workspace loss preserves retained ownership but disables new-work eligibility; no path fallback', async () => {
  const f = fixture()
  await f.core.savePolicy('host', enabled(), 0)
  const before = await f.core.ensureSession('host', 'A')
  f.workspaces.delete('W')
  const restored = await f.make().ensureSession('host', 'A')
  assert.deepEqual(restored.instance, before.instance)
  assert.equal(restored.policy.features.binding.reason, 'workspace-unverified')
  await assert.rejects(f.core.ensureSession('host', 'B'), code('unknown-workspace'))
})

test('malformed/unknown version state and inconsistent indexes never reset to empty', async () => {
  const f = fixture()
  await f.core.ensureSession('host', 'nested')
  const good = await f.storage.read()
  const mutations = [doc => { doc.schemaVersion = 2 }, doc => { doc.revision = -1 },
    doc => { doc.policy.revision = doc.revision + 1 }, doc => { doc.instances.push(doc.instances[0]) },
    doc => { doc.associations = doc.associations.filter(row => row.sessionId !== 'child') }, doc => { doc.associations[0].instrumentInstanceId = 'foreign' },
    doc => { doc.associations.find(row => row.sessionId === 'child').parentSessionId = 'nested' },
    doc => { doc.associations.find(row => row.sessionId === 'A').parentSessionId = 'child' }]
  for (const mutate of mutations) {
    const broken = structuredClone(good)
    mutate(broken)
    assert.throws(() => parseControlsDocument(broken), code('invalid-state'))
    const core = new WorkspaceControls({ async read() { return broken }, async compareAndSwap() { assert.fail('must not write corrupt state') } }, f.authority)
    await assert.rejects(core.readPolicy('host'), code('invalid-state'))
  }
})

test('memory storage snapshots cannot be mutated through caller-owned seeds or returned values', async () => {
  const seed = structuredClone(INITIAL_DOCUMENT)
  const storage = new MemoryControlsStorage(seed)
  seed.revision = 5
  assert.equal((await storage.read()).revision, 0)
  assert.throws(() => { (INITIAL_DOCUMENT.instances).push({}) }, TypeError)
  assert.equal(await storage.compareAndSwap(0, { ...INITIAL_DOCUMENT, revision: 1 }), true)
  assert.equal(await storage.compareAndSwap(0, { ...INITIAL_DOCUMENT, revision: 1 }), false)
  await assert.rejects(storage.compareAndSwap(1, { ...INITIAL_DOCUMENT, revision: 3 }), code('invalid-input'))
})

test('revision overflow and instance-id collision fail without overwriting retained state', async () => {
  const storage = new MemoryControlsStorage({ ...INITIAL_DOCUMENT, revision: Number.MAX_SAFE_INTEGER })
  const f = fixture(storage)
  await assert.rejects(f.core.savePolicy('host', enabled(), 0), code('invalid-input'))
  const g = fixture()
  const first = await g.core.ensureSession('host', 'A')
  const collision = new WorkspaceControls(g.storage, g.authority, () => first.instance.instrumentInstanceId)
  await assert.rejects(collision.ensureSession('host', 'B'), code('association-conflict'))
  assert.equal((await g.storage.read()).instances.length, 1)
})

test('bounded CAS contention returns a mechanical retry diagnosis instead of claiming a save', async () => {
  let attempts = 0
  const f = fixture({ async read() { return undefined }, async compareAndSwap() { attempts++; return false } })
  await assert.rejects(f.core.savePolicy('host', enabled(), 0), code('concurrent-update'))
  assert.equal(attempts, 32)
})

test('domain adapter latches indeterminate write failure, including first creation', async () => {
  let value
  const failure = new Error('durability receipt unavailable after write')
  const table = {
    get() { return value },
    async put(_key, next) { value = next; throw failure },
    async update(_key, transform) { value = transform(value); throw failure },
  }
  const storage = createDomainControlsStorage(table)
  assert.equal(createDomainControlsStorage(table), storage)
  const f = fixture(storage)
  await assert.rejects(f.core.ensureSession('host', 'child'), error => error === failure)
  await assert.rejects(f.core.readPolicy('host'), code('storage-uncertain'))
  await assert.rejects(f.core.ensureSession('host', 'B'), code('storage-uncertain'))
  assert.equal(value.instances.length, 1)
  assert.equal(value.associations.length, 2)
  // A new host domain handle reconciles the actually committed record.
  const reopened = fixture(new MemoryControlsStorage(value))
  assert.equal((await reopened.core.ensureSession('host', 'child')).instance.ownerSessionId, 'A')
  assert.equal((await reopened.storage.read()).revision, 1)
})
