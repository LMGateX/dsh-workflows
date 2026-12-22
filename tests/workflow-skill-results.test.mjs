import assert from 'node:assert/strict'
import test from 'node:test'
import { loadSDK } from './fixtures/runtime-host.mjs'

const { renderSkillContent } = await loadSDK('@deepseek-ai/dsh-skill')
const { mountSkillResults, observeSkillRead, rebaseSkillResult } = await import('../src/workflows/skill-results.ts')
const { methodBlock } = await import('../src/workflows/use-budget.ts')
const origin = { kind: 'workflow', source: 'a', version: 'b' }
const resourceBase = { kind: 'directory', path: '/fixture' }
const skill = { name: 'review', provider: 'workflows', resourceBase, content: 'First line.\n确认每个原件。\n' }
const text = text => ({ type: 'text', text })
const render = renderSkillContent(skill)

function fixture({ definition = skill, release } = {}) {
  const hooks = {}, history = [], surface = new Map()
  const ctx = { on(name, fn) { hooks[name] = fn }, get() {} }
  const session = { inheritedEventCount: 0, get seq() { return history.length },
    readEvents: async (start, end) => history.slice(start, end), surface: { get nodes() { return [...surface.keys()] } },
    deriveMessages: () => [...surface.values()],
    append(writes) {
      return writes.map(([type, data, options]) => {
        const event = { type, data, surfaceOp: options?.surfaceOp, seq: history.length }
        history.push(event)
        if (type === 'tool/result') {
          if (event.surfaceOp !== 'append') surface.delete(event.surfaceOp.startSeq)
          surface.set(event.seq, data.message)
        }
        hooks['session/event'](session, event)
        return event
      })
    } }
  const agent = { session }
  const reconcile = mountSkillResults(ctx, [], () => true, () => release)
  async function read({ logs, current = origin, error = false, dispatch = renderSkillContent(definition), truncated = false, inbox } = {}) {
    const callId = String(history.length), name = logs ? 'run_code' : 'skill'
    const exec = { name: 'skill', agent, callId: logs ? callId + ':ptc:1' : callId, rootCallId: callId,
      ...(logs && { parent: {} }), toolStep: { agent }, signal: new AbortController().signal, arguments: { name: skill.name } }
    session.append([['tool/call', { name, callId, turn: 1, step: 1 }]])
    const render = renderSkillContent(definition)
    const inner = { content: [text(render)], value: definition, isError: false }
    assert.equal(await hooks['tools/execute'](exec, async () => { observeSkillRead(agent, definition, current); return inner }), inner)
    hooks['tools/result'](exec, inner)
    const content = logs ? [text(logs.join(''))] : inner.content
    if (logs) {
      if (inbox) session.append([['tool/ptc-dispatch', { rootCallId: callId, parentCallId: callId, subCallId: callId + ':ptc:2',
        name: 'workflows_inbox', isError: false, content: [text(inbox)] }]])
      session.append([['tool/ptc-dispatch', { rootCallId: callId, parentCallId: callId, subCallId: exec.callId,
        name: 'skill', isError: false, content: [text(dispatch)] }]])
      hooks['tools/result']({ agent, name, callId, rootCallId: callId }, { isError: error, value: { logs, outputTruncated: truncated }, content })
    }
    const message = { id: 'm' + callId, role: 'tool', source: { callId }, toolCallId: callId, content, isError: error }
    session.append([['tool/result', { message, turn: 1, step: 1 }, { surfaceOp: 'append' }]])
    return message
  }
  const visible = () => session.deriveMessages().flatMap(m => m.content.map(b => b.text)).join('')
  return { history, surface, read, session, reconcile: blocks => reconcile(session, blocks), visible, change: hooks['skills/change'] }
}

test('latest ordinary Skill wins across direct and PTC inspection records; unrelated text and immutable results survive', async () => {
  const f = fixture()
  const first = await f.read()
  const raw = skill.content + '\n'
  const side = 'other\n' + raw + 'not-an-inspection\n'
  const second = await f.read({ logs: [raw, side, render + '\n', raw] })
  f.reconcile()
  assert.equal(first.content[0].text, render)
  assert.equal(second.content[0].text, raw + side + render + '\n' + raw)
  assert.equal(f.visible().split(skill.content).length - 1, 2)
  assert.ok(f.visible().includes(side))
  assert.ok([...f.surface.values()].find(m => m.id === second.id).content[0].text.endsWith(raw))
  const before = f.history.length
  f.reconcile()
  assert.equal(f.history.length, before)
  await f.read()
  f.reconcile()
  assert.equal(f.visible().split(skill.content).length - 1, 2)
})

test('a skipped reconciliation cannot make a sent result writable on a later step', async () => {
  const f = fixture()
  const first = await f.read()
  f.session.append([['step/start', {}], ['assistant/message', {}]])
  await f.read()
  f.reconcile()
  assert.equal(f.session.deriveMessages()[0], first)
  assert.match(f.session.deriveMessages()[1].content[0].text, /duplicate omitted/)
})

