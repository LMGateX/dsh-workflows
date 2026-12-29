import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindTasks, fixture, mountedFixture, caller, operator, actualAgent, signal, policy } from './fixtures/runtime-host.mjs'

const workflow = { title: 'Cooperation', axes: [] }
const ref = (label = 'Source task') => ({ source: { kind: 'unverified' }, locator: 'fixture', label })
const { createModelTools, sourceKey } = await import('../src/model-tools.ts')

const ready = t => fixture(t, { initialPolicy: policy(), known: true })
async function withHistory(t) {
  const f = await ready(t)
  await f.apply('put-workflow', { value: workflow })
  return f
}

const workerText = messages => messages.map(message => message.content[0].text).join('\n')

// Race a second writer with a real, previously issued grant. Do not manufacture
// the source proof or copy another ticket's proof onto a narrowed assignment.
async function replaceParent(store, id, grant, read = store.read.bind(store), cas = store.compareAndSwap.bind(store)) {
  const old = await read()
  const assignments = old.assignments.map(row => row.sessionId === id ? grant : row)
  assert.equal(await cas(old.revision, { ...old, revision: old.revision + 1, assignments }), true)
}
const parentGrant = async (store, id) => (await store.read()).assignments.find(row => row.sessionId === id)

async function child(f, id, parent) {
  await f.created(actualAgent(id, { parent, managed: true }))
}

test('a retained identity alone cannot authorize an assignment or mutate scope', async t => {
  const f = await withHistory(t)
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref() })
  await assert.rejects(f.assign('old-child', 'flow', ['A']), { code: 'invalid-input' })
  assert.deepEqual((await f.read('old-child')).records.scope, { kind: 'assigned', workflowId: null, ticketIds: [] })
})

test('effective grants intersect the actual parent chain and restore raw grants only when the parent restores scope', async t => {
  const f = await ready(t)
  await bindTasks(f, 'flow', ['A', 'B'])
  await f.assign('old-child', 'flow', ['A', 'B'])
  await child(f, 'grandchild', 'old-child')
  await f.assign('grandchild', 'flow', ['A', 'B'], 'old-child')
  assert.deepEqual((await f.read('grandchild')).assignment, { workflowId: 'flow', ticketIds: ['A', 'B'] })
  await f.assign('old-child', 'flow', ['A'])
  const narrowed = await f.read('grandchild')
  assert.deepEqual(narrowed.assignment, { workflowId: 'flow', ticketIds: ['A'] })
  assert.deepEqual(narrowed.records.taskReferences, [])
  assert.deepEqual(narrowed.records.scope, { kind: 'assigned', workflowId: 'flow', ticketIds: ['A'] })
  const source = await f.runtime.readModelSource(caller('grandchild'), 'grandchild', { domain: 'assignment', key: sourceKey('assignment', 'grandchild') }, signal())
  assert.deepEqual(source.source.value.ticketIds, ['A'])
  assert.deepEqual((await f.read('grandchild', operator)).assignment.ticketIds, ['A'])
  await child(f, 'great-grandchild', 'grandchild')
  await assert.rejects(f.assign('great-grandchild', 'flow', ['B'], 'grandchild'), { code: 'access-denied' })
  await f.assign('old-child', 'flow', ['A', 'B'])
  assert.deepEqual((await f.read('grandchild')).assignment.ticketIds, ['A', 'B'])
})

for (const feature of ['windows', 'ticketProgress']) {
  test(`disabling ${feature} suspends mapped child access and blocks replacement grants`, async t => {
    const f = await ready(t)
    await bindTasks(f, 'flow', ['A', 'B'])
    await f.assign('old-child', 'flow', ['A'])
    assert.match(workerText(await f.runtime.preStep(caller('old-child'), signal(), [], '1:1')), /"ticketIds":\["A"\]/)
    await f.save(policy(undefined, { [feature]: { enabled: false } }))
    assert.deepEqual((await f.read('old-child')).assignment, { workflowId: null, ticketIds: [] })
    assert.deepEqual(await f.runtime.preStep(caller('old-child'), signal(), [], '2:1'), [])
    await assert.rejects(f.assign('old-child', 'flow', ['B']), { code: 'access-denied' })
    await f.save(policy())
    assert.deepEqual((await f.read('old-child')).assignment.ticketIds, ['A'])
  })
}

