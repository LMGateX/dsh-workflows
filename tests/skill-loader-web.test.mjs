import assert from 'node:assert/strict'
import { webCases } from '../scripts/lib/web-cases.mjs'
import { cp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'

export const { test, titles } = webCases(import.meta.url)

const options = { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires original Web CLI in DSH_CONTROLS_HOST_ROOT' }
const worker = new URL('./fixtures/skill-loader-web/exercise.mjs', import.meta.url)
const native = '@deepseek-ai/dsh-tool-skill'
const selected = '@fixture/skill-loader-web/skill'
const modes = ['standard', 'ptc', 'cordis']

async function setup(t, omit) {
  const { home, cold } = await isolatedWeb(t)
  const install = join(home, 'bundle')
  await cp(new URL('./fixtures/skill-loader-web/bundle', import.meta.url), install, {
    recursive: true, filter: source => !omit || !source.endsWith(omit),
  })
  return { install, cold }
}

function checkProbe(id, a) {
  const names = id === 'cordis' ? ['probe'] : ['probe', 'official-plugins']
  assert.deepEqual(a.catalogText, ['LOADER-PROBE'])
  assert.deepEqual(a.catalogs, [names.map(name => ({ name, description: 'LOADER-PROBE' }))])
  if (id === 'ptc') {
    assert.deepEqual(a.definition, [])
    assert.deepEqual(a.sdk, [{ description: 'LOADER-PROBE', parameters: '  name: string;', output: 'string' }])
  } else {
    assert.deepEqual(a.sdk, [])
    assert.deepEqual(a.definition.map(tool => tool.description), ['LOADER-PROBE'])
  }
  assert.match(a.results[0], /LOADER-PROBE/)
  assert.deepEqual(a.direct, ['LOADER-PROBE'])
  assert.deepEqual(a.invocations, ['probe'])
}

function checkReadable({ agents, modules }) {
  for (const id of modes) {
    const loaders = modules[id].filter(name => [native, selected].includes(name))
    assert.equal(loaders.length, 1)
    assert.equal(agents[id].catalogs.length, 1)
    assert.equal(agents[id].direct.length, 1)
    if (loaders[0] === selected) checkProbe(id, agents[id])
    else assert.match(agents[id].results[0], /BODY probe/)
  }
}

function checkStock({ modules, agents }) {
  for (const id of modes) {
    assert.deepEqual(modules[id].filter(name => [native, selected].includes(name)), [native])
    const a = agents[id]
    if (id === 'ptc') {
      assert.equal(a.sdk.length, 1)
      assert.match(a.sdk[0].description, /Load the full instructions/)
    } else {
      assert.equal(a.definition.length, 1)
      assert.deepEqual(Object.keys(a.definition[0].parameters.properties), ['name'])
    }
    assert.match(a.catalogText[0], /<available_skills>/)
    assert.equal(a.catalogs.length, 1)
    assert(a.catalogs[0].some(skill => skill.name === 'probe'))
    assert.equal(a.catalogs[0].some(skill => skill.name === 'official-plugins'), id !== 'cordis')
    assert.deepEqual(a.invocations, id === 'cordis' ? ['probe'] : ['probe', 'official-plugins'])
    assert.match(a.direct[0], /BODY probe/)
    assert.match(a.results[0], /BODY probe/)
  }
  for (const id of ['chat', 'minimal']) {
    assert(!modules[id].includes(native) && !modules[id].includes(selected))
    for (const row of Object.values(agents[id])) assert.deepEqual(row, [])
  }
}

test('Web saves a pending Skill loader, switches only at startup and restores stock after opting out', options, async t => {
  const { install, cold } = await setup(t)
  const stock = await cold(worker)
  checkStock(stock)
  assert.deepEqual(await cold(worker, { install }), stock)
  assert.deepEqual(await cold(worker, { save: true }), stock)
  const adopted = await cold(worker)
  assert.deepEqual(adopted.reasons, {})
  assert.deepEqual(adopted.mounted, { standard: 'probe', ptc: 'probe', cordis: 'probe' })
  for (const id of ['chat', 'minimal']) {
    assert.deepEqual(adopted.modules[id], stock.modules[id])
    assert.deepEqual(adopted.agents[id], stock.agents[id])
  }
  for (const id of modes) {
    assert.deepEqual(adopted.modules[id], stock.modules[id].map(name => name === native ? selected : name).sort())
    checkProbe(id, adopted.agents[id])
  }
  assert.deepEqual(await cold(worker, { save: false }), adopted)
  assert.deepEqual(await cold(worker, { save: true, cancel: true }), stock)
  assert.deepEqual(await cold(worker), stock)
})

test('Web preserves a customized preset and a removed Skill loader; an unrelated preset can still opt in', options, async t => {
  const { install, cold } = await setup(t)
  const stock = await cold(worker, { install, save: true })
  const changed = await cold(worker, { overrides: true })
  assert.deepEqual(changed.mounted, { ptc: 'probe' })
  assert.deepEqual(changed.modules.standard, stock.modules.standard)
  assert.deepEqual(changed.agents.standard, stock.agents.standard)
  assert.deepEqual(changed.modules.cordis, stock.modules.cordis.filter(name => name !== native))
  assert.deepEqual(changed.agents.cordis, stock.agents.chat)
  assert.deepEqual(changed.reasons, { standard: 'modified', cordis: 'modified' })
  checkProbe('ptc', changed.agents.ptc)
  const identical = await cold(worker, { overrides: 'identical' })
  assert.deepEqual(identical.reasons, { standard: 'overridden' })
  assert.deepEqual(identical.agents.standard, stock.agents.standard)
  assert.deepEqual(identical.mounted, { ptc: 'probe', cordis: 'probe' })
  for (const id of ['ptc', 'cordis']) checkProbe(id, identical.agents[id])
})

test('Web bundle disable and removal leave the stock reader available on reboot', options, async t => {
  const { install, cold } = await setup(t)
  const stock = await cold(worker, { install, save: true })
  const disabled = await cold(worker, { toggle: false })
  checkReadable(disabled)
  assert.deepEqual(await cold(worker, { toggle: true }), stock)
  const removed = await cold(worker, { remove: true })
  checkReadable(removed)
  assert.deepEqual(await cold(worker), stock)
})

test('Web keeps native readers when the selector export is missing', options, async t => {
  const { install, cold } = await setup(t, 'selector.mjs')
  const stock = await cold(worker, { install, save: true })
  const missing = await cold(worker)
  assert.deepEqual(missing, { ...stock, reasons: { standard: 'missing', ptc: 'missing', cordis: 'missing' } })
})

test('Web disposes a failed reader and loads the original module in the same scope', options, async t => {
  const { install, cold } = await setup(t, 'consumer.mjs')
  await writeFile(join(install, 'consumer.mjs'), [
    'export function apply(ctx) {',
    "  ctx.on('agent/pre-step', () => { throw new Error('leaked listener') })",
    "  throw new Error('controlled failure after registration')",
    '}',
  ].join('\n'), { flag: 'wx' })
  const stock = await cold(worker, { install, save: true })
  const fallback = await cold(worker)
  for (const id of modes) assert(fallback.modules[id].includes(selected))
  assert.deepEqual(fallback.mounted, { standard: 'native-fallback', ptc: 'native-fallback', cordis: 'native-fallback' })
  assert.deepEqual(fallback.agents, stock.agents)
})