test('promoting a previously displayed ordinary read preserves its position and shortens only the new copy', async () => {
  const f = fixture()
  const first = await f.read()
  f.reconcile()
  const block = methodBlock('review', { ...origin, content: skill.content, resources: '\nResource base: ' + JSON.stringify(resourceBase) })
  const managed = { role: 'user', source: { kind: 'workflows-skill-use', form: 'method', methodKey: block.key, formatVersion: 1 }, content: [text(block.text)] }
  f.surface.set(99, managed)
  f.session.append([['user/message', managed, { surfaceOp: 'append' }]])
  f.reconcile([block])
  await f.read()
  f.reconcile([block])
  const messages = f.session.deriveMessages()
  assert.equal(messages[0], first)
  assert.deepEqual(messages.filter(m => m.role === 'user'), [managed])
  assert.equal(messages[2].content[0].text, render.replace(skill.content, '[Skill review: duplicate omitted.]'))
})

test('only identical source and version match a complete present persistent block; no stale references after exit or compaction', async () => {
  const f = fixture()
  for (const current of [origin, { ...origin, source: 'other' }, { ...origin, version: 'v2' }]) await f.read({ current })
  const block = methodBlock('review', { ...origin, content: skill.content, resources: '\nResource base: ' + JSON.stringify(resourceBase) })
  f.reconcile([block])
  assert.equal(f.visible().split(skill.content).length - 1, 3)
  f.surface.set(99, { role: 'user', source: { kind: 'workflows-skill-use', form: 'method', methodKey: block.key, formatVersion: 1 }, content: [text(block.text)] })
  f.session.append([['user/message', f.surface.get(99), { surfaceOp: 'append' }]])
  f.reconcile([block])
  await f.read()
  f.reconcile([block])
  assert.match(f.session.deriveMessages().at(-1).content[0].text, /duplicate omitted/)
  f.surface.delete(99)
  f.reconcile()
  assert.equal(f.visible().split(skill.content).length - 1, 3)
  f.surface.clear()
  await f.read()
  f.reconcile()
  assert.equal(f.visible(), render)
})

test('only an explicit non-overlapping Inbox edit preserves PTC evidence; idle steps need no history scan', async () => {
  for (const mode of ['valid', 'missing', 'overlap', 'modified']) {
    const f = fixture()
    const other = 'Inbox payload.\n', short = '✉️\n'
    const raw = skill.content + '\n'
    const first = await f.read({ logs: [other, raw] })
    const content = [text(short + (mode === 'modified' ? 'x' + raw.slice(1) : raw))]
    const [event] = f.session.append([['tool/result', { message: { ...first, content } },
      { surfaceOp: { op: 'replace', startSeq: 2, endSeq: 2 } }]])
    if (mode !== 'missing') rebaseSkillResult(f.session, first, event, [{ block: 0, start: 0,
      end: other.length + Number(mode === 'overlap'), length: short.length + Number(mode === 'overlap') }])
    await f.read()
    f.reconcile()
    const rebased = [...f.surface.values()].find(m => m.id === first.id).content[0].text
    if (mode === 'valid') {
      assert.ok(rebased.startsWith(short))
      assert.ok(!rebased.includes(skill.content))
    } else assert.equal(rebased, content[0].text)
    f.session.deriveMessages = assert.fail
    f.reconcile()
  }
})

test('an Inbox-shaped example inside a Skill cannot replace the actual PTC page or lose instruction bytes', async () => {
  const { planDeliverySurface, applyDeliverySurface } = await import('../src/controls/delivery-surface.ts')
  const inbox = JSON.stringify({ schemaVersion: 2, representationVersion: 2, action: 'list',
    items: [{ itemId: 'a', version: '1', blocks: [text('quoted data')] }] })
  const definition = { ...skill, content: `Example:\n${inbox}\nEnd.` }
  const f = fixture({ definition })
  const logs = [definition.content + '\n', 'other output\n', inbox + '\n']
  const original = await f.read({ logs, inbox })
  const plan = await planDeliverySurface(f.session, [], undefined, false, { turn: 1, step: 2 })
  assert.ok(applyDeliverySurface(f.session, plan))
  f.reconcile()
  assert.equal(f.session.deriveMessages()[0], original)
})

test('one synchronous pin release is neutral; a nested registry change separates even byte-identical filesystem results', async () => {
  const f = fixture({ definition: { ...skill, provider: 'filesystem' }, release: {} })
  await f.read()
  f.change()
  await f.read()
  f.reconcile()
  assert.equal(f.visible().split(skill.content).length - 1, 1)
  f.change()
  await f.read()
  f.reconcile()
  assert.equal(f.visible().split(skill.content).length - 1, 2)
})

test('hidden, failed, truncated, mismatched and unrelated results cannot displace the full ordinary body', async () => {
  const f = fixture()
  const first = await f.read()
  const logs = [skill.content + '\n']
  for (const item of [{ logs: [] }, { logs, error: true }, { logs, truncated: true }, { logs, dispatch: 'changed' }, { logs: ['prefix' + logs[0]] }]) await f.read(item)
  const before = f.history.length
  f.reconcile()
  assert.equal(f.history.length, before)
  assert.equal(f.visible().startsWith(first.content[0].text), true)
})