test('unreadable documents fail closed for assignment but do not block a ticketless lane', async t => {
  const f = await ready(t)
  await bindTasks(f, 'flow', ['A'])
  const read = f.ports.readDeliverySource
  f.ports.readDeliverySource = async () => { throw new Error('document unavailable') }
  await assert.rejects(f.assign('old-child', 'flow', ['A']), { code: 'invalid-input' })
  await f.assign('old-child', null, [])
  f.ports.readDeliverySource = read
  assert.deepEqual((await f.read('old-child')).assignment.ticketIds, [])
  const messages = await f.runtime.preStep(caller('root'), signal(), [], '1:1')
  assert.doesNotMatch(JSON.stringify(messages), /durability-commit-failed/, 'a refused local read started no durable mutation')
  assert.match(JSON.stringify(messages), /Current runtime facts/)
})

test('assigned readSession metadata does not disclose sibling policy grants or native outcome bodies', async t => {
  const f = await ready(t)
  await f.assign('old-child', null, [])
  await child(f, 'sibling', 'root')
  await f.assign('sibling', null, [])
  await f.grants.compareAndSwap(0, { schemaVersion: 1, revision: 1, grants: [{ sessionId: 'sibling', enabled: true }] })
  f.stop({ itemId: 'stop:sibling', sessionId: 'sibling', turn: 1, outcome: 'error', cancelCause: null, diagnostic: 'private sibling body', evidence: null, observed: 'private sibling body' })
  const view = await f.read('old-child')
  assert.deepEqual(view.policyGrants.grants, [])
  assert.deepEqual(view.nativeStops, [])
  assert.doesNotMatch(JSON.stringify(view), /private sibling body/)
})

test('runtime preparation never re-injects cached private content when current lineage cannot be proved', async t => {
  const f = await ready(t)
  await bindTasks(f, 'flow', ['PRIVATE-task-handle'])
  await f.assign('old-child', 'flow', ['PRIVATE-task-handle'])
  const first = await f.runtime.preStep(caller('old-child'), signal(), [], '1:1')
  assert.match(JSON.stringify(first), /PRIVATE-task-handle/)
  f.ports.authority.resolveSession = async () => { throw new Error('current lineage unavailable') }
  const failed = await f.runtime.preStep(caller('old-child'), signal(), [], '2:1')
  assert.deepEqual(failed, [], 'an unprovable worker scope emits neither private content nor an automatic diagnostic')
})

const reference = (label = 'Source task') => ({ source: { kind: 'external', instance: 'tracker', project: 'project', taskId: '42' }, locator: 'https://tracker.invalid/project/42', label })
test('a document grant does not expose a same-name historical reference through the session or model', async t => {
  const f = await withHistory(t)
  await f.apply('put-task-reference', { localTicketId: 'R', value: reference() })
  await bindTasks(f, 'flow', ['R'])
  await f.assign('old-child', 'flow', ['R'])
  const childView = await f.read('old-child')
  assert.deepEqual(childView.assignment, { workflowId: 'flow', ticketIds: ['R'] })
  assert.deepEqual(childView.records.taskReferences, [])
  assert.deepEqual(childView.records.workflows, [])
  assert.equal(childView.records.summary.totalTaskReferences, 0)
  assert.equal(childView.windows.T, undefined)
  assert.equal(childView.windows.tickets, undefined)
  const model = createModelTools(f.runtime)
  const childPage = await model.current(caller('old-child'), { kind: 'task-reference' }, signal())
  assert.equal(childPage.total, 0)
  const page = await model.current(caller('root'), { kind: 'task-reference' }, signal())
  assert.equal(page.total, 1)
  assert.equal(page.rows[0].localTicketId, 'R')
  assert.equal(page.localCoverage, 'local-current')
  assert.equal(page.sourceObservation, 'authored-unverified')
  const history = await f.runtime.historyAction(caller('root'), 'root', { action: 'query', query: { kind: 'task-reference' } }, signal())
  assert.equal(history.rows.length, 1)
  assert.equal(history.rows[0].recordId, '["flow","R"]')
  await f.save({ extensionEnabled: false, defaults: {}, workspaceOverrides: {} })
  assert.equal((await f.read()).records.taskReferences[0].value.locator, reference().locator)
})

