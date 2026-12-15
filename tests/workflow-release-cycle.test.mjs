import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { actualAgent, mountedFixture, signal } from './fixtures/runtime-host.mjs'
import { parseWorkflowRequest } from '../lib/workflows/contract.js'
import { WorkflowManager } from '../lib/workflows/manager.js'

test('discover and register releases without adoption; upgrade and roll back only explicitly selected sessions', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'workflow-releases-'))
  const manager = new WorkflowManager('stable', () => {}, () => {})
  t.after(async () => { await manager.close(); await rm(dir, { recursive: true, force: true }) })
  const workspacePath = join(dir, 'first')
  const other = { id: 'B', path: join(dir, 'second'), title: 'Second', status: async () => 'ok' }
  const family = { name: 'Engineering', path: join(dir, 'releases') }
  for (const path of [workspacePath, other.path, family.path]) await mkdir(path)
  const { root, agents, mounted: { workflows: host } } = await mountedFixture(t, {
    workspacePath,
    configureBeforeMount({ ctx }) {
      const registry = ctx.workspaceRegistry
      const first = registry.get('W')
      registry.list = () => [first, other]
      registry.get = id => registry.list().find(item => item.id === id)
      registry.resolveByPath = async path => registry.list().find(item => item.path === path)
    },
  })
  const session = (id, cwd = workspacePath) => {
    const agent = actualAgent(id, { cwd })
    agents.set(id, agent)
    return agent
  }
  const second = session('second', other.path)
  const provider = manager.provider(async () => host)
  async function body(scope) {
    const skill = (await provider.list({ scope })).find(item => item.name === 'plan')
    assert.ok(skill, `missing plan for ${scope.id}`)
    return (await provider.get(skill, { scope })).content
  }
  async function request(agent, action, fields = {}) {
    const scope = await host.scope(agent)
    const req = parseWorkflowRequest({ workspaceId: scope.workspaceId, sessionId: agent.id, action, ...fields })
    return manager.request(host, scope, req, signal())
  }
  async function save(agent, scope, change) {
    const { revision, library, binding } = await host.read((await host.scope(agent)).workspaceId)
    const settings = change({ library, binding })
    return request(agent, 'save', { scope, settings, revision })
  }
  const register = source => save(root, 'library', ({ library, binding }) => ({
    library: { ...library, sources: [...library.sources, source] }, binding,
  }))
  const select = (agent, primary) => save(agent, 'workspace', ({ library }) => ({
    library, binding: { primary, extras: [], winners: {} },
  }))
  const discover = () => request(root, 'discover', { source: { ...family, id: 'discover' } })
  async function release(subdir, text) {
    const path = join(family.path, subdir, 'skills', 'plan')
    await mkdir(path, { recursive: true })
    await writeFile(join(path, 'SKILL.md'), text)
  }

  const initial = await host.read('W')
  assert.deepEqual((await discover()).releases, [])
  await release('v1.2.0', 'Original plan')
  await release('v1.10.0-rc.2', 'Candidate plan')
  await release('v1.10.0-rc.10', 'Later candidate')
  await release('v2.0.0+build', 'Not a release')
  await mkdir(join(family.path, 'v2.0.0', 'skills'), { recursive: true })
  const found = await discover()
  assert.deepEqual(found.releases, ['v1.10.0-rc.10', 'v1.10.0-rc.2', 'v1.2.0'])
  const old = { ...family, id: 'blue', versioned: true, subdir: found.releases[2] }
  const firstPreview = await request(root, 'preview', { source: old })
  assert.deepEqual(firstPreview.preview.skills.map(skill => skill.name), ['plan'])
  assert.deepEqual(await host.read('W'), initial)
  assert.equal(await host.session(root.id, 'W'), undefined)
  const registered = await register(old)
  assert.equal(registered.effective.primary, 'matt')
  assert.deepEqual((await host.read('B')).library.sources, [{ ...old, hideCompanions: true }])
  assert.equal((await host.read('B')).binding, null)
  await select(root, old.id)
  await select(second, old.id)
  assert.equal(await body(root), 'Original plan')
  assert.equal(await body(second), 'Original plan')

  await release('v1.10.0', 'Updated plan')
  const latest = await discover()
  assert.equal(latest.releases[0], 'v1.10.0')
  const next = { ...family, id: 'green', versioned: true, subdir: latest.releases[0] }
  const preview = await request(root, 'preview', { source: next })
  assert.notEqual(preview.preview.revision, firstPreview.preview.revision)
  assert.deepEqual((await host.read('W')).library.sources, [{ ...old, hideCompanions: true }])
  assert.equal(await body(root), 'Original plan')
  await register(next)
  assert.deepEqual((await host.read('B')).library.sources, [old, next].map(item => ({ ...item, hideCompanions: true })))
  await request(root, 'refresh')
  assert.equal(await body(session('after-registration')), 'Original plan')

  await request(root, 'switch', { mode: 'pin', revision: (await host.read('W')).revision })
  await select(root, next.id)
  const fresh = session('after-upgrade')
  assert.equal(await body(fresh), 'Updated plan')
  assert.equal(await body(root), 'Original plan')
  assert.equal(await body(second), 'Original plan')
  assert.equal(await body(session('second-new', other.path)), 'Original plan')
  root.status = 'running'
  await assert.rejects(request(root, 'switch'), /idle session/)
  root.status = 'idle'
  assert.equal(await body(root), 'Original plan')
  await request(root, 'switch')
  assert.equal(await body(root), 'Updated plan')

  await request(fresh, 'switch', { mode: 'pin', revision: (await host.read('W')).revision })
  await select(root, old.id)
  assert.equal(await body(session('after-rollback')), 'Original plan')
  assert.equal(await body(root), 'Updated plan')
  await request(root, 'switch')
  assert.equal(await body(root), 'Original plan')
  assert.equal(await body(fresh), 'Updated plan')
  assert.equal(await body(second), 'Original plan')
})
