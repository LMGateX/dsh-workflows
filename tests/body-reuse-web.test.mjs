import assert from 'node:assert/strict'
import test from 'node:test'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive, archiveOptions } from './fixtures/skill-loader-web/switch.mjs'

const worker = new URL('./fixtures/skill-loader-web/body-reuse.mjs', import.meta.url)

test('stock and enhanced Web requests preserve the ordinary original and one authorized method until compaction', archiveOptions, async t => {
  const { home, cold } = await isolatedWeb(t)
  const install = await archive(t, home)
  const stock = await cold(worker, { install, phase: 'stock' })
  const enhanced = await cold(worker, { phase: 'enhanced' })
  t.diagnostic(JSON.stringify({ stock, enhanced }))
  for (const preset of ['standard', 'ptc']) {
    assert.deepEqual(stock[preset], [1, 1, 0, 1])
    assert.deepEqual(enhanced[preset], [1, 1, 2, 2, 1])
  }
})

test('Inbox list, split inspections and exact rereads share originals without rewriting program values', archiveOptions, async t => {
  const { home, cold } = await isolatedWeb(t)
  const install = await archive(t, home)
  const copies = await cold(worker, { install, phase: 'inbox' })
  t.diagnostic(JSON.stringify(copies))
  assert.deepEqual(copies.standard, [1, 1, 2])
  assert.deepEqual(copies.ptc, [1, 1, 1, 1, 2, [2, 1], [2, 1]])
})

test('Inbox incremental reads exclude only known versions; forced reads restore compacted pending mail', archiveOptions, async t => {
  const { home, cold } = await isolatedWeb(t)
  const install = await archive(t, home)
  const copies = await cold(worker, { install, phase: 'incremental' })
  t.diagnostic(JSON.stringify(copies))
  for (const preset of ['standard', 'ptc']) {
    assert.deepEqual(copies[preset], [[1, 1], [1, 1], [0, 0], [1, 0], [2, 1]])
  }
})
