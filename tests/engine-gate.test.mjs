import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'

const hostRoot = process.env.DSH_CONTROLS_HOST_ROOT
const options = { skip: !hostRoot && 'set DSH_CONTROLS_HOST_ROOT for the actual DSH compatibility gate' }

test('0.38.1 is accepted only by the exact DSH 0.4.1-alpha.2 engine gate', options, async () => {
  assert(isAbsolute(hostRoot))
  const host = JSON.parse(await readFile(join(hostRoot, 'package.json'), 'utf8'))
  assert.equal(host.version, '0.4.1-alpha.2', 'run the gate on the exact published 0.4.1-alpha.2 host')
  assert.equal(host.engines.node, '^24.22.3 || >=26.13.1')
  const require = createRequire(join(hostRoot, 'package.json'))
  const { evaluatePluginCompatibility } = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-app-boot')).href)
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.version, '0.38.1')
  assert.equal(manifest.engines.dsh, host.version)
  assert.equal(evaluatePluginCompatibility(manifest, {}, host.version), undefined)
  // The engine gate alone ignores peers, including independently versioned Cordis packages.
  for (const [name, version] of Object.entries(manifest.peerDependencies)) {
    if (!name.startsWith('@deepseek-ai/')) continue
    assert.equal(require(`${name}/package.json`).version, version, name)
  }
  // Only the version strings are evaluated; these other hosts are not started.
  for (const version of ['0.2.2-rc.3', '0.2.2-rc.4', '0.2.2', '0.2.3-alpha.1', '0.2.3-alpha.2', '0.2.3-alpha.3', '0.2.3-alpha.4', '0.2.3-alpha.5', '0.2.3', '0.3.0-alpha.1', '0.3.0-alpha.2', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5', '0.3.0', '0.4.0-alpha.1', '0.4.0-alpha.2', '0.4.0-alpha.3', '0.4.0-rc.1', '0.4.0-rc.2', '0.4.0', '0.4.1-alpha.1', '0.4.1-alpha.3', '0.4.1']) {
    const issue = evaluatePluginCompatibility(manifest, {}, version)
    assert.notEqual(issue, undefined, version + ' must be rejected')
    assert.equal(issue.exempted, false)
    assert.deepEqual(issue.requirements, { 'engines.dsh': host.version })
  }
})

test('shipped message sources augment only the SDK types entry shared with other plugins', async () => {
  const root = new URL('../lib/types/', import.meta.url)
  const { readdir } = await import('node:fs/promises')
  const entries = (await readdir(root, { recursive: true })).filter(path => path.endsWith('.d.ts'))
  const sources = []
  for (const path of entries) {
    const declarations = await readFile(new URL(path, root), 'utf8')
    if (!declarations.includes('interface MessageSourceMap')) continue
    assert.ok(declarations.includes("declare module '@deepseek-ai/dsh-llm/types'"), path)
    assert.ok(!declarations.includes("declare module '@deepseek-ai/dsh-llm'"), path)
    sources.push(path)
  }
  assert.equal(sources.length, 6)
})
