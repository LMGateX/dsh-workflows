import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { parseWorkflowRequest } from '../lib/workflows/contract.js'
import { createWorkflowHost, parseWorkflowDocument } from '../lib/workflows/host.js'
import { WorkflowManager } from '../lib/workflows/manager.js'

const name = 'workflow-authoring'
const off = { primary: null, extras: [], winners: {} }
const toggle = { action: 'authoring', workspaceId: 'A', enabled: true, revision: 0 }

test('authoring is a strict workspace-only operation, not part of a source or binding draft', () => {
  assert.deepEqual(parseWorkflowRequest(toggle), toggle)
  for (const invalid of [{ enabled: 'true' }, { enabled: null }, { revision: -1 }, { settings: {} },
    { operation: 'apply' }, { scope: 'global' }, { action: 'read' }, { sourceId: 'local' }]) {
    assert.throws(() => parseWorkflowRequest({ ...toggle, ...invalid }), { code: 'invalid-input' })
  }
  assert.throws(() => parseWorkflowRequest({ action: 'authoring', workspaceId: 'A', revision: 0 }))
})

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'authoring-provider-'))
  const a = { id: 'A' }, b = { id: 'B' }
  const scopes = new Map([a, b].map(agent => [agent, { agent, workspaceId: agent.id, sessionId: agent.id, root, running: false }]))
  const signal = new AbortController().signal
  const library = { sources: [], fallback: off }
  let doc = { revision: 0, settingsRevision: 0, library, workspaces: {}, sessions: {} }
  const store = { read: async () => structuredClone(doc), compareAndSwap: async (rev, next) => {
    if (rev !== doc.revision) return false
    doc = next; return true
  } }
  const guards = new Map()
  const reopen = () => createWorkflowHost(async () => store, async scope => scopes.get(scope), signal, undefined, undefined, async key => ({
    read: async () => guards.get(key), compareAndSwap: async (_, next) => { guards.set(key, next); return true },
  }))
  const host = reopen()
  const ctx = new Context()
  await ctx.plugin(SkillRegistry)
  let invalidate, provider
  const manager = new WorkflowManager('stable', () => invalidate(), () => {}, async scope => {
    const { skills } = await ctx.skills.snapshot({ scope: scope.agent, cwd: root })
    return new Set(skills.filter(skill => skill.provider !== 'dsh-workflows').map(skill => skill.name))
  })
  ctx.skills.registerProvider(control => {
    invalidate = control.invalidate
    provider = manager.provider(async () => host)
    return provider
  })
  t.after(async () => { await ctx.fiber.dispose(); await manager.close(); await rm(root, { recursive: true, force: true }) })
  const request = fields => manager.request(host, scopes.get(a), parseWorkflowRequest({ workspaceId: 'A', ...fields }), signal)
  const get = scope => ctx.skills.get(name, { scope, cwd: root })
  return { a, b, scopes, host, reopen, root, request, get, ctx, provider, guards, library, state: () => doc }
}

test('legacy off, CAS persistence, live workspace isolation and cached candidate revocation without a primary', async t => {
  const { a, b, scopes, host, reopen, root, request, get, ctx, provider, guards, state } = await fixture(t)
  assert.equal((await host.read('A')).authoringEnabled, false)
  assert.equal(await get(a), undefined)
  scopes.get(a).running = true
  const view = await request(toggle)
  assert.equal(view.authoringEnabled, true)
  assert.deepEqual(view.authoringConflicts, [])
  assert.equal(view.binding, null)
  assert.deepEqual(view.effective, off)
  assert.deepEqual(view.sources, [])
  assert.deepEqual(view.publications, Object.create(null))
  assert.equal((await reopen().read('A')).authoringEnabled, true)
  assert.throws(() => parseWorkflowDocument({ ...state(), authoring: { A: 1 } }))
  await assert.rejects(request({ ...toggle, enabled: false }), { code: 'revision-conflict' })
  const [candidate] = await provider.list({ scope: a })
  assert.equal(candidate.name, name)
  assert.deepEqual(candidate.invocation, { modelInvocable: true, userInvocable: true })
  const skill = await get(a)
  assert.match(skill.content, /workflows_edit/)
  assert.ok(await readFile(join(skill.resourceBase.path, 'references/terminology.md'), 'utf8'))
  await assert.rejects(readFile(join(skill.resourceBase.path, 'SKILL.zh-CN.md')), { code: 'ENOENT' })
  assert.equal(await get(b), undefined)
  assert.equal(await provider.get(candidate, { scope: b }), undefined)
  assert.equal(await provider.get(candidate, { scope: { ...a } }), undefined)
  await request({ ...toggle, enabled: false, revision: view.revision })
  assert.deepEqual(await ctx.skills.list({ scope: a, cwd: root }), [])
  assert.equal(await get(a), undefined)
  assert.equal(await provider.get(candidate, { scope: a }), undefined)
  assert.deepEqual(await host.session('A', 'A'), { ...off, sessionMode: 'follow' })
  assert.equal(guards.size, 0)
  assert.deepEqual(await readdir(root), [])
})

test('a bound workflow-authoring wins, stays editable, and survives helper disable', async t => {
  const { a, root, request, get, library, guards } = await fixture(t)
  await mkdir(join(root, name))
  await writeFile(join(root, name, 'SKILL.md'), 'Custom authoring')
  const settings = { library, binding: { ...off, primary: 'local', local: { id: 'local', name: 'Custom', path: root } } }
  assert.deepEqual((await request({ action: 'preview', settings })).authoringConflicts, ['local'])
  await request({ action: 'save', revision: 0, settings })
  await request({ action: 'switch', sessionId: a.id })
  const before = [...guards.values()]
  const view = await request({ ...toggle, revision: 1 })
  assert.deepEqual(view.authoringConflicts, ['local'])
  assert.deepEqual(view.errors, [])
  assert.equal((await get(a)).content, 'Custom authoring')
  // Ordinary workspace changes do not drop a session's old binding or its warning.
  const changed = await request({ action: 'save', revision: 2, settings: { library, binding: null } })
  assert.equal(changed.authoringEnabled, true)
  assert.deepEqual(changed.authoringConflicts, ['local'])
  await request({ ...toggle, enabled: false, revision: 3 })
  assert.equal((await get(a)).content, 'Custom authoring')
  assert.deepEqual([...guards.values()], before)
})

test('native winner is reported separately and keeps its body', async t => {
  const { ctx, a, request, get } = await fixture(t)
  ctx.skills.register({ name, description: 'Host', content: 'Native authoring', source: 'runtime' })
  const view = await request(toggle)
  assert.deepEqual(view.authoringConflicts, ['@host'])
  assert.deepEqual(view.errors, [])
  assert.equal((await get(a)).content, 'Native authoring')
})
