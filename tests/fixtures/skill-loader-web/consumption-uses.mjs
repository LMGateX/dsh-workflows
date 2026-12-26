import assert from 'node:assert/strict'
import { body, calls, persist, program, section, skill, sources, text, use } from './consumption-agent.mjs'

function receipt(step, status, revision) {
  assert.ok(step.output.length < 2048)
  assert.doesNotMatch(step.output, /BEGIN-|END-|<skill_content|Resource base:/)
  const value = JSON.parse(step.output)
  assert.equal(value.status, status)
  assert.equal(value.revision, revision)
  return value
}

function delivered(request, name, count = 1) {
  const messages = request.messages.map(text).join('\n')
  assert.equal(messages.split(`BEGIN-${name}`).length - 1, count, `${name}: unexpected copy or fragment`)
  assert.equal(section(request).split(body(name)).length - 1, count, `${name}: missing or duplicate complete body`)
}

export async function lifecycle(run) {
  for (const [preset, name] of [['standard', 'editor'], ['ptc', 'local-note']]) {
    await run(preset, undefined, async (turn, agent) => {
      const call = calls(turn, agent)
      const read = await call(skill('example'))
      assert.ok(read.output.includes(body('example')))
      const other = await call(persist('review'))
      receipt(other, 'selected', 1)
      const first = await call(persist(name, [name, 'example']))
      const opened = receipt(first, 'selected', 2)
      assert.equal(opened.use.skill, name)
      assert.equal(opened.current, 'active')
      assert.equal(opened.appliedRevision, 2)
      assert.ok(opened.operationId && opened.use.version && opened.use.useId)
      const { useId } = opened.use
      const missing = /example: not selected/
      const check = (step, count) => {
        delivered(step.after, name, count)
        delivered(step.after, 'review')
        if (preset === 'standard') assert.ok(step.after.messages.some(m => m.role === 'tool' && text(m) === read.output))
      }
      delivered(first.before, name, 0)
      check(first, 1)
      assert.match(section(first.after), missing)
      assert.match(section(first.after), preset === 'ptc' ? /local-note [(]ordinary,/ : /editor [(]workflow,/)
      const repeat = await call(persist(name))
      assert.equal(receipt(repeat, 'reused', 2).use.useId, useId)
      check(repeat, 1)
      assert.match(section(repeat.after), missing)
      const added = await call(use({ action: 'add', useId, reason: 'Another review', expectedRevision: 2, operationId: 'extra' }))
      const second = receipt(added, 'added', 3).use.useId
      assert.notEqual(second, useId)
      check(added, 1)
      const end = (useId, expectedRevision) => call(use({ action: 'end', useId, expectedRevision, operationId: `end-${expectedRevision}` }))
      const partial = await end(useId, 3)
      assert.deepEqual(receipt(partial, 'ended', 4).remaining.map(row => row.useId), [second])
      check(partial, 1)
      const history = request => sources(request, 'workflows-skill-use')
      const latest = request => text(history(request).findLast(m => m.source.form === 'uses'))
      assert.doesNotMatch(latest(partial.after), missing)
      assert.match(latest(partial.after), /example: previous dependency gap cleared/)
      assert.deepEqual(history(partial.after).slice(0, history(added.after).length), history(added.after))
      const verify = async () => JSON.parse((await call(use({ action: 'check', required: [name] }))).output)
      assert.deepEqual(await verify(), { status: 'complete' })
      const last = await end(second, 4)
      assert.deepEqual(receipt(last, 'ended', 5).remaining, [])
      check(last, 1)
      assert.ok(latest(last.after).includes(`${name}: last use ended`))
      const frozen = structuredClone(history(last.after))
      assert.deepEqual(history((await turn()).before), frozen)
      assert.deepEqual(await verify(), { status: 'incomplete', missing: [{ skill: name, reason: 'not-selected' }] })
      const reopened = await call(persist(name))
      const replacement = receipt(reopened, 'selected', 6).use.useId
      assert.ok(![useId, second].includes(replacement))
      check(reopened, 1)
      assert.deepEqual(history(reopened.after).slice(0, frozen.length), frozen)
      assert.ok(latest(reopened.after).includes(replacement))
      assert.deepEqual(await verify(), { status: 'complete' })
    })
  }
}

export async function capacity(ctx, run) {
  await run('standard', undefined, async (turn, agent) => {
    const call = calls(turn, agent)
    const keep = receipt(await call(persist('review')), 'selected', 1)
    const attempt = persist('appendix')
    agent.model.select({ provider: 'offline', model: 'tight' })
    // On stock Web the meter is global but the pressure limit is preset-local.
    // This example fits the raw window and exceeds the compaction threshold.
    const { auto, headroomTokens, thresholdRatio } = ctx.agentPresets.serviceFor(agent, 'compaction').config
    assert.equal(auto, true)
    assert.equal(thresholdRatio, 0.9)
    assert.equal(headroomTokens, 32_768)
    const tight = await call(attempt)
    assert.equal(tight.before.model, 'tight')
    assert.equal(agent.session.requestContext().contextWindow, 110_000)
    const large = receipt(tight, 'selected', 2)
    delivered(tight.after, 'appendix')
    delivered(tight.after, 'review')
    const snapshots = sources(tight.after, 'workflows-skill-use')
    assert.equal(snapshots.filter(m => m.source.form === 'method').length, 2)
    const price = snapshots.reduce((sum, block) => sum + ctx.tokenMeter.estimateMessage(block), 0)
    assert.ok(price > 110_000 - headroomTokens && price < 110_000 - 4096 - 2048 - 5500)
    const rejected = await call(persist('chapter'), undefined, true)
    assert.match(rejected.output, /headroom|capacity|space/i)
    delivered(rejected.after, 'chapter', 0)
    delivered(rejected.after, 'review')
    delivered(rejected.after, 'appendix')
    const prior = receipt(await call(use({ action: 'list' })), 'ok', 2)
    assert.deepEqual(prior.uses.map(u => u.useId), [keep.use.useId, large.use.useId])
    agent.model.select({ provider: 'offline', model: 'wide' })
    const wide = await call(use({ action: 'operation', operationId: large.operationId }))
    assert.equal(wide.before.model, 'wide')
    assert.equal(agent.session.requestContext().contextWindow, 512_000)
    assert.equal(receipt(wide, 'selected', 2).use.useId, large.use.useId)
    delivered(wide.after, 'review')
    delivered(wide.after, 'appendix')
    assert.ok(Buffer.byteLength(body('appendix')) > 65536)
    agent.model.select({ provider: 'offline', model: 'tight' })
    const shrunk = await call(use({ action: 'operation', operationId: large.operationId }))
    assert.equal(shrunk.before.model, 'tight')
    const retained = receipt(shrunk, 'selected', 2)
    assert.equal(retained.current, 'active')
    assert.equal(retained.use.useId, large.use.useId)
    for (const step of [shrunk.before, shrunk.after]) {
      delivered(step, 'review')
      delivered(step, 'appendix')
    }
    const end = await call(use({ action: 'end', operationId: 'release-large', expectedRevision: 2, useId: large.use.useId }))
    receipt(end, 'ended', 3)
    delivered(end.after, 'review')
    // Under sustained pressure the new default replaces answered steps;
    // a committed summary, not ending the reference, retires this body.
    const previous = sources(shrunk.after, 'workflows-skill-use').find(m => text(m).includes('BEGIN-appendix'))
    const original = agent.session.ownEvents().find(e => e.type === 'user/message' && e.data.id === previous.id)
    const spans = agent.session.ownEvents().filter(e => e.type === 'compaction/summary')
    assert.ok(spans.some(e => e.data.shadowedSeqs.includes(original.seq)), JSON.stringify({ seq: original.seq, spans: spans.map(e => e.data.shadowedRange) }))
    delivered(end.after, 'appendix', 0)
    assert.match(section(end.after), /appendix: last use ended/)
    assert.deepEqual(JSON.parse((await call(use({ action: 'list' }))).output).uses.map(u => u.useId), [keep.use.useId])
  })
  // Both fit individually. Dispatch the second while the first is still
  // unobserved by the model; it must not evict the accepted chapter.
  await run('ptc', undefined, async (turn, agent) => {
    agent.model.select({ provider: 'offline', model: 'pair' })
    const request = program([
      "await tools.skill({ name: 'chapter', mode: 'persistent' })",
      "await tools.skill({ name: 'appendix', mode: 'persistent' })",
    ].join('\n'))
    const pair = await turn(request)
    assert.equal(pair.before.model, 'pair')
    assert.equal(agent.session.requestContext().contextWindow, 184_000)
    assert.equal(pair.result.isError, true)
    assert.match(pair.output, /headroom/i)
    const inner = agent.session.ownEvents().filter(e => e.type === 'tool/ptc-dispatch')
    assert.deepEqual(inner.map(e => [e.data.name, !!e.data.isError]), [['skill', false], ['skill', true]])
    delivered(pair.after, 'chapter')
    delivered(pair.after, 'appendix', 0)
    const state = receipt(await calls(turn, agent)(use({ action: 'list' })), 'ok', 1)
    assert.deepEqual(state.uses.map(u => u.skill), ['chapter'])
  })
}
