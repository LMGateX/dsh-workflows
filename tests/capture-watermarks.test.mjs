import assert from 'node:assert/strict'
import { test } from 'node:test'
import { operator, fixture, caller, signal, policy } from './fixtures/runtime-host.mjs'

const workflow = { title: 'History identities', axes: [] }

test('cold reads, retained source changes and current policy saves never backfill history', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.apply('put-workflow', { value: workflow })
  const c = caller('root'), s = signal()
  await f.runtime.preStep(c, s, [], '1:1')

  const histories = () => [...f.units.keys()].filter(name => name.startsWith('history_'))
  assert.deepEqual(histories(), [])
  await f.save(policy({ enabled: true, ticketWindowSize: 7 }))
  await f.read()
  assert.deepEqual(histories(), [])

  await f.apply('put-task-reference', { localTicketId: 'T1', value: { source: { kind: 'unverified' }, locator: 'T1' } })
  // An independent pre-upgrade writer does not notify the running projection.
  await f.reopen()
  await f.runtime.preStep(c, s, [], '2:1')
  assert.deepEqual(histories(), [])
  const page = await f.runtime.historyAction(operator, 'root', { action: 'query', query: {} }, signal())
  assert.equal(page.total, 0)
  assert.equal(page.sourceRevisions.records, 2)
  assert.equal(histories().length, 1)
  assert.equal(await f.units.get(histories()[0]).read(), undefined, 'query does not even write an empty history')
})
