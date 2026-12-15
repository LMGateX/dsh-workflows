import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { mountedFixture, signal } from './fixtures/runtime-host.mjs'
import { parseWorkflowRequest } from '../lib/workflows/contract.js'
import { WorkflowManager } from '../lib/workflows/manager.js'

test('one Git family: confirmation, atomic releases, follow, pin, rollback and recovery', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'workflow-business-'))
  const manager = new WorkflowManager('stable', () => {}, () => {})
  t.after(async () => { await manager.close(); await rm(cwd, { recursive: true, force: true }) })
  const git = (...args) => execFileSync('git', args, { cwd })
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Release Test')
  git('config', 'user.email', 'test@example.com')
  const commit = message => {
    git('add', '.')
    git('commit', '-qm', message)
  }
  const source = { id: 'inspect', name: 'Team', path: join(cwd, 'engineering') }
  async function release(version, body) {
    const dir = join(source.path, 'releases', version, 'skills', 'plan')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'SKILL.md'), body)
    await writeFile(join(dir, 'SKILL.zh-CN.md'), '译稿')
  }
  await release('v1.0.0', 'Original')
  commit('Historical package')
  const { root, mounted: { workflows: host } } = await mountedFixture(t, { workspacePath: cwd })
  const provider = manager.provider(async () => host)
  async function body() {
    const row = (await provider.list({ scope: root })).find(item => item.name === 'plan')
    assert.ok(row)
    return (await provider.get(row, { scope: root })).content
  }
  async function request(action, fields = {}) {
    const scope = await host.scope(root)
    const req = parseWorkflowRequest(JSON.parse(JSON.stringify({ workspaceId: scope.workspaceId, sessionId: root.id, action, ...fields })))
    return manager.request(host, scope, req, signal())
  }
  const { inspection, revision } = await request('inspect', { source })
  assert.equal(inspection.branch, 'main')
  const first = inspection.releases[0]
  assert.equal(first.hideCompanions, true)
  assert.deepEqual((await request('preview', { source: first })).preview.companions, { paired: 1, excluded: 1 })
  await assert.rejects(request('save', { scope: 'library', revision, settings: { binding: null,
    library: { ...(await host.read('W')).library, sources: [first] } } }), /confirm Git/)
  const saved = await request('subscribe', { source: { ...source, path: inspection.path, branch: 'main' }, inspection, revision })
  await request('save', { scope: 'workspace', revision: saved.revision, settings: { library: saved.library,
    binding: { primary: first.id, extras: [], winners: {}, follow: [first.id] } } })
  assert.equal(await body(), 'Original')
  await release('v1.1.0', 'No trailer')
  commit('release: gateway v1.1.0')
  const pending = await request('refresh')
  assert.equal(pending.library.sources.length, 1)
  assert.match(pending.warnings.join(' '), /v1.1.0/)
  await release('v1.2.0', 'Atomic')
  commit('chore: release engineering v1.2.0\n\nWorkflow-Release: engineering/releases/v1.2.0')
  await release('v1.2.0', 'Dirty checkout')
  assert.equal(await body(), 'Atomic', 'discover at use without opening settings')
  const updated = await request('refresh')
  assert.equal(updated.library.sources.length, 2)
  assert(updated.library.sources.every(item => item.hideCompanions === true))
  assert.deepEqual(updated.sources[0].companions, { paired: 1, excluded: 1 })
  assert.equal(await body(), 'Atomic')
  await request('switch', { revision: updated.revision, mode: 'pin', versionId: first.id })
  assert.equal(await body(), 'Original')
  await request('switch', { revision: updated.revision, mode: 'follow' })
  assert.equal(await body(), 'Atomic')
  const kept = await request('companions', { sourceId: first.id, revision: updated.revision, hideCompanions: false })
  assert(kept.library.sources.every(item => item.hideCompanions === false))
  assert.deepEqual(kept.sources[0].companions, { paired: 1, excluded: 0 })
  assert.equal(await body(), 'Atomic')
  const stale = await request('inspect', { source })
  commit('tamper with existing release')
  await assert.rejects(request('subscribe', { source, revision: kept.revision, inspection: stale.inspection }), /changed/)
  assert.equal((await host.read('W')).library.sources.length, 2)
  const changed = await request('refresh')
  assert.ok(changed.warnings.length)
  assert.equal(await body(), 'Atomic')
})

test('reject ambiguous or out-of-scope subscription actions at the wire boundary', () => {
  const input = { workspaceId: 'W', sessionId: 'S', revision: 0 }
  for (const row of [
    { action: 'switch', mode: 'follow', versionId: 'id' },
    { action: 'read', mode: 'pin' },
    { action: 'save', inspection: {} },
    { action: 'subscribe', source: { id: 'id', name: 'Team', path: '/path' } },
    { action: 'inspect', source: { id: 'id', name: 'Team', path: '../path' } },
  ]) assert.throws(() => parseWorkflowRequest({ ...input, ...row }))
})
