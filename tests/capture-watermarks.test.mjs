import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixture, caller, signal, policy } from './fixtures/runtime-host.mjs'

const workflow = { title: 'History identities', axes: [] }

// Capture is a projection side effect. Without a source watermark the dedupe index and the
// observation replay run on every rebuild even when no document moved. The projection itself
// always reads the history context once; an extra read here is a capture re-entering the store.
test('an unchanged projection does not re-enter history capture', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.apply('put-workflow', { value: workflow })
  const c = caller('root'), s = signal()
  await f.runtime.preStep(c, s, [], '1:1')

  const name = [...f.units.keys()].find(key => key.startsWith('history_'))
  assert.ok(name, 'the first capture opened a history unit')
  const store = f.units.get(name)
  const read = store.read.bind(store)
  let reads = 0
  store.read = async () => { reads += 1; return read() }

  await new Promise(resolve => setTimeout(resolve, 2100))
  const before = reads
  await f.runtime.preStep(c, s, [], '1:2')
  assert.ok(reads - before <= 1, 'only the projection context read; no capture re-read (got ' + (reads - before) + ')')

  await f.apply('put-task-reference', { localTicketId: 'T1', value: { source: { kind: 'unverified' }, locator: 'T1' } })
  // An independent pre-upgrade writer does not notify the running projection.
  await f.reopen()
  await f.runtime.preStep(c, s, [], '2:1')
  const recorded = (await read()).rows.filter(row => row.kind === 'task-reference')
  assert.deepEqual(recorded.map(row => row.recordId), [JSON.stringify(['flow', 'T1'])])
  const afterApply = reads
  await f.runtime.preStep(c, s, [], '2:2')
  assert.ok(reads - afterApply <= 1, 'the new watermark prevents redundant capture')
  assert.deepEqual((await read()).rows.filter(row => row.kind === 'task-reference'), recorded)
})
