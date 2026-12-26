import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { parseWorkflowRequest } from '../lib/workflows/contract.js'
import { createWorkflowHost, parseWorkflowDocument } from '../lib/workflows/host.js'
import { renderMembership } from '../lib/workflows/identity.js'
import { WorkflowManager } from '../lib/workflows/manager.js'
import { authoringSource } from '../lib/workflows/settings.js'
import { validateCollection } from '../lib/workflows/validate.js'
import { writeAuthoringExample } from './fixtures/workflow-authoring-example.mjs'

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
  return { a, b, scopes, host, reopen, root, request, get, ctx, provider, manager, guards, library, signal, state: () => doc }
}

test('the guide’s four marked methods are members, the discoverable authoring helper is not', async t => {
  const { a, scopes, host, root, request, get, ctx, manager, library } = await fixture(t)
  const path = await writeAuthoringExample(root)
  assert.deepEqual(await validateCollection(root, path), {
    valid: true, skillCount: 4, pairedCount: 4, diagnostics: [], truncated: false,
  })
  const local = { id: 'local', name: 'handoff-lab', path, hideCompanions: true }
  const settings = { library, binding: { ...off, primary: 'local', local } }
  await request({ action: 'save', revision: 0, settings })
  await request({ ...toggle, revision: 1 })
  scopes.get(a).running = true
  await manager.begin(host, a, new AbortController().signal)
  const { complete, skills } = await ctx.skills.snapshot({ scope: a, cwd: root })
  assert.equal(complete, true)
  const visible = new Set(skills.filter(row => row.invocation.modelInvocable).map(row => row.name))
  assert.deepEqual(visible, new Set([name, 'lab-lead', 'lab-next', 'lab-owner', 'lab-reconcile']))
  assert.match(skills.find(row => row.name === name).description, /workflow collections and their member Skills/)
  assert.match((await get(a)).content, /apply each required check to fresh facts/)
  for (const row of skills.filter(row => row.name !== name)) {
    assert.match(row.description, /^\[mode=persistent\] /)
    const companion = await readFile(join(path, row.name, 'SKILL.zh-CN.md'), 'utf8')
    assert.equal(companion.match(/^name: (.+)$/m)?.[1], row.name)
    assert.match(companion, /^description: "\[mode=persistent\] /m)
    const skill = await ctx.skills.get(row.name, { scope: a, cwd: root })
    assert.match(skill.content, /Stop immediately/)
    assert.match(companion, /立即停止/)
    if (row.name === 'lab-next') {
      assert.match(skill.content, /Correct failures.*retest both.*Even on success.*fixed complete candidate.*independent review/)
      assert.match(companion, /补正失败.*复测两例.*即使通过.*完整固定的候选.*独立评审/)
    }
  }
  const identity = renderMembership(manager.membership(a.id, a.id), skills, visible)
  assert.match(identity, /Primary: "handoff-lab"\nSkills: lab-lead, lab-next, lab-owner, lab-reconcile\n/)
  assert.doesNotMatch(identity, /workflow-authoring/)
})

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

test('authoring owner and child offer only the assistant, without binding, resolving or refreshing the workspace', async t => {
  const { a, scopes, host, root, ctx, request, manager, signal, state } = await fixture(t)
  const extra = { id: 'extra', name: 'Extra', path: join(root, 'extra') }
  const local = { id: 'local', name: 'Legacy', path: 'old' }
  const binding = { primary: 'local', local, extras: [extra.id], winners: {} }
  await host.save('A', { library: { sources: [extra], fallback: off }, binding }, 0)
  for (const [dir, skill] of [['old', name], ['old', 'plan'], ['extra', 'review']]) {
    await mkdir(join(root, dir, skill), { recursive: true })
    await writeFile(join(root, dir, skill, 'SKILL.md'), 'Old ' + skill)
  }
  const child = { id: 'child' }, next = { id: 'next' }
  const scope = scopes.get(a)
  scopes.set(next, { ...scope, agent: next, sessionId: next.id })
  Object.assign(scope, { running: true, authoringSession: true })
  scopes.set(child, { ...scope, agent: child })
  const before = state()
  const calls = ['guard', 'session', 'bind'].map(key => t.mock.method(host, key))
  await Promise.all([a, child].map(agent => manager.begin(host, agent, signal)))
  for (const agent of [a, child]) {
    const lookup = { scope: agent, cwd: root }
    const { skills, complete } = await ctx.skills.snapshot(lookup)
    assert.equal(complete, true)
    assert.deepEqual(skills.map(s => s.name), [name])
    assert.equal(await ctx.skills.get('plan', lookup), undefined)
    assert.equal(await ctx.skills.get('review', lookup), undefined)
    const assistant = await ctx.skills.get(name, lookup)
    assert.match(assistant.content, /workflows_edit/)
    assert.equal(manager.roleOf(assistant), undefined)
    assert.equal(manager.originOf(assistant), undefined)
    assert.equal(manager.membership(agent.id, a.id), undefined)
  }
  assert.equal(manager.pinnedRoot(a.id, 'A'), undefined)
  assert.deepEqual(calls.map(call => call.mock.callCount()), [0, 0, 0])
  const writes = t.mock.method(host, 'protect')
  for (const action of ['read', 'refresh']) {
    const view = await request({ action, sessionId: a.id })
    assert.equal(view.canSwitch, false)
    assert.equal(view.session, undefined)
    assert.equal(view.authoringEnabled, false)
    assert.deepEqual(view.binding, binding)
    assert.deepEqual(view.effective, off)
    assert.deepEqual(view.authoringConflicts, [])
    assert.deepEqual(view.skills, [])
    assert.deepEqual(view.sources, [])
  }
  manager.idle(a.id, () => [child.id])
  manager.idle(child.id)
  scope.running = false
  for (const mode of [undefined, 'pin', 'follow']) {
    await assert.rejects(request({ action: 'switch', sessionId: a.id, revision: 1, ...(mode && { mode }) }), /authoring/i)
  }
  assert.equal(state(), before)
  // Only the operator settings views inspect the two publication guards.
  assert.deepEqual(calls.map(call => call.mock.callCount()), [4, 0, 0])
  assert.equal(writes.mock.callCount(), 0)
  assert.deepEqual((await ctx.skills.list({ scope: next, cwd: root })).map(s => s.name), ['plan', 'review', name])
  assert.equal((await ctx.skills.get(name, { scope: next, cwd: root })).content, 'Old ' + name)
  assert.equal(await host.session(a.id, 'A'), undefined)
})

test('an authoring lookup rejects cached membership and even an identically materialized workspace candidate', async t => {
  const { a, scopes, host, root, get, request, ctx, manager, provider, signal, state } = await fixture(t)
  const local = { id: 'local', name: 'Old', path: 'old' }
  await mkdir(join(root, 'old', 'plan'), { recursive: true })
  await writeFile(join(root, 'old', 'plan', 'SKILL.md'), 'Old member')
  const binding = { primary: 'local', local, extras: [authoringSource.id], winners: {} }
  await host.save('A', { library: { sources: [authoringSource], fallback: off }, binding }, 0)
  await host.bind(a.id, { ...binding, sessionMode: 'pin' }, 'A')
  const scope = scopes.get(a)
  scope.running = true
  await manager.begin(host, a, signal)
  const lookup = { scope: a, cwd: root }
  const old = await provider.list(lookup)
  const same = old.find(row => row.name === name)
  const prior = manager.originOf(await get(a))
  assert.ok(prior && manager.membership(a.id, a.id))
  assert.equal(manager.pinnedRoot(a.id, 'A'), root)
  const before = state()
  scope.authoringSession = true
  await manager.begin(host, a, signal)
  assert.deepEqual((await ctx.skills.list(lookup)).map(s => s.name), [name])
  const [candidate] = await provider.list(lookup)
  assert.equal(candidate.path, same.path)
  assert.equal(candidate.locator, same.locator)
  for (const stale of old) assert.equal(await provider.get(stale, lookup), undefined)
  const current = await get(a)
  assert.match(current.content, /workflows_edit/)
  assert.equal(manager.canRefresh(current, prior), false)
  assert.equal(manager.membership(a.id, a.id), undefined)
  assert.equal(manager.pinnedRoot(a.id, 'A'), undefined)
  assert.deepEqual((await request({ action: 'read', sessionId: a.id })).authoringConflicts, [])
  assert.equal(state(), before)
  manager.idle(a.id)
})

test('authoring respects native precedence and live scope authorization independently of the workspace toggle', async t => {
  const { a, scopes, ctx, request, get, provider, host } = await fixture(t)
  const scope = scopes.get(a)
  scope.authoringSession = true
  await request(toggle)
  const [candidate] = await provider.list({ scope: a })
  await request({ ...toggle, revision: 1, enabled: false })
  assert.match((await get(a)).content, /workflows_edit/)
  ctx.skills.register({ name, description: 'Host', content: 'Native authoring', source: 'runtime' })
  assert.deepEqual((await request({ action: 'read', sessionId: a.id })).authoringConflicts, ['@host'])
  assert.equal((await get(a)).content, 'Native authoring')
  scopes.delete(a)
  assert.equal(await provider.get(candidate, { scope: a }), undefined)
  assert.deepEqual(await provider.list({ scope: a }), { candidates: [], complete: false })
  assert.equal(await host.session(a.id, 'A'), undefined)
})

test('the authorization recheck includes the authoring mode even when the owner, workspace and root match', async t => {
  const { a, scopes, host, provider } = await fixture(t)
  const scope = scopes.get(a)
  scope.authoringSession = true
  const [candidate] = await provider.list({ scope: a })
  assert.equal(candidate.name, name)
  let checks = 0
  t.mock.method(host, 'scope', async () => ({ ...scope, authoringSession: ++checks === 1 }))
  assert.equal(await provider.get(candidate, { scope: a }), undefined)
  assert.equal(checks, 2)
})

test('a final authoring proof retires a stale running pin before any subsequent membership lookup', async t => {
  const { a, scopes, host, root, library, manager, provider, signal } = await fixture(t)
  const local = { id: 'local', name: 'Old', path: 'old' }
  await mkdir(join(root, 'old', 'plan'), { recursive: true })
  await writeFile(join(root, 'old', 'plan', 'SKILL.md'), 'Legacy')
  await host.save('A', { library, binding: { ...off, primary: 'local', local } }, 0)
  const scope = scopes.get(a)
  scope.running = true
  await manager.begin(host, a, signal)
  const [candidate] = await provider.list({ scope: a })
  assert.ok(manager.membership(a.id, a.id))
  let checks = 0
  t.mock.method(host, 'scope', async () => ({ ...scope, authoringSession: ++checks > 1 }))
  assert.equal(await provider.get(candidate, { scope: a }), undefined)
  assert.equal(manager.pinnedRoot(a.id, 'A'), undefined)
  assert.equal(manager.membership(a.id, a.id), undefined)
})