function dto(result) {
  assert.notEqual(result.isError, true, result.error?.message)
  assert.deepEqual(result.value, JSON.parse(result.content.find(row => row.type === 'text').text))
  assert.equal(result.value.schemaVersion, 2)
  assert.ok(Buffer.byteLength(JSON.stringify(result.value)) <= (result.value.kind === 'receipt' ? 8192 : 65536))
  return result.value
}
test('mounted record rejects identity and progress writes without changing the business revision', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await bindTasks(f, 'flow', ['R'])
  dto(await f.execute('workflows_assign', { request: { sessionId: 'child', workflowId: 'flow', ticketIds: ['R'] } }))
  const read = async () => dto(await f.execute('workflows_record', { request: { action: 'read' } }))
  assert.equal((await read()).revisions.business, 0)
  for (const agent of [f.root, f.child]) for (const command of [
    { action: 'put-workflow', value: { title: 'References', axes: [] } },
    { action: 'put-task-reference', localTicketId: 'R', value: reference() },
    { action: 'set-task-progress', localTicketId: 'R', value: { status: 'blocked' } },
  ]) {
    const rejected = await f.execute('workflows_record', { request: { action: 'apply', command: {
      workflowId: 'flow', operationId: 'retired-' + command.action, expectedRevision: 0, ...command,
    } } }, agent)
    assert.equal(rejected.isError, true, command.action)
  }
  const current = await read()
  assert.equal(current.revisions.business, 0)
  assert.equal(current.collections['task-reference'].total, 0)
  assert.equal(current.windows.T, undefined)
})

test('mounted owner history locators and cursors never grant access to a mapped child', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  let revision = 0
  const seed = command => f.runtime.seedLegacyIdentity(caller('root'), 'root', {
    operationId: 'reference-' + revision, expectedRevision: revision++, workflowId: 'flow', ...command,
  }, signal())
  await seed({ action: 'put-workflow', value: { title: 'References', axes: [] } })
  for (const localTicketId of ['A', 'B']) {
    await seed({ action: 'put-task-reference', localTicketId, value: { ...reference(), source: { ...reference().source, taskId: localTicketId } } })
  }
  await bindTasks(f, 'flow', ['A', 'B'])
  dto(await f.execute('workflows_assign', { request: { sessionId: 'child', workflowId: 'flow', ticketIds: ['A', 'B'] } }))
  const current = dto(await f.execute('workflows_record', { request: { action: 'read' } }, f.child))
  const readScope = () => f.execute('workflows_record', { request: { action: 'detail', locator: current.scopeDetail.locator } }, f.child)
  assert.deepEqual(JSON.parse(dto(await readScope()).data).ticketIds, ['A', 'B'])
  for (const kind of ['ticket', 'window-ticket', 'pending-release', 'decision', 'worktree-binding', 'worktree-observation', 'resource']) {
    assert.equal(current.collections[kind], undefined, kind)
    assert.equal((await f.execute('workflows_record', { request: { action: 'read', query: { kind } } }, f.child)).isError, true, kind)
  }
  assert.equal(current.collections['task-reference'].total, 0)
  const first = dto(await f.execute('workflows_record', { request: { action: 'read', query: { kind: 'task-reference', limit: 1 } } }))
  assert.ok(first.nextCursor)
  const locator = first.rows[0].detail.locator
  const part = dto(await f.execute('workflows_record', { request: { action: 'detail', locator } }))
  assert.equal(JSON.parse(part.data).value.source.kind, 'external')
  assert.equal(part.done, true)
  assert.equal((await f.execute('workflows_record', { request: { action: 'detail', locator } }, f.child)).isError, true)
  dto(await f.execute('workflows_assign', { request: { sessionId: 'child', workflowId: 'flow', ticketIds: ['A'] } }))
  assert.equal((await readScope()).isError, true, 'a once-valid assignment locator is stale after narrowing')
  const staleDetail = await f.execute('workflows_record', { request: { action: 'detail', locator } }, f.child)
  const stalePage = await f.execute('workflows_record', { request: { action: 'read', query: { kind: 'task-reference', limit: 1, cursor: first.nextCursor } } }, f.child)
  assert.equal(staleDetail.isError, true)
  assert.equal(stalePage.isError, true)
  const snapshot = await f.runtime.readSession(caller('child'), 'child', signal())
  assert.deepEqual(snapshot.assignment.ticketIds, ['A'])
  assert.deepEqual(snapshot.records.taskReferences, [])
})

