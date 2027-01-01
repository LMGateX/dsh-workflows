import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive, archiveOptions } from './fixtures/skill-loader-web/switch.mjs'

const worker = new URL('./fixtures/skill-loader-web/settings.mjs', import.meta.url)

test('installed Web isolates policy withdrawals, retained preset revisions and stale saves', archiveOptions, async t => {
  const { home, cold } = await isolatedWeb(t)
  await archive(t, home)
  const scopes = await cold(worker, { install: join(home, 'workflows.tgz') })
  await t.test('only inheriting workspaces lose uses; ordinary reads remain available', async () => {
    assert.equal(await cold(worker, { scopes, phase: 'inherit' }), 'inherit')
  })
  await t.test('a retained Agent and the current preset report their own actual modules', async () => {
    assert.equal(await cold(worker, { phase: 'revisions' }), 'revisions')
  })
  await t.test('both compacted Standard and PTC sessions switch back and forth without a new use', async () => {
    const saved = await cold(worker, { phase: 'resume', managed: true })
    for (const managed of [false, true]) assert.deepEqual(await cold(worker, { phase: 'resume', saved, managed }), saved)
  })
  await t.test('native rollback rejects a nearer copy of skill on both roots', async () => {
    const saved = await cold(worker, { phase: 'resume', managed: true })
    assert.equal(await cold(worker, { phase: 'shadow', saved }), 'shadow')
  })
})
