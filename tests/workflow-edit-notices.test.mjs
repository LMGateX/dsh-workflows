import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { mountedFixture, sdk, signal } from './fixtures/runtime-host.mjs'
const { WorkflowManager } = await import('../src/workflows/manager.ts')

const path = 'private-drafts'
const binding = { primary: 'local', extras: [], winners: {}, local: { id: 'inline', name: 'Private source', path } }

async function fixture(t) {
  const workspacePath = await mkdtemp(join(tmpdir(), 'edit-notices-'))
  const manager = new WorkflowManager('stable', () => {}, () => {})
  t.after(async () => { await manager.close(); await rm(workspacePath, { recursive: true, force: true }) })
  await mkdir(join(workspacePath, path, 'demo'), { recursive: true })
  await writeFile(join(workspacePath, path, 'demo', 'SKILL.md'), 'Secret example')
  const f = await mountedFixture(t, { workspacePath, onWorkflows: manager.request.bind(manager) })
  const host = f.mounted.workflows
  const { library } = await host.read('W')
  const bind = async () => {
    await host.save('W', { library, binding }, 0)
    await host.bind('root', binding, 'W')
  }
  const run = async args => {
    const result = await f.execute('workflows_edit', args)
    assert.notEqual(result.isError, true, JSON.stringify(result.content))
    return result.value
  }
  const prepare = () => run({ operation: 'prepare', path })
  let step = 0
  const pre = async (agent = f.root, messages = []) => {
    const decision = await f.ctx.waterfall('agent/pre-step', { agent, turn: 1, step: ++step, signal: signal() },
      async () => ({ kind: 'enter', messages }))
    return decision.messages
  }
  const other = async (operation, fields = {}) => manager.request(host, { sessionId: 'other', workspaceId: 'W', root: workspacePath, running: false },
    { action: 'publication', sourceId: 'local', sessionId: 'other', workspaceId: 'W', operation, revision: 1, ...fields }, signal())
  return { ...f, host, bind, prepare, run, pre, other }
}

function notice(messages) {
  assert.equal(messages.length, 1)
  assert.equal(messages[0].source.kind, 'workflows-edit-change')
  assert.match(messages[0].content[0].text, /workflows_edit prepare/)
  assert.doesNotMatch(JSON.stringify(messages), /private-drafts|Private source|Secret example|other|edit-notices-|editId|root|sourceId/)
}

test('unprotected prepare: only a relevant binding change adds one notice with collaboration off', async t => {
  const f = await fixture(t)
  assert.equal((await f.prepare()).protection, 'not_required')
  await f.host.bind('someone', (await f.host.read('W')).library.fallback, 'W')
  assert.deepEqual(await f.pre(), [])
  await f.bind()
  assert.deepEqual(await f.pre(f.child), [])
  const native = sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'keep' }] })
  const messages = await f.pre(f.root, [native])
  assert.equal(messages[0], native)
  notice(messages.slice(1))
  assert.deepEqual(await f.pre(), [])
})

for (const operation of ['takeover', 'hold']) test(`prepared owner sees ${operation} only after a committed change`, async t => {
  const f = await fixture(t)
  await f.bind()
  const result = await f.prepare()
  assert.equal(result.state, 'ready')
  assert.equal((await f.prepare()).resumed, 1)
  const { takeoverToken } = (await f.other('status')).publications.local
  await assert.rejects(f.other(operation, { takeoverToken: 'stale' }))
  assert.deepEqual(await f.pre(), [])
  await f.other(operation, { takeoverToken })
  assert.deepEqual(await f.pre(f.child), [])
  const messages = await f.pre()
  notice(messages)
  assert.ok(!JSON.stringify(messages).includes(result.edits[0].editId))
  assert.deepEqual(await f.pre(), [])
})

test('rejected step preserves notice; a later successful prepare replaces obsolete evidence', async t => {
  const f = await fixture(t)
  assert.equal((await f.prepare()).protection, 'not_required')
  await f.bind()
  const rejected = await f.ctx.waterfall('agent/pre-step', { agent: f.root, turn: 1, step: 1, signal: signal() },
    async () => ({ kind: 'reject' }))
  assert.equal(rejected.kind, 'reject')
  notice(await f.pre())
  assert.equal((await f.prepare()).protection, 'required')
  const { takeoverToken } = (await f.other('status')).publications.local
  await f.other('hold', { takeoverToken })
  assert.equal((await f.prepare()).protection, 'required')
  assert.deepEqual(await f.pre(), [])
})

test('own finish and cancel do not ask to reopen the cycle', async t => {
  const f = await fixture(t)
  await f.bind()
  for (const operation of ['finish', 'cancel']) {
    const { sourceId, editId } = (await f.prepare()).edits[0]
    await f.run({ operation, sourceId, editId })
    assert.deepEqual(await f.pre(), [])
  }
})
