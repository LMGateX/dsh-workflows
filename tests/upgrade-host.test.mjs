import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import test from 'node:test'
import { isolatedWeb, webHostRoot } from '../scripts/skill-loader-web.mjs'
import { verifyExactHost } from '../scripts/verify-silent-request-readiness.mjs'
import { validatePackagePolicy } from '../scripts/verify-package.mjs'

const json = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'))

test('the Web probe matches the release and package policy rejects stale bundle, engine or SDK pins', async () => {
  const release = await json('../package.json')
  const probe = await json('./fixtures/skill-loader-web/bundle/package.json')
  assert.equal(validatePackagePolicy(release).version, '0.38.1')
  assert.throws(() => validatePackagePolicy({ ...release, version: '0.38.0' }), /current release version/)
  assert.equal(release.engines.dsh, '0.4.1-alpha.2')
  assert.equal(probe.engines.dsh, release.engines.dsh)
  for (const [name, version] of Object.entries(probe.peerDependencies)) {
    assert.equal(version, release.peerDependencies[name], name)
  }
  const previous = '0.4.0-rc.1'
  assert.throws(() => validatePackagePolicy({ ...release, engines: { ...release.engines, dsh: previous } }), /engine requirements/)
  const peerDependencies = { ...release.peerDependencies, '@deepseek-ai/dsh-tool-registry-ptc': previous }
  assert.throws(() => validatePackagePolicy({ ...release, peerDependencies }), /peer dependency/)
})

test('silent probes and the isolated Web launcher admit the same exact CLI before boot', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires an isolated installed CLI',
}, async t => {
  const { root, version } = verifyExactHost(process.env.DSH_CONTROLS_HOST_ROOT)
  assert.equal(version, '0.4.1-alpha.2')
  const inputs = { DSH_CONTROLS_HOST_ROOT: root }
  assert.equal(webHostRoot(version, inputs), root)
  for (const [old, key] of [['0.3.0-rc.4', 'DSH_CONTROLS_OLD_HOST_ROOT'], ['0.4.0-alpha.1', 'DSH_CONTROLS_ALPHA1_HOST_ROOT'], ['0.4.0-alpha.2', 'DSH_CONTROLS_ALPHA2_HOST_ROOT'], ['0.4.0-rc.1', 'DSH_CONTROLS_RC1_HOST_ROOT'], ['0.4.1-alpha.1', 'DSH_CONTROLS_041_ALPHA1_HOST_ROOT']]) {
    assert.throws(() => webHostRoot(old, inputs), new RegExp(key))
    assert.throws(() => webHostRoot(old, { ...inputs, [key]: root }), /expected DSH/)
  }
  // Validate inputs only: no profile, child process or Web server is started.
  await isolatedWeb(t)
})

test('the upgrade worker targets the candidate release rather than its predecessor', async () => {
  const { version } = await import('./fixtures/skill-loader-web/upgrade.mjs')
  assert.equal(version, '0.38.1')
})

test('upgrade sessions use the original CLI for setup and switch only when the candidate requires it', async () => {
  const { hasRoleReminders, hasUserBindings, sameEngine, upgradeHost } = await import('./fixtures/skill-loader-web/upgrade-host.mjs')
  for (const [version, expected] of [
    ['0.16.0', '0.3.0-rc.4'], ['0.17.0', '0.3.0-rc.4'], ['0.18.0', '0.3.0-rc.4'], ['0.18.1', '0.3.0-rc.4'],
    ['0.19.0', '0.3.0-rc.4'], ['0.20.0', '0.3.0-rc.4'], ['0.21.0', '0.3.0-rc.4'], ['0.22.0', '0.3.0-rc.4'],
    ['0.23.0', '0.4.0-alpha.1'], ['0.24.0', '0.4.0-alpha.1'], ['0.25.0', '0.4.0-alpha.1'], ['0.25.1', '0.4.0-alpha.1'],
    ['0.26.0', '0.4.0-alpha.2'], ['0.27.0', '0.4.0-alpha.2'], ['0.27.1', '0.4.0-alpha.2'],
    ['0.28.0', '0.4.0-rc.1'], ['0.29.0', '0.4.0-rc.1'], ['0.29.1', '0.4.0-rc.1'], ['0.29.2', '0.4.0-rc.1'],
    ['0.30.0', '0.4.0-rc.1'], ['0.31.0', '0.4.0-rc.1'], ['0.32.0', '0.4.0-rc.1'], ['0.33.0', '0.4.0-rc.1'],
    ['0.34.0', '0.4.0-rc.1'], ['0.35.0', '0.4.1-alpha.1'], ['0.36.0', '0.4.1-alpha.1'],
    ['0.36.1', '0.4.1-alpha.2'], ['0.37.0', '0.4.1-alpha.2'], ['0.38.0', '0.4.1-alpha.2'],
  ]) {
    assert.equal(sameEngine(version), ['0.36.1', '0.37.0', '0.38.0'].includes(version), version)
    assert.equal(hasUserBindings(version), ['0.34.0', '0.35.0', '0.36.0', '0.36.1', '0.37.0', '0.38.0'].includes(version), version)
    assert.equal(hasRoleReminders(version), ['0.34.0', '0.35.0', '0.36.0', '0.36.1'].includes(version), version)
    for (const phase of ['install', 'seed', 'disable']) assert.equal(upgradeHost(version, phase), expected)
    for (const phase of ['upgrade', 'cold', 'reopen', 'install-disabled', 'verify-disabled']) {
      assert.equal(upgradeHost(version, phase), '0.4.1-alpha.2')
    }
  }
  assert.equal(upgradeHost('0.23.0', 'configure'), '0.4.0-alpha.1')
  assert.equal(upgradeHost('0.23.0', 'refresh'), '0.4.1-alpha.2')
  assert.equal(upgradeHost('0.18.1', 'disable'), '0.3.0-rc.4')
  for (const phase of ['install-disabled', 'verify-disabled']) assert.equal(upgradeHost('0.18.1', phase), '0.4.1-alpha.2')
  assert.throws(() => upgradeHost('0.25.2', 'seed'), /unknown release/)
  assert.throws(() => upgradeHost('0.25.1', 'restart'), /unknown phase/)
})

test('the pressure sample crosses the stock trigger but fits the plugin budget before a second method', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires the stock CLI token meter',
}, async () => {
  const host = createRequire(join(process.env.DSH_CONTROLS_HOST_ROOT, 'package.json'))
  const { estimateMessage } = await import(host.resolve('@deepseek-ai/dsh-token-meter/estimate'))
  const { body } = await import('./fixtures/skill-loader-web/consumption-agent.mjs')
  const estimate = skill => estimateMessage({ role: 'user', content: [{ type: 'text', text: body(skill) }] })
  const price = estimate('appendix')
  // Stock DSH defaults, on the same 110k route exercised by the Web capacity case.
  assert.ok(price > 77_232 && price < 98_356, `appendix costs ${price} tokens`)
  const chapter = estimate('chapter')
  assert.ok(chapter > 98_356 && chapter < 110_000)
  const pair = price + chapter
  assert.ok(pair > 168_656 && pair < 184_000, `pair costs ${pair} tokens`)
})
