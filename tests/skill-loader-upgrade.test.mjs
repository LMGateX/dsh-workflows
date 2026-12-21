import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive, archiveOptions } from './fixtures/skill-loader-web/switch.mjs'

const run = promisify(execFile)
const worker = new URL('./fixtures/skill-loader-web/upgrade.mjs', import.meta.url)
const previous = '8a3981ebb369384355789672f0734da044ea671c34f380f5f6f1d2a8bd040987'

test('Web upgrades 0.16.0 directly and restores the native reader, use, assignment, task, decision and T', archiveOptions, async t => {
  const { home, http } = await isolatedWeb(t)
  await archive(t, home)
  const source = join(home, 'old')
  const snapshot = join(home, 'old.tar')
  await mkdir(source)
  const { stdout } = await run('git', ['rev-parse', 'v0.16.0^{commit}'])
  assert.equal(stdout.trim(), 'e6ee6f52ea7cfb8df244b739bcbd15da64a7c91f')
  await run('git', ['archive', '--output', snapshot, 'v0.16.0'])
  await run('tar', ['-xf', snapshot, '-C', source])
  await run('pnpm', ['--dir', source, 'pack', '--json', '--skip-manifest-obfuscation', '--pack-destination', home])
  const file = join(home, 'lmgatex-dsh-workflows-0.16.0.tgz')
  await chmod(file, 0o444)
  const check = async () => assert.equal(createHash('sha256').update(await readFile(file)).digest('hex'), previous)
  await check()
  const cold = (phase, saved) => http(worker, { phase, saved }, result => result)
  const installed = await cold('install')
  assert.equal(installed.application, 'applied')
  const { saved, ...updated } = await cold('upgrade')
  t.diagnostic(JSON.stringify(updated))
  assert.equal(updated.changed, true)
  assert.ok(['applied', 'restart-required'].includes(updated.application))
  assert.ok(saved.child && saved.child !== saved.session)
  assert.deepEqual(await cold('cold', saved), { restored: true })
  assert.deepEqual(await cold('reopen', saved), { restored: true })
  await check()
})