test('runtime scope partition prevents hot prepared or failing-source replay after an ancestor narrows', async t => {
  const f = await ready(t)
  await bindTasks(f, 'flow', ['A', 'B'])
  const storage = f.units.get('runtime_bindings')
  await f.assign('old-child', 'flow', ['A'])
  const narrow = await parentGrant(storage, 'old-child')
  await f.assign('old-child', 'flow', ['A', 'B'])
  await child(f, 'grandchild', 'old-child')
  await f.assign('grandchild', 'flow', ['A', 'B'], 'old-child')
  const first = await f.runtime.preStep(caller('grandchild'), signal(), [], '1:1')
  assert.match(workerText(first), /"ticketIds":\["A","B"\]/)
  // Simulate another runtime's CAS: no local touchState invalidation can hide a bad key.
  await replaceParent(storage, 'old-child', narrow)
  f.ports.readPolicyGrants = async () => { throw new Error('source read failed after scope verification') }
  const failed = await f.runtime.preStep(caller('grandchild'), signal(), [], '2:1')
  assert.doesNotMatch(workerText(failed), /"B"/)
  assert.match(JSON.stringify(failed), /unavailable|unknown/)
})

test('reference source cleanup suppresses old captures across compact and reopen without deleting the current reference', async t => {
  const f = await withHistory(t)
  await f.apply('put-task-reference', { localTicketId: 'R', value: { ...reference(), locator: 'PRIVATE-old-reference-marker' } })
  await f.apply('put-task-reference', { localTicketId: 'R', value: { ...reference(), locator: 'current-reference-pointer' } })
  const before = await f.read(), expectedRevision = before.records.revision
  const input = { action: 'purge-source', domain: 'records', request: { operationId: 'cleanup-reference', expectedRevision, throughRevision: expectedRevision, targets: [{ kind: 'task-reference', workflowId: 'flow', localTicketId: 'R' }] } }
  const result = await f.runtime.historyAction(caller('root'), 'root', input, signal())
  assert.equal(result.sourceRecordsDeleted, true)
  assert.equal(result.nativeConversationDeleted, false)
  assert.equal((await f.read()).records.taskReferences[0].value.locator, 'current-reference-pointer')
  const compact = await f.runtime.historyAction(caller('root'), 'root', { action: 'compact-source', domain: 'records', request: { operationId: 'compact-reference', expectedRevision: (await f.read()).records.revision } }, signal())
  assert.equal(compact.nativeConversationDeleted, false)
  await f.reopen()
  const after = await f.read()
  assert.equal(after.records.taskReferences[0].history.length, 1)
  assert.equal(after.records.taskReferences[0].value.locator, 'current-reference-pointer')
  const page = await f.runtime.historyAction(caller('root'), 'root', { action: 'query', query: { kind: 'task-reference' } }, signal())
  const detail = await f.runtime.historyAction(caller('root'), 'root', { action: 'detail', historyIds: page.rows.map(row => row.historyId) }, signal())
  assert.doesNotMatch(JSON.stringify(detail), /PRIVATE-old-reference-marker/)
  assert.match(JSON.stringify(detail), /current-reference-pointer/)
  assert.equal((await f.runtime.historyAction(caller('root'), 'root', input, signal())).replayed, true)
})

