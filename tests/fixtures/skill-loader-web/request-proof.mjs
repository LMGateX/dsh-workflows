import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { body, persist, program, text, use } from './consumption-agent.mjs'
import { capabilities } from './consumption-policy.mjs'

export function observeRequest(request) {
  const methods = [], changes = []
  let role = false
  request.messages.forEach((message, index) => {
    const source = message.source
    if (source?.kind === 'workflows-skill-use') {
      if (source.form === 'method') methods.push(index)
      if (source.form === 'uses' && text(message).startsWith('Workflows temporary Skills. Changes')) changes.push(index)
    }
    if (source?.kind === 'runtime-context' && source.sections?.some(s => s.name === 'workflows-personal-role'
      && s.text.includes('REVIEW_REMINDER')) && text(message).includes('REVIEW_REMINDER')) role = true
  })
  return { methods, changes, role, bytes: Buffer.byteLength(JSON.stringify(request.messages)) }
}

// Identify the original block, not every reference that can now share it.
// Later references must be witnessed separately by a matching delta.
function supplied(request, ref) {
  const { methods } = observeRequest(request)
  return methods.filter(i => {
    const m = request.messages[i]
    return m.source.useId === ref.useId && text(m).startsWith('Skill: editor (workflow, unversioned).') &&
      text(m).split('\n', 2)[1]?.includes(ref.version) && text(m).endsWith(`\n${body('editor')}`)
  })
}

