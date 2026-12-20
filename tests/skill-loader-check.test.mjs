import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive, archiveOptions } from './fixtures/skill-loader-web/switch.mjs'

const worker = new URL('./fixtures/skill-loader-web/check.mjs', import.meta.url)

test('installed Web checks the bodies supplied to the current step', archiveOptions, async t => {
  const { home, cold } = await isolatedWeb(t)
  await archive(t, home)
  await cold(worker, { install: join(home, 'workflows.tgz') })
  const verify = (name, phase) => t.test(name, async () => {
    assert.equal(await cold(worker, { phase }), phase)
  })
  await verify('PTC keeps the business result and waits until the next step to count a repair', 'tail')
  await verify('first and updated SDKs expose a strict read-only check, not a business gate', 'contract')
  await verify('compaction restores the same references but a tighter route cannot claim delivery', 'pressure')
  await verify('a completed tail cannot survive withdrawal and reopening does not resume old uses', 'withdraw')
  await verify('a source shadow between PTC calls blocks only the dependent change', 'shadow')
  await verify('the installed guide supplies four methods; the same complete pair serves different outcomes', 'authoring')
})