test('T injection exposes only a configured reference value and never restores excluded identities', async t => {
  const initialPolicy = { ...policy(), policyVersion: 2, workspaceOverrides: { W: { windows: { injectT: true } } } }
  const f = await fixture(t, { initialPolicy, known: true })
  await f.apply('put-workflow', { value: { title: 'Required-group', axes: [] } })
  for (const id of ['Included', 'Excluded']) await f.apply('put-task-reference', { localTicketId: id, value: ref(id + '-identity') })
  await f.runtime.historyAction(caller('root'), 'root', { action: 'set-context', kind: 'task-reference', recordId: JSON.stringify(['flow', 'Excluded']), included: false }, signal())
  await f.runtime.historyAction(caller('root'), 'root', { action: 'set-context', kind: 'workflow', recordId: 'flow', included: false }, signal())
  const message = await f.runtime.preStep(caller('root'), signal(), [], '1:1')
  const text = message[0].content.find(row => row.type === 'text').text
  const facts = JSON.parse(text.slice(text.indexOf('{\"sessionId\"')))
  assert.deepEqual(facts.records.taskReferences.rows.map(row => row.localTicketId), ['Included'])
  assert.equal(facts.records.taskReferences.total, 1)
  assert.deepEqual(facts.records.workflows, [])
  assert.equal(facts.references.T, 2)
  assert.equal(facts.windows.T, undefined)
  assert.doesNotMatch(text, /Excluded-identity|Required-group|window-ticket|pending-release/)
  await f.save({ ...policy(), policyVersion: 2 })
  const [hidden] = await f.runtime.preStep(caller('root'), signal(), [], '2:1')
  const after = JSON.parse(hidden.content[0].text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
  assert.deepEqual(after.records.taskReferences.rows.map(row => row.localTicketId), ['Included'])
  assert.equal(after.references.T, undefined)
  assert.equal(after.windows.T, undefined)
})

test('assignment CAS retry rechecks the effective ancestor scope of the exact old runtime document', async t => {
  const f = await ready(t)
  await bindTasks(f, 'flow', ['A', 'B'])
  const storage = f.units.get('runtime_bindings')
  await f.assign('old-child', 'flow', ['A'])
  const narrow = await parentGrant(storage, 'old-child')
  await f.assign('old-child', 'flow', ['A', 'B'])
  await child(f, 'grandchild', 'old-child')
  await f.assign('grandchild', 'flow', ['A', 'B'], 'old-child')
  await child(f, 'target', 'grandchild')
  const cas = storage.compareAndSwap.bind(storage)
  let raced = false
  storage.compareAndSwap = async (revision, next) => {
    if (!raced && next.assignments.some(row => row.sessionId === 'target')) {
      raced = true
      await replaceParent(storage, 'old-child', narrow, storage.read.bind(storage), cas)
      return false
    }
    return cas(revision, next)
  }
  await assert.rejects(f.assign('target', 'flow', ['B'], 'grandchild'), { code: 'access-denied' })
  assert.equal(raced, true)
  assert.deepEqual((await f.read('target')).records.scope, { kind: 'assigned', workflowId: null, ticketIds: [] })
})

test('opt-in delegate accepts document handles and refuses unreadable documents before native creation', async t => {
  const f = await ready(t)
  await bindTasks(f, 'flow', ['R'])
  let calls = 0
  f.ports.flushSession = async () => true
  f.ports.createContinuable = async (exec, request) => {
    calls++
    await f.created(actualAgent(request.childId, { parent: exec.agent.id, managed: true }))
    return { childId: request.childId, messageId: 'accepted-' + calls }
  }
  const input = { description: 'Reference lane', prompt: 'Use existing source task', operationId: 'reference-delegate', workflowId: 'flow', ticketIds: ['R'] }
  const result = await f.runtime.delegate(caller('root'), input, f.exec())
  assert.equal(result.accepted, true)
  assert.equal(result.assignment, 'granted')
  assert.deepEqual((await f.read(result.childId)).assignment.ticketIds, ['R'])
  assert.equal((await f.read()).records.taskReferences.length, 0)
  const replay = await f.runtime.delegate(caller('root'), input, f.exec())
  assert.equal(replay.replayed, true)
  assert.equal(calls, 1)
  f.ports.readDeliverySource = async () => { throw new Error('document unreadable') }
  await assert.rejects(f.runtime.delegate(caller('root'), { ...input, operationId: 'blocked-delegate' }, f.exec()), { code: 'invalid-input' })
  assert.equal(calls, 1)
})

test('delegate revalidates referenced admission after preparation rather than relying on its first successful local read', async t => {
  const f = await ready(t)
  await bindTasks(f, 'flow', ['R'])
  let created = 0
  const open = f.ports.openUnitStorage.bind(f.ports)
  let prepared = false
  f.ports.openUnitStorage = async (name, parse) => {
    const store = await open(name, parse)
    if (name.startsWith('delegation_')) {
      prepared = true
      f.ports.readDeliverySource = async () => { throw new Error('document lost during preparation') }
    }
    return store
  }
  f.ports.createContinuable = async () => { created++; throw new Error('must not create') }
  await assert.rejects(f.runtime.delegate(caller('root'), { description: 'Prepared lane', prompt: 'Use reference', workflowId: 'flow', ticketIds: ['R'] }, f.exec()), { code: 'invalid-input' })
  assert.equal(prepared, true)
  assert.equal(created, 0)
})

test('one admitted step installs at most one view across scope changes and identity failures in source and mounted runtimes', async t => {
  for (const mounted of [false, true]) await t.test(mounted ? 'mounted' : 'source', async t => {
    const f = mounted ? await mountedFixture(t) : await fixture(t, { initialPolicy: policy(), known: true })
    if (mounted) await f.saveEnabledFixturePolicy(policy())
    const childId = mounted ? 'child' : 'old-child', who = caller(childId)
    await bindTasks(f, 'flow', ['A', 'B'])
    const assign = ticketIds => f.runtime.assign(caller('root'), { sessionId: childId, workflowId: 'flow', ticketIds }, signal())
    await assign(['A', 'B'])
    const first = await f.runtime.preStep(who, signal(), [], '1:1')
    assert.equal(first.length, 1)
    const original = JSON.stringify(first[0])
    assert.match(workerText(first), /"ticketIds":\["A","B"\]/)
    await assign(['A'])
    assert.equal((await f.runtime.preStep(who, signal(), first, '1:1')).length, 0, 'scope partition must not create a second per-step installation slot')
    const narrowed = await f.runtime.preStep(who, signal(), first, '2:1')
    assert.equal(narrowed.length, 1)
    assert.match(workerText(narrowed), /"ticketIds":\["A"\]/)
    assert.equal(JSON.stringify(first[0]), original, 'already admitted native history is never rewritten')
    const ports = mounted ? f.mounted.ports : f.ports, resolve = ports.authority.resolveSession
    ports.authority.resolveSession = async () => { throw new Error('identity unavailable') }
    assert.deepEqual(await f.runtime.preStep(who, signal(), narrowed, '2:1'), [], 'no second message in the narrowed step')
    const failed = await f.runtime.preStep(who, signal(), narrowed, '3:1')
    assert.deepEqual(failed, [], 'unknown worker authorization cannot inject even a diagnostic')
    ports.authority.resolveSession = resolve
    const recoveryStep = '3:1'
    const recovered = await f.runtime.preStep(who, signal(), failed, recoveryStep)
    assert.equal(recovered.length, 1, 'a silent attempt did not occupy the snapshot slot')
    assert.match(workerText(recovered), /"ticketIds":\["A"\]/)
    assert.deepEqual(await f.runtime.preStep(who, signal(), recovered, recoveryStep), [], 'one installation after recovery')
  })
})

test('external ancestor widening during snapshot reads cannot cache a broad body under an earlier narrow scope', async t => {
  for (const mounted of [false, true]) for (const widenAt of [1, 3]) await t.test((mounted ? 'mounted' : 'source') + ': widen at read ' + widenAt, async t => {
    const f = mounted ? await mountedFixture(t) : await fixture(t, { initialPolicy: policy(), known: true })
    if (mounted) await f.runtime.savePolicy(operator, policy(), 0, signal())
    const parentId = mounted ? 'child' : 'old-child', grandchildId = 'scope-race-grandchild'
    await bindTasks(f, 'flow', ['A', 'B'])
    const assign = (parent, target, ticketIds) => f.runtime.assign(caller(parent), { sessionId: target, workflowId: 'flow', ticketIds }, signal())
    await assign('root', parentId, ['A', 'B'])
    const grandchild = actualAgent(grandchildId, { parent: parentId, managed: true })
    f.agents.set(grandchild.id, grandchild)
    await f.runtime.created(caller(grandchild.id), signal(), grandchild)
    await assign(parentId, grandchild.id, ['A', 'B'])
    const store = mounted ? f.runtimeStorage : f.units.get('runtime_bindings'), read = store.read.bind(store), cas = store.compareAndSwap.bind(store)
    const broad = await parentGrant(store, parentId)
    await assign('root', parentId, ['A'])
    const narrow = await parentGrant(store, parentId)
    let calls = 0, fired = false
    store.read = async () => {
      const old = await read()
      if (++calls === widenAt) { fired = true; await replaceParent(store, parentId, broad, read, cas) }
      return old
    }
    const first = await f.runtime.preStep(caller(grandchild.id), signal(), [], '1:1')
    store.read = read
    assert.equal(fired, true)
    await replaceParent(store, parentId, narrow)
    const identity = await f.runtime.readModelIdentity(caller(grandchild.id), grandchild.id, signal())
    assert.deepEqual(identity.scope.ticketIds, ['A'])
    const ports = mounted ? f.mounted.ports : f.ports
    ports.readPolicyGrants = async () => { throw new Error('source unavailable after the narrow scope was proved') }
    const second = await f.runtime.preStep(caller(grandchild.id), signal(), [], '2:1')
    assert.doesNotMatch(workerText(first), /"B"/, 'a body collected under another scope must not be published under the initial narrow proof')
    assert.doesNotMatch(workerText(second), /"B"/, 'a mixed authorization cut must never become a fresh or stale narrow-key cache entry')
  })
})

test('external ancestor narrowing during a refresh never republishes an earlier verified broader body as stale', async t => {
  for (const mounted of [false, true]) for (const narrowAt of [1, 3]) await t.test((mounted ? 'mounted' : 'source') + ': narrow at read ' + narrowAt, async t => {
    const f = mounted ? await mountedFixture(t) : await fixture(t, { initialPolicy: policy(), known: true })
    if (mounted) await f.runtime.savePolicy(operator, policy(), 0, signal())
    const parentId = mounted ? 'child' : 'old-child', grandchildId = 'scope-narrow-grandchild'
    await bindTasks(f, 'flow', ['A', 'B'])
    const assign = (parent, target, ticketIds) => f.runtime.assign(caller(parent), { sessionId: target, workflowId: 'flow', ticketIds }, signal())
    const store = mounted ? f.runtimeStorage : f.units.get('runtime_bindings'), read = store.read.bind(store), cas = store.compareAndSwap.bind(store)
    await assign('root', parentId, ['A'])
    const narrow = await parentGrant(store, parentId)
    await assign('root', parentId, ['A', 'B'])
    const grandchild = actualAgent(grandchildId, { parent: parentId, managed: true })
    f.agents.set(grandchild.id, grandchild)
    await f.runtime.created(caller(grandchild.id), signal(), grandchild)
    await assign(parentId, grandchild.id, ['A', 'B'])
    const first = await f.runtime.preStep(caller(grandchild.id), signal(), [], '1:1')
    assert.match(workerText(first), /"ticketIds":\["A","B"\]/)
    await f.runtime.serializePolicyPermission(async () => {})
    let calls = 0, fired = false
    store.read = async () => {
      const old = await read()
      if (++calls === narrowAt) {
        fired = true
        await replaceParent(store, parentId, narrow, read, cas)
      }
      return old
    }
    const narrowed = await f.runtime.preStep(caller(grandchild.id), signal(), first, '2:1')
    store.read = read
    assert.equal(fired, true)
    assert.doesNotMatch(workerText(narrowed), /"B"/, 'a rejected refresh must not publish the old broad verified body as stale')
    const identity = await f.runtime.readModelIdentity(caller(grandchild.id), grandchild.id, signal())
    assert.deepEqual(identity.scope.ticketIds, ['A'])
    const next = await f.runtime.preStep(caller(grandchild.id), signal(), narrowed, '3:1')
    assert.doesNotMatch(workerText(next), /"B"/)
  })
})

test('model current and assignment source never return a wider body with an earlier narrower identity', async t => {
  for (const mounted of [false, true]) for (const mode of ['current', 'source']) await t.test((mounted ? 'mounted' : 'source') + ': ' + mode, async t => {
    const f = mounted ? await mountedFixture(t) : await fixture(t, { initialPolicy: policy(), known: true })
    if (mounted) await f.runtime.savePolicy(operator, policy(), 0, signal())
    const parentId = mounted ? 'child' : 'old-child', grandchildId = 'model-race-grandchild'
    await bindTasks(f, 'flow', ['A', 'B'])
    await f.runtime.assign(caller('root'), { sessionId: parentId, workflowId: 'flow', ticketIds: ['A', 'B'] }, signal())
    const grandchild = actualAgent(grandchildId, { parent: parentId, managed: true })
    f.agents.set(grandchild.id, grandchild)
    await f.runtime.created(caller(grandchild.id), signal(), grandchild)
    await f.runtime.assign(caller(parentId), { sessionId: grandchild.id, workflowId: 'flow', ticketIds: ['A', 'B'] }, signal())
    const store = mounted ? f.runtimeStorage : f.units.get('runtime_bindings'), read = store.read.bind(store), cas = store.compareAndSwap.bind(store)
    const broad = await parentGrant(store, parentId)
    await f.runtime.assign(caller('root'), { sessionId: parentId, workflowId: 'flow', ticketIds: ['A'] }, signal())
    let fired = false
    store.read = async () => {
      const old = await read()
      if (!fired) {
        fired = true
        await replaceParent(store, parentId, broad, read, cas)
      }
      return old
    }
    const reading = mode === 'current' ? f.runtime.readModelCurrent(caller(grandchild.id), grandchild.id, signal()) : f.runtime.readModelSource(caller(grandchild.id), grandchild.id, { domain: 'assignment', key: sourceKey('assignment', grandchild.id) }, signal())
    await assert.rejects(reading, { code: 'revision-conflict' })
    store.read = read
    assert.equal(fired, true)
  })
})

test('mounted assignment keeps same-number batch handles distinct without registering either task', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const call = async (name, request, who) => dto(await f.execute(name, { request }, who))
  const read = (who) => call('workflows_record', { action: 'read' }, who)
  const workflowId = 'flow'
  const sources = new Map()
  f.runtimePorts.readDeliverySource = async (_, path) => ({ root: '/fixture', text: sources.get(path) })
  for (const [expectedRevision, batch] of ['B07', 'B08'].entries()) {
    const source = `plans/${batch}/delivery.md`
    const doc = { revision: 1, batch, nodes: [{ node: 'D20', stage: 'ready' }] }
    sources.set(source, ['## delivery', '```json', JSON.stringify(doc), '```'].join('\n'))
    await call('workflows_mapping', { action: 'map', expectedRevision, operationId: 'map-' + batch,
      mapping: { workflowId, batch, source, section: 'delivery', rows: 'nodes', key: ['batch', 'node'],
        display: { stage: 'stage' }, occupancy: { idle: ['ready'] } },
    })
  }
  const view = await read()
  assert.equal(view.collections.ticket, undefined)
  assert.equal(view.collections['task-reference'].total, 0)
  assert.equal(view.windows.T, undefined)
  await call('workflows_assign', { sessionId: 'child', workflowId, ticketIds: ['B07/D20'] })
  const childView = await read(f.child)
  const handles = async view => {
    const part = await call('workflows_record', { action: 'detail', locator: view.scopeDetail.locator }, f.child)
    assert.equal(part.done, true)
    return JSON.parse(part.data).ticketIds
  }
  assert.deepEqual(await handles(childView), ['B07/D20'])
  assert.equal(childView.collections['task-reference'].total, 0)
  const invalid = await f.execute('workflows_assign', { request: { sessionId: 'child', workflowId, ticketIds: ['D20'] } })
  assert.equal(invalid.isError, true)
  assert.deepEqual(await handles(await read(f.child)), ['B07/D20'])
  await call('workflows_assign', { sessionId: 'child', workflowId, ticketIds: ['B08/D20'] })
  assert.deepEqual(await handles(await read(f.child)), ['B08/D20'])
})
