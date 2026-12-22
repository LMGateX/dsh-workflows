import assert from 'node:assert/strict'
import test from 'node:test'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive, archiveOptions } from './fixtures/skill-loader-web/switch.mjs'

const worker = new URL('./fixtures/skill-loader-web/delivery-switch.mjs', import.meta.url)

for (const preset of ['standard', 'ptc']) {
  test(`${preset}: workspace switches preserve in-flight delivery and do not revoke pending mail`, archiveOptions, async t => {
    const { cold, home } = await isolatedWeb(t)
    const install = await archive(t, home)
    const result = await cold(worker, { install, preset })
    assert.deepEqual(result, ['native', 'notice', 'notice', 'native'])
  })
}
