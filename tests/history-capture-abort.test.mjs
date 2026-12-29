import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { deferred, fixture, caller, operator, seedLegacyHistory, policy, signal } from './fixtures/runtime-host.mjs'

const workflow = { title: 'History identities', axes: [] }

const text = messages => messages.map(message => message.content[0].text).join('')
const unitName = (kind, instance, length) => kind + '_' + createHash('sha256').update(instance).digest('hex').slice(0, length)
// An actual, independent source-maintenance write must traverse the same effect FIFO.
const compactOther = (f, expectedRevision, operationId) => f.runtime.historyAction(operator, 'other', {
  action: 'compact-source', domain: 'records', request: { expectedRevision, operationId },
}, signal())
async function ready(t) {
  const f = await fixture(t, { known: true, initialPolicy: policy() })
  for (const id of ['root', 'other']) await f.apply('put-workflow', { value: workflow }, id)
  await seedLegacyHistory(f)
  const first = await f.read(), otherView = await f.read('other')
  const history = f.units.get(unitName('history', first.instance.instrumentInstanceId, 56))
  const query = (control = signal()) => f.runtime.historyAction(operator, 'root', { action: 'query', query: { kind: 'workflow' } }, control)
  const page = await query()
  assert.equal(page.total, 1)
  const historyIds = [page.rows[0].historyId]
  const purge = control => f.runtime.historyAction(operator, 'root', { action: 'purge', historyIds, archivedOnly: false }, control)
  return { f, otherView, history, historyIds, purge, query }
}

for (const action of ['query', 'detail']) test(`aborted retained ${action} releases other owners without a late write`, { timeout: 8000 }, async t => {
  const { f, otherView, history, query, historyIds } = await ready(t)
  const entered = deferred(), release = deferred(), control = new AbortController()
  const read = history.read.bind(history), before = await read()
  history.read = async () => { entered.resolve(); await release.promise; return read() }
  const pending = action === 'query' ? query(control.signal) : f.runtime.historyAction(operator, 'root', { action, historyIds }, control.signal)
  const rejected = assert.rejects(pending, error => error === control.signal.reason)
  try {
    await entered.promise
    control.abort(new Error('operator cancelled history read'))
    await rejected
    assert.equal((await compactOther(f, otherView.records.revision, 'independent')).sourceOutcome, 'completed')
  } finally { release.resolve() }
  await tick()
  assert.deepEqual(await read(), before)
  assert.equal((await query()).total, 1)
})

for (const outcome of ['acknowledged', 'revision conflict', 'unknown acknowledgement']) {
  test(`an operator history purge stays serialized after cancellation: ${outcome}`, { timeout: 8000 }, async t => {
    const { f, otherView, history, purge, query } = await ready(t)
    const control = new AbortController()
    const read = history.read.bind(history), cas = history.compareAndSwap.bind(history)
    const version = (await read()).revision

    const entered = deferred(), release = deferred(), order = []
    let attempts = 0
    history.compareAndSwap = async (...args) => {
      if (++attempts !== 1) return cas(...args)
      entered.resolve()
      await release.promise
      try {
        if (outcome === 'revision conflict') return false
        const committed = await cas(...args)
        if (outcome === 'unknown acknowledgement') throw new Error('fixture private CAS acknowledgement lost after persistence')
        return committed
      } finally { order.push('CAS finished') }
    }
    const preparing = purge(control.signal)
    let writing
    try {
      await entered.promise
      writing = compactOther(f, otherView.records.revision, 'QUEUED').then(result => {
        order.push('unrelated write finished')
        return result
      })
      control.abort(new Error('cancel after submission'))
      await tick()
      assert.deepEqual(order, [], 'a submitted CAS must keep the shared effect permit')
      assert.equal(attempts, 1)
    } finally {
      release.resolve()
      await Promise.allSettled([preparing, writing])
    }
    assert.deepEqual(order, ['CAS finished', 'unrelated write finished'])
    assert.equal((await writing).sourceOutcome, 'completed')
    assert.equal(attempts, 1, 'even a false CAS cannot retry under the aborted scope')
    assert.equal((await read()).revision, outcome === 'revision conflict' ? version : version + 1)
    if (outcome === 'revision conflict') await assert.rejects(preparing, error => error === control.signal.reason)
    else if (outcome === 'unknown acknowledgement') await assert.rejects(preparing, /acknowledgement lost/)
    else assert.equal((await preparing).operation.action.action, 'purge')
    const recovered = await f.runtime.preStep(caller('root'), signal(), [], '5:2')
    assert.match(text(recovered), outcome === 'acknowledged' ? /Current runtime facts/ : /durability-commit-failed/)
    assert.doesNotMatch(text(recovered), /fixture private|History identities/)
    assert.equal((await query()).rows[0].purged, outcome !== 'revision conflict')
    if (outcome === 'revision conflict') await purge(signal())
    assert.equal((await query()).rows[0].purged, true)
    assert.equal(attempts, outcome === 'revision conflict' ? 2 : 1)
    await f.reopen()
    assert.match(text(await f.runtime.preStep(caller('root'), signal(), [], '6:1')), /Current runtime facts/)
  })
}
