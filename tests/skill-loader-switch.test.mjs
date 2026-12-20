import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive } from './fixtures/skill-loader-web/switch.mjs'

const worker = new URL('./fixtures/skill-loader-web/switch.mjs', import.meta.url)
const options = { skip: !process.env.DSH_CONTROLS_HOST_ROOT || !process.env.DSH_CONTROLS_TARBALL ? 'requires Web CLI and a pinned Workflows archive' : false }
const modes = ['standard', 'ptc', 'cordis']

const stock = '@deepseek-ai/dsh-tool-skill'
const selected = '@lmgatex/dsh-workflows/skill'

function checkReaders({ agents, modules, state }, current) {
  for (const id of modes) {
    assert.equal(state?.presets[id].current ?? 'native', current, JSON.stringify(state))
    const a = agents[id]
    assert.equal(a.workflows, current === 'workflows')
    assert.deepEqual(modules[id].filter(n => [stock, selected].includes(n)), [a.workflows ? selected : stock])
    assert.equal(a.definition.length, id === 'ptc' ? 0 : 1)
    assert.equal(a.sdk.length, id === 'ptc' ? 1 : 0)
    if (!a.workflows && id === 'ptc') assert.match(a.sdk[0], /Load the full instructions/)
    if (!a.workflows && id !== 'ptc') assert.deepEqual(Object.keys(a.definition[0].parameters.properties), ['name'])
    assert.equal(a.entries.length, 1)
    assert.equal(a.entries[0].filter(skill => skill.name === 'probe').length, 1)
    assert.equal(a.entries[0].some(skill => skill.name === 'official-plugins'), id !== 'cordis')
    assert.deepEqual(a.invocations, id === 'cordis' ? ['probe'] : ['probe', 'official-plugins'])
    assert.match(a.bodies[0], /BODY probe/)
    assert.match(a.output, /BODY probe/)
  }
  for (const id of ['chat', 'minimal']) {
    assert(!modules[id].some(n => [stock, selected].includes(n)))
    assert.deepEqual(agents[id], { workflows: false, definition: [], sdk: [], catalogText: [], entries: [], invocations: [], bodies: [] })
  }
}

test('Web keeps native Skills on install and HMR, switches only at restart and restores stock after opting out', options, async t => {
  const { home, cold } = await isolatedWeb(t)
  const install = await archive(t, home)
  const clean = await cold(worker)
  checkReaders(clean, 'native')
  const installed = await cold(worker, { install, operator: true })
  checkReaders(installed, 'native')
  assert.deepEqual(installed.agents, clean.agents)
  assert.deepEqual(installed.modules, clean.modules)
  assert.equal(installed.state.next, false)
  assert.equal(installed.state.pending, false)
  assert.deepEqual(await cold(worker, { save: true, reattach: true, operator: true }), installed)
  const adopted = await cold(worker, { operator: true })
  checkReaders(adopted, 'workflows')
  assert.equal(adopted.state.next, true)
  assert.equal(adopted.state.pending, false)
  for (const id of ['chat', 'minimal']) assert.deepEqual(adopted.agents[id], clean.agents[id])
  assert.deepEqual(await cold(worker, { save: false, reattach: true, operator: true }), adopted)
  assert.deepEqual(await cold(worker, { save: true, cancel: true, operator: true }), installed)
  assert.deepEqual(await cold(worker, { operator: true }), installed)
})

test('Customized declarations, a deleted reader and an identical override stay under the user’s control', options, async t => {
  const { home, cold } = await isolatedWeb(t)
  const install = await archive(t, home)
  const baseline = await cold(worker, { install, save: true })
  const custom = await cold(worker, { overrides: true })
  assert.deepEqual(custom.state.presets, {
    standard: { current: 'native', reason: 'modified' }, ptc: { current: 'workflows' },
    cordis: { current: 'absent', reason: 'modified' },
  })
  assert.deepEqual(custom.agents.standard, baseline.agents.standard)
  assert.deepEqual(custom.modules.standard, baseline.modules.standard)
  assert.deepEqual(custom.modules.cordis, baseline.modules.cordis.filter(name => name !== stock))
  assert.deepEqual(custom.agents.cordis, baseline.agents.chat)
  assert.equal(custom.agents.ptc.workflows, true)
  assert.match(custom.agents.ptc.output, /BODY probe/)
  const identical = await cold(worker, { overrides: 'identical' })
  assert.deepEqual(identical.state.presets.standard, { current: 'native', reason: 'overridden' })
  assert.deepEqual(identical.agents.standard, baseline.agents.standard)
  for (const id of ['ptc', 'cordis']) assert.equal(identical.agents[id].workflows, true)
})

test('Disabling the Workflows provider prevents adoption; uninstall restores the native modules', options, async t => {
  const { home, cold } = await isolatedWeb(t)
  const install = await archive(t, home)
  const baseline = await cold(worker, { install, save: true })
  const disabled = await cold(worker, { overrides: 'provider-disabled' })
  checkReaders(disabled, 'native')
  for (const id of modes) assert.equal(disabled.state.presets[id].reason, 'provider-disabled')
  const removed = await cold(worker, { remove: true })
  for (const id of modes) assert.equal(removed.state.presets[id].current, 'workflows')
  for (const id of modes) assert.match(removed.agents[id].output, /BODY probe/)
  const restored = await cold(worker)
  assert.equal(restored.state, null)
  assert.deepEqual(restored.agents, baseline.agents)
  assert.deepEqual(restored.modules, baseline.modules)
})

test('A missing selector preserves all native modules and reports why', options, async t => {
  const { home, cold } = await isolatedWeb(t)
  const install = await archive(t, home, 'skill.js')
  const baseline = await cold(worker, { install, save: true })
  const unavailable = await cold(worker)
  checkReaders(unavailable, 'native')
  assert.deepEqual(unavailable.agents, baseline.agents)
  for (const id of modes) assert.equal(unavailable.state.presets[id].reason, 'missing')
})

test('A reader failing after registration leaves only the original DSH reader active', options, async t => {
  const { home, cold } = await isolatedWeb(t)
  const install = await archive(t, home, 'loader.js')
  await writeFile(join(install, 'lib/loader.js'), [
    'export function apply(ctx) {',
    "  ctx.on('agent/pre-step', () => { throw new Error('leaked reader') })",
    "  throw new Error('failed after registration')",
    '}',
  ].join('\n'), { flag: 'wx' })
  const baseline = await cold(worker, { install, save: true })
  const fallback = await cold(worker)
  for (const id of modes) {
    assert.deepEqual(fallback.state.presets[id], { current: 'native', reason: 'fallback' })
    assert.deepEqual(fallback.modules[id].filter(n => [stock, selected].includes(n)), [selected])
  }
  assert.deepEqual(fallback.agents, baseline.agents)
})