export async function requestProof(ctx, run) {
  const observations = []
  for (const preset of ['standard', 'ptc']) await run(preset, undefined, async (turn, agent) => {
    const ptc = preset === 'ptc'
    async function invoke(call, retry = false) {
      const start = agent.session.ownEvents().length
      const code = `inspect(JSON.stringify(await tools.${call.name}(${JSON.stringify(call.args)})))`
      const { before, output, result, failedAttempt } = await turn(ptc ? program(code) : call, 'Continue.', 'user', retry)
      capabilities(before, preset, true)
      const events = agent.session.ownEvents().slice(start)
      const steps = events.filter(e => e.type === 'step/start')
      assert.equal(steps.length, 2)
      assert.equal(steps[0].data.step, 1)
      assert.equal(steps[1].data.step, 2)
      assert.equal(steps[0].data.turn, steps[1].data.turn)
      const original = events.filter(e => e.type === 'tool/result' && e.surfaceOp === 'append')
      assert.equal(original.length, 1)
      const raw = original[0].data.message
      assert.equal(raw.toolCallId, result.toolCallId)
      assert.equal(raw.isError, false)
      assert.ok(text(raw) === output)
      if (ptc) {
        const inner = events.filter(e => e.type === 'tool/ptc-dispatch').map(e => e.data)
        assert.deepEqual(inner.map(e => e.name), [call.name])
        assert.equal(inner[0].rootCallId, raw.toolCallId)
        assert.ok(!inner[0].isError)
        assert.ok(isDeepStrictEqual(JSON.parse(text(inner[0])), JSON.parse(output)), 'PTC dispatch and rendered receipt differ')
      }
      assert.ok(!output.includes('BEGIN-'))
      return { before, failedAttempt, value: JSON.parse(output), turn: steps[0].data.turn, step: steps[0].data.step }
    }
    function check(label, action, expected, original = action.value.use) {
      const { value, before, turn, step } = action
      const { methods, changes, bytes, role } = observeRequest(before)
      const positions = supplied(before, original)
      assert.equal(positions.length, Number(expected === 'verified'), label)
      const receipt = value.body
      observations.push({ preset, label, turn, step, methods, changes, positions, role, bytes, expected,
        actual: receipt?.state ?? 'missing', scope: receipt?.scope === 'this_request',
        reason: receipt?.reason === (expected === 'verified' ? undefined : 'not-provided'),
        hint: typeof receipt?.hint === 'string' && !!receipt.hint.trim() })
    }
    const open = persist('editor')
    const first = await invoke(open)
    assert.equal(first.value.status, 'selected')
    assert.equal(first.value.current, 'active')
    check('fresh', first, 'incomplete')
    const ref = first.value.use
    await invoke(persist('review'))
    const repeat = await invoke(open)
    assert.equal(repeat.value.status, 'reused')
    assert.equal(repeat.value.current, 'active')
    assert.equal(repeat.value.use.useId, ref.useId)
    check('reuse', repeat, 'verified')
    const [index] = supplied(repeat.before, ref)
    assert.ok(index < observeRequest(repeat.before).changes.at(-1))
    assert.equal(supplied(repeat.before, { ...ref, useId: 'wrong-reference' }).length, 0)
    assert.equal(supplied(repeat.before, { ...ref, version: 'wrong-version' }).length, 0)
    const omitted = { messages: repeat.before.messages.filter((_, i) => i !== index) }
    assert.equal(supplied(omitted, ref).length, 0)
    const reread = await invoke(use({ action: 'reread', useId: ref.useId }))
    assert.equal(reread.value.use.useId, ref.useId)
    check('reread', reread, 'verified')
    const closed = await invoke(use({ action: 'end', useId: ref.useId, operationId: 'close-editor', expectedRevision: 2 }))
    assert.equal(closed.value.status, 'ended')
    const replacement = await invoke(open)
    assert.equal(replacement.value.status, 'selected')
    assert.notEqual(replacement.value.use.useId, ref.useId)
    assert.equal(replacement.value.use.version, ref.version)
    assert.equal(supplied(replacement.before, ref).length, 1)
    check('reopen', replacement, 'incomplete')
    const role = await invoke({ name: 'workflows_role', args: { request: { action: 'select', skill: 'review' } } })
    assert.equal(role.value.status, 'selected')
    const service = ctx.agentPresets.serviceFor(agent, 'compaction')
    assert.ok(await service.compactNow(agent, new AbortController().signal))
    assert.ok(!agent.session.deriveMessages().some(m => text(m).includes('BEGIN-editor')))
    const retried = await invoke(open, true)
    assert.equal(retried.value.use.useId, replacement.value.use.useId)
    for (const request of [retried.failedAttempt, retried.before]) {
      assert.equal(observeRequest(request).role, true)
      assert.equal(supplied(request, replacement.value.use).length, 1)
    }
    check('retry-after-compaction', retried, 'verified')

    // The new use shares a visible method but has not been offered yet.
    const add = use({ action: 'add', useId: replacement.value.use.useId, expectedRevision: 4,
      operationId: 'second-editor', reason: 'Another independent use' })
    const added = await invoke(add)
    assert.equal(added.value.status, 'added')
    assert.equal(supplied(added.before, replacement.value.use).length, 1)
    check('add-with-same-body', added, 'incomplete')
    const replay = await invoke(add)
    assert.equal(replay.value.status, 'added')
    assert.equal(replay.value.use.useId, added.value.use.useId)
    assert.equal(replay.value.revision, 5)
    assert.equal(supplied(replay.before, replacement.value.use).length, 1)
    const delta = replay.before.messages[observeRequest(replay.before).changes.at(-1)]
    assert.ok(delta.source.useIds.includes(added.value.use.useId))
    assert.ok(text(delta).includes(`editor ${added.value.use.useId}:`))
    check('active replay', replay, 'verified', replacement.value.use)
    const operation = await invoke(use({ action: 'operation', operationId: 'second-editor' }))
    assert.ok(!('body' in operation.value))
    await invoke(use({ action: 'end', useId: added.value.use.useId, expectedRevision: 5, operationId: 'close-second' }))
    const ended = await invoke(add)
    assert.equal(ended.value.current, 'ended')
    assert.ok(!('body' in ended.value))
  })
  const errors = observations.filter(o => o.expected !== o.actual || !o.reason || !o.scope || !o.hint)
  assert.equal(errors.length, 0, JSON.stringify(errors))
}
