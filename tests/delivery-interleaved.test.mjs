import assert from 'node:assert/strict'
import test from 'node:test'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive, archiveOptions } from './fixtures/skill-loader-web/switch.mjs'

const worker = new URL('./fixtures/skill-loader-web/delivery-interleaved.mjs', import.meta.url)

for (const takeover of [false, true]) {
  const behavior = takeover ? 'workspace notices preserve interleaved originals and independent disposition'
    : 'native interleaved originals wake the lead once each'
  test(`${behavior}; replies reach busy and idle children`, archiveOptions, async t => {
    const { cold, home } = await isolatedWeb(t)
    const install = await archive(t, home)
    const result = await cold(worker, { install, takeover })
    for (const preset of ['standard', 'ptc']) {
      assert.deepEqual(result[preset], ['omitted', 'risk'])
    }
  })
}
