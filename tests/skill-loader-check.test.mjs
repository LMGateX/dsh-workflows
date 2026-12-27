import assert from 'node:assert/strict'
import { isAbsolute, join } from 'node:path'
import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises'
import { webCases } from '../scripts/lib/web-cases.mjs'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive, archiveOptions } from './fixtures/skill-loader-web/switch.mjs'

export const { test, titles } = webCases(import.meta.url)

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
  await verify('compaction restores both references and the smaller method remains available on a tight route', 'pressure')
  await verify('a completed tail cannot survive withdrawal and reopening does not resume old uses', 'withdraw')
  await verify('a source shadow between PTC calls blocks only the dependent change', 'shadow')
  await verify('the installed guide supplies four methods; the same complete pair serves different outcomes', 'authoring')
})

// Only an explicitly supplied and verified release, never a user workspace or current binding.
const engineering = process.env.DSH_WORKFLOWS_ENGINEERING_ROOT
for (const takeover of [false, true]) test(takeover
  ? 'engineering methods and a selected inbox original coexist through compaction and cold Web reassembly'
  : 'both engineering role pairs and specialties survive cold Web reassembly', {
  skip: !engineering && process.env.DSH_SKILL_LOADER_REQUIRED !== '1' && 'requires the pinned engineering workflow release',
}, async t => {
  assert(engineering && isAbsolute(engineering), 'set DSH_WORKFLOWS_ENGINEERING_ROOT to the verified v0.11.0 release directory')
  const manifest = await readFile(join(engineering, 'SHA256SUMS'))
  const digest = bytes => createHash('sha256').update(bytes).digest('hex')
  assert.equal(digest(manifest), '6bf0e52f394fa1b4f2c7f322225e82fa29cf8904648772bfb94208e115ad29e6')
  const entries = manifest.toString().trimEnd().split('\n').map(line => line.split('  '))
  assert.equal(entries.length, 123)
  assert.equal(entries.filter(([, name]) => name.endsWith('/SKILL.md')).length, 31)
  assert.equal(entries.filter(([, name]) => name.startsWith('skills/') && name.endsWith('.zh-CN.md')).length, 42)
  const { home, cold } = await isolatedWeb(t)
  await archive(t, home)
  await cold(worker, { install: join(home, 'workflows.tgz') })
  for (const [hash, path] of entries) {
    const source = join(engineering, path)
    assert.ok((await lstat(source)).isFile())
    const bytes = await readFile(source)
    assert.equal(digest(bytes), hash)
    const target = join(home, 'engineering', 'release', path)
    await mkdir(join(target, '..'), { recursive: true })
    await writeFile(target, bytes, { flag: 'wx', mode: 0o444 })
  }
  const ids = await cold(worker, { phase: 'engineering', takeover })
  assert.equal(ids.length, 2)
  assert.equal(await cold(worker, { phase: 'resume-engineering', ids, takeover }), 'resumed')
})
