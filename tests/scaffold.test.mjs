import assert from 'node:assert/strict'
import { access, readFile, readdir } from 'node:fs/promises'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import { parse } from 'yaml'
import { PACKAGE_FILES_ALLOWLIST, FIXED_PACKED_FILES, EXPECTED_PACKED_FILES, EXPECTED_PEERS, EXPECTED_PEER_META, EXPECTED_CLIENT, EXPECTED_ENGINES, validatePackagePolicy } from '../scripts/verify-package.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packageJson = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))

async function pathExists(path) {
  try {
    await access(path)
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

test('declares one private installable DSH bundle', async () => {
  assert.equal(packageJson.name, '@lmgatex/dsh-workflows')
  assert.equal(packageJson.version, '0.33.0')
  assert.equal(packageJson.private, true)
  assert.equal(packageJson.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.deepEqual(packageJson.dsh?.client, EXPECTED_CLIENT)
  assert.deepEqual(packageJson.engines, EXPECTED_ENGINES)
  assert.deepEqual(packageJson.dependencies, { yaml: '2.9.0' })
  assert.deepEqual(Object.keys(packageJson.scripts), ['build', 'test'])
  assert.deepEqual(packageJson.peerDependencies, EXPECTED_PEERS)
  assert.deepEqual(packageJson.peerDependenciesMeta, EXPECTED_PEER_META)
  assert.deepEqual(packageJson.files, PACKAGE_FILES_ALLOWLIST)
  validatePackagePolicy(packageJson)
  assert.equal(await pathExists(join(root, 'dsh.plugin.json')), false)

  const patch = parse(await readFile(join(root, 'cordis.patch.yml'), 'utf8'), { customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: value => ({ __jsExpr: value }) }] })
  assert.equal(patch.length, 1, 'only our loader bridge and Skills provider are inserted')
  assert.deepEqual(patch, [
    {
      insert: [
        {
          id: 'workflows-loader',
          name: '@lmgatex/dsh-workflows/bridge',
        },
        {
          id: 'dsh-workflows',
          name: '@lmgatex/dsh-workflows',
          config: { channel: 'stable' },
        },
      ],
    },
  ])
})

test('the shipped guide separates Team observations from historical project instructions', async () => {
  const guide = await readFile(join(root, 'CONTROLS.md'), 'utf8')
  const section = guide.split('<a id="team-project-rules"></a>')[1].split('## 0.24.0-alpha.11')[0]
  assert.match(section, /改板.*不.*唤醒/)
  assert.match(section, /workflows_role/)
  assert.doesNotMatch(section, /整票首单模板|本轮就用|派自己的下级|AGENTS[.]md/)
})

test('exports the closed channel set declared by the vendored distribution', async () => {
  const plugin = await import('../lib/index.js')
  assert.equal(plugin.name, 'dsh-workflows')
  assert.deepEqual(plugin.inject, ['skills'])
  // The channel set is a public interface: it only ever grows, and `stable` stays the default.
  assert.deepEqual(plugin.CHANNELS, ['beta', 'stable'])
  assert.deepEqual(plugin.CHANNELS, Object.keys(plugin.CATALOG.channels).sort())
  assert.equal(plugin.DEFAULT_CHANNEL, 'stable')
  const defaults = { channel: 'stable', delegate: false, eventReminders: false }
  assert.deepEqual(plugin.Config({}), defaults)
  assert.deepEqual(plugin.Config({ channel: 'stable' }), defaults)
  assert.deepEqual(plugin.Config({ channel: 'beta' }), { ...defaults, channel: 'beta' })
  assert.deepEqual(plugin.Config({ delegate: true }), { ...defaults, delegate: true })
  assert.deepEqual(plugin.Config({ eventReminders: true }), { ...defaults, eventReminders: true })
  assert.throws(() => plugin.Config({ eventReminders: 'yes' }))
  assert.throws(() => plugin.Config({ channel: 'nightly' }))
})

test('Skills-only context mounts exactly one provider without eager optional Host dependencies', async () => {
  const plugin = await import('../lib/index.js')
  const factories = []
  const context = { logger() { return { warn() {} } }, skills: { registerProvider(factory) { factories.push(factory) } } }
  assert.equal(Object.hasOwn(context, 'inject'), false)
  assert.equal(plugin.apply(context, { channel: 'stable' }), undefined)
  assert.equal(factories.length, 1)
  assert.equal(typeof factories[0], 'function')
})

test('prebuilt allowlist covers actual root and controls TypeScript modules exactly', async () => {
  const entries = await readdir(join(root, 'src'), { recursive: true, withFileTypes: true })
  const sources = entries.filter(entry => entry.isFile() && entry.name.endsWith('.ts'))
    .map(entry => join(entry.parentPath, entry.name).slice(join(root, 'src').length + 1).split('\\').join('/')).sort()
  const privateBrowserSources = ['client-delivery.ts', 'client-delivery-map.ts', 'client-delivery-inbox.ts', 'client-delivery-archive.ts', 'client-delivery-settings.ts', 'client-loader.ts', 'client-workflows.ts', 'client-notifications.ts', 'client-notification-sounds.ts', 'client-notification-sound-data.ts', 'client-subagents.ts', 'client-recommendation-policy.ts', 'client-settings-navigation.ts', 'client-input-overview.ts', 'client-input-progress.ts', 'client-task-progress.ts']
  assert.deepEqual(sources.filter(path => path.startsWith('client-')), [...privateBrowserSources].sort())
  assert.equal(sources.filter(path => !path.includes('/')).length, 19 + privateBrowserSources.length)
  assert.equal(sources.filter(path => path.startsWith('controls/')).length, 55)
  for (const file of ['recommendation-contract', 'owner-decision-policy', 'read-wait', 'delivery-map', 'delivery-map-source', 'decision-map', 'decision-map-source', 'decision-directory', 'decision-collection', 'document-receipts', 'document-view']) {
    for (const path of ['lib/controls/' + file + '.js', 'lib/types/controls/' + file + '.d.ts']) {
      for (const inventory of [packageJson.files, PACKAGE_FILES_ALLOWLIST, FIXED_PACKED_FILES]) {
        assert.ok(inventory.includes(path), 'installable bundle must include ' + path)
      }
    }
  }
  assert.ok(sources.includes('client-notifications.ts'), 'private browser module is bundled into the existing closed Client')
  const expected = sources.filter(path => !privateBrowserSources.includes(path)).flatMap(path => [
    'lib/' + path.replace(/\.ts$/, '.js'),
    'lib/types/' + path.replace(/\.ts$/, '.d.ts'),
  ]).sort()
  const actual = PACKAGE_FILES_ALLOWLIST.filter(path => path.startsWith('lib/')).flatMap(path => path.endsWith('/') ? expected.filter(item => item.startsWith(path)) : [path]).sort()
  assert.equal(actual.length, 212)
  assert.deepEqual(actual, expected)
  assert.deepEqual(FIXED_PACKED_FILES.filter(path => path.startsWith('lib/')).sort(), expected)
  const inventory = JSON.parse(await readFile(join(root, 'vendor-files.json'), 'utf8'))
  assert.deepEqual(FIXED_PACKED_FILES.filter(path => path.startsWith('locale/')).sort(), ['locale/en.json', 'locale/zh.json'])
  assert.equal(FIXED_PACKED_FILES.length, 562)
  assert.equal(inventory.entries.length, 85)
  assert.equal(EXPECTED_PACKED_FILES, FIXED_PACKED_FILES.length + inventory.entries.length)
  assert.equal(EXPECTED_PACKED_FILES, 647)
})
